import { readFileSync, statSync } from "node:fs"
import * as nodeModule from "node:module"
import { dirname, extname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { isFunction, isRecord } from "../core/guards.ts"
import type { Beside, ModuleGroup, Settle } from "./module-group.ts"
import { assetExtensions, stylesheet, viteEnv } from "./module-sources.ts"
import { aliasesOf } from "./tsconfig-paths.ts"

/** A source of the project that Node can't read without a compiler: it has JSX, or TypeScript that isn't only types. */
export class SourceNotReadable extends Error {
  override name = "SourceNotReadable"
}

const inPackages = /[\\/]node_modules[\\/]/u
const marker = /^(?:server|client)-only$/u
const pathLike = /^(?:\.{0,2}\/|[a-z]:[\\/])/iu
const typescript = /\.[cm]?tsx?$/u
const jsxSource = /\.[jt]sx$/u
const emptyModule = "data:text/javascript,export default {}"

const extensions = ["", ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs", ".json"]

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() === true

// Spec: an import may leave out the extension or name a folder, and TypeScript writes `./a.js` for `./a.ts`.
function sourceFile(path: string): string | undefined {
  const written = path.replace(/\.([cm]?)js(x?)$/u, ".$1ts$2")
  return [
    ...extensions.map((extension) => `${path}${extension}`),
    written,
    `${written}x`,
    ...extensions.map((extension) => `${path}/index${extension}`),
  ].find(isFile)
}

type Compile = (source: string, file: string) => string

type NextCompiler = {
  loadBindings: () => Promise<unknown>
  transformSync: (source: string, options: object) => { code: string }
}

const isNextCompiler = (value: unknown): value is NextCompiler =>
  isRecord(value) && isFunction(value.loadBindings) && isFunction(value.transformSync)

// Spec: Next.js has no public entry for its compiler; where it moved, Node reads the sources on its own.
async function compilerOf(next: string | undefined): Promise<Compile | undefined> {
  if (next === undefined) return undefined
  try {
    const compiler: unknown = nodeModule.createRequire(next)(next)
    if (!isNextCompiler(compiler)) return undefined
    await compiler.loadBindings()
    return (source, file) =>
      compiler.transformSync(source, {
        filename: file,
        sourceMaps: false,
        isModule: true,
        module: { type: "es6" },
        env: { targets: { node: process.versions.node } },
        jsc: {
          parser: typescript.test(file)
            ? { syntax: "typescript", tsx: file.endsWith("x") }
            : { syntax: "ecmascript", jsx: true },
          transform: { react: { runtime: "automatic", development: false } },
        },
      }).code
  } catch {
    return undefined
  }
}

const typescriptRefused = new Set<unknown>(["ERR_INVALID_TYPESCRIPT_SYNTAX", "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX"])

// Spec: Node says where a source stopped it only in the stack's first line: `file:///app/src/orders.tsx:12`.
function refusedSource(error: unknown): string | undefined {
  if (!(error instanceof Error) || !("code" in error) || !typescriptRefused.has(error.code)) return undefined
  const at = error.stack?.split("\n", 1)[0] ?? ""
  return at.startsWith("file:") ? `${at}: ${error.message}` : error.message
}

const importFile = async (path: string): Promise<unknown> => import(/* @vite-ignore */ pathToFileURL(path).href)

async function importGroup(path: string, besides: Beside): Promise<ModuleGroup> {
  const module = await importFile(path)
  const beside: Record<string, unknown> = {}
  const unread: Record<string, string> = {}
  await Promise.all(
    Object.entries(besides).map(async ([name, file]) => {
      try {
        beside[name] = await importFile(file)
      } catch (error) {
        unread[name] = refusedSource(error) ?? (error instanceof Error ? error.message : String(error))
      }
    }),
  )
  return { module, beside, unread }
}

/**
 * Imports the module and the ones beside it in Node itself: its type stripping, or the compiler of the project's
 * Next.js, at `next`.
 */
export async function importInNode(
  { cwd, path, beside }: { cwd: string; path: string; beside: Beside },
  next: string | undefined,
  settle: Settle,
): Promise<ModuleGroup> {
  // Spec: Node has `registerHooks` since 22.15, and Bun has none.
  if (!isFunction(nodeModule.registerHooks))
    throw new SourceNotReadable("This runtime can't load TypeScript with the project's path aliases.")
  const aliases = aliasesOf(cwd)
  const compile = await compilerOf(next)
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (marker.test(specifier)) return { url: emptyModule, format: "module", shortCircuit: true }
      const from = context.parentURL?.startsWith("file:") === true ? fileURLToPath(context.parentURL) : undefined
      if (from !== undefined && !inPackages.test(from)) {
        const asked = pathLike.test(specifier) ? [resolve(dirname(from), specifier)] : aliases(specifier)
        const file = asked.map(sourceFile).find((each) => each !== undefined)
        if (file !== undefined) return { url: pathToFileURL(file).href, shortCircuit: true }
      }
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        // Spec: a package without `exports`, such as Next.js, is imported without extensions, which only `require` finds.
        if (from === undefined) throw error
        try {
          return { url: pathToFileURL(nodeModule.createRequire(from).resolve(specifier)).href, shortCircuit: true }
        } catch {
          throw error
        }
      }
    },
    load(url, context, nextLoad) {
      if (!url.startsWith("file:")) return nextLoad(url, context)
      const file = fileURLToPath(url)
      if (stylesheet.test(file)) return { format: "module", source: "export default {}", shortCircuit: true }
      if (assetExtensions.includes(extname(file)))
        return { format: "module", source: `export default ${JSON.stringify(url)}`, shortCircuit: true }
      // Spec: Node refuses a JSON import without `with { type: "json" }`, which bundlers don't ask for.
      if (
        file.endsWith(".json") &&
        context.importAttributes.type === undefined &&
        context.conditions.includes("import")
      )
        return { format: "module", source: `export default ${readFileSync(file, "utf8")}`, shortCircuit: true }
      if (inPackages.test(file) || !(typescript.test(file) || jsxSource.test(file))) return nextLoad(url, context)
      const source = readFileSync(file, "utf8")
      const env = `import.meta.env ??= ${viteEnv};`
      return compile === undefined
        ? { format: "module-typescript", source: `${env}${source}`, shortCircuit: true }
        : { format: "module", source: `${env}${compile(source, file)}`, shortCircuit: true }
    },
  })
  try {
    const group = await importGroup(path, beside)
    await settle(group)
    return group
  } catch (error) {
    const refused = refusedSource(error)
    throw refused === undefined ? error : new SourceNotReadable(refused, { cause: error })
  } finally {
    hooks.deregister()
  }
}
