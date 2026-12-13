import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"
import { rolldown, type Plugin } from "rolldown"

import type { Engine } from "../src/engine"
import { matchMap, SOURCE_CONDITIONS } from "../src/package-map"
import {
  bareName,
  EnvironmentError,
  installedAbove,
  locatePackage,
  matchPaths,
  readTsconfigPaths,
  sourceFileAt,
  type MockupProject,
} from "../src/project"
import { cachedFile, missingCachedFile, mockupTsconfigPath, REGISTRY_PREFIX, type RegistryCache } from "../src/registry"

const DATA_URLS = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".avif", ".woff", ".woff2", ".ttf", ".otf"]

function inPackages(path: string): boolean {
  return /[\\/]node_modules[\\/]/.test(path)
}

function remoteImports(): Plugin {
  return {
    name: "mockup-remote-imports",
    resolveId: {
      order: "pre",
      filter: { id: /^(?:https?:)?\/\// },
      handler(id) {
        throw new Error(`a mockup cannot import ${id}: the page loads nothing from the network`)
      },
    },
  }
}

function cachedImports(cache: RegistryCache[]): Plugin {
  return {
    name: "mockup-cached-imports",
    resolveId: {
      order: "pre",
      filter: { id: /^@registry\// },
      handler(id) {
        const file = cachedFile(cache, id)
        if (file === undefined) throw new Error(missingCachedFile(id))
        return file
      },
    },
  }
}

// Spec: Rolldown reads a tsconfig's paths only for the files it includes, which leaves .mockups out.
function projectImports(project: MockupProject, mockup: string): Plugin {
  const config = mockupTsconfigPath(mockup)
  const paths = readTsconfigPaths(project.tsconfig)
  const cached = existsSync(config) ? readTsconfigPaths(config) : { base: mockup, entries: [] }
  const aliased = (id: string): string | undefined => {
    for (const candidate of matchPaths(id.startsWith(REGISTRY_PREFIX) ? cached : paths, id)) {
      const file = sourceFileAt(candidate)
      if (file !== undefined) return file
    }
    if (project.imports === null || !id.startsWith("#")) return undefined
    const target = matchMap(project.imports.map, id, SOURCE_CONDITIONS)
    return target?.startsWith(".") ? sourceFileAt(resolve(project.imports.dir, target)) : undefined
  }
  return {
    name: "mockup-project-imports",
    resolveId: {
      order: "pre",
      filter: { id: /^[^./\\]/ },
      async handler(id, importer) {
        if (importer === undefined || id.startsWith("\0") || /^[A-Za-z]:/.test(id)) return null
        if (!inPackages(importer)) {
          const file = aliased(id)
          if (file !== undefined) return file
        }
        const name = bareName(id)
        if (name === null || installedAbove(dirname(importer), name)) return null
        const located = locatePackage(project.resolution, name)
        return located === null ? null : this.resolve(id, join(located.from, "package.json"), { skipSelf: true })
      },
    },
  }
}

// Spec: in a "type": "module" package Rolldown gives a CommonJS default import the whole exports object, as Node does.
// Browser bundlers and Bun read __esModule (next/link). It applies to modules it resolved itself, so this resolves them.
const projectModules: Plugin = {
  name: "mockup-project-modules",
  resolveId: {
    order: "post",
    async handler(id, importer) {
      if (id.startsWith("\0") || (importer !== undefined && inPackages(importer))) return null
      const resolved = await this.resolve(id, importer, { skipSelf: true })
      if (resolved === null || resolved.external || inPackages(resolved.id)) return resolved
      return { id: resolved.id }
    },
  },
}

const stylesheets: Plugin = {
  name: "mockup-stylesheets",
  load: {
    filter: { id: /\.(?:css|scss|sass|less|styl)$/ },
    handler: () => ({ code: "export default {}", moduleType: "js" }),
  },
}

function bundleMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return stripVTControlCharacters(message)
    .replaceAll(/^ +at .*$/gm, "")
    .trim()
}

function firstLine(message: string): string {
  return (
    bundleMessage(message)
      .split("\n")[0]
      ?.replace(/^\[\w+\] /, "") ?? message
  )
}

async function bundle(
  project: MockupProject,
  mockup: string,
  entry: string,
  platform: "browser" | "node",
  cache: RegistryCache[],
) {
  const unresolved: string[] = []
  try {
    const build = await rolldown({
      input: entry,
      cwd: project.root,
      platform,
      tsconfig: true,
      onLog: (_level, log) => {
        // Spec: Rolldown leaves what it can't resolve as an external import, which a page opened from disk can't load.
        if (log.code === "UNRESOLVED_IMPORT" && (platform === "browser" || !inPackages(log.id ?? ""))) {
          unresolved.push(firstLine(log.message))
        }
      },
      moduleTypes: { ".js": "jsx", ...Object.fromEntries(DATA_URLS.map((extension) => [extension, "dataurl"])) },
      transform: {
        jsx: { runtime: "automatic", development: false },
        define: { "process.env.NODE_ENV": '"production"' },
      },
      plugins: [
        remoteImports(),
        ...(cache.length === 0 ? [] : [cachedImports(cache)]),
        projectImports(project, mockup),
        projectModules,
        stylesheets,
      ],
    })
    try {
      const { output } = await build.generate({ format: "esm", minify: platform === "browser", codeSplitting: false })
      if (unresolved.length > 0) throw new Error(unresolved.join("\n"))
      return output[0]
    } finally {
      await build.close()
    }
  } catch (error) {
    throw new EnvironmentError(`the mockup bundle failed:\n${bundleMessage(error)}`)
  }
}

async function bundledModule<T>(project: MockupProject, module: string, consume: (file: string) => T | Promise<T>) {
  const chunk = await bundle(project, dirname(module), module, "node", [])
  const dir = mkdtempSync(join(tmpdir(), "eskais-mockup-"))
  try {
    const file = join(dir, "module.mjs")
    writeFileSync(file, chunk.code)
    return await consume(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function typescriptBin(project: MockupProject): string {
  const located = locatePackage(project.resolution, "typescript")
  const manifest =
    located === null
      ? null
      : (JSON.parse(readFileSync(join(located.dir, "package.json"), "utf8")) as { bin?: Record<string, string> })
  const bin = manifest?.bin?.["tsc"]
  if (located === null || bin === undefined) {
    throw new EnvironmentError(
      `TypeScript is not installed for ${project.root}, so validate can't check the types: add typescript to the project's devDependencies.`,
    )
  }
  return join(located.dir, bin)
}

// Spec: tsc takes files or a project, not both, so a config beside the mockup extends the project's and lists the files.
function writeCheckConfig(project: MockupProject, mockup: string, config: string, files: string[]): string {
  const target = join(mockup, ".check.tsconfig.json")
  const from = (path: string) => {
    const shown = relative(mockup, path).replaceAll("\\", "/")
    return shown.startsWith(".") ? shown : `./${shown}`
  }
  const document = {
    extends: from(config),
    files: files.map((file) => from(resolve(project.root, file))),
    include: [],
    references: [],
    compilerOptions: {
      noEmit: true,
      composite: false,
      incremental: false,
      declaration: false,
      declarationMap: false,
      emitDeclarationOnly: false,
      tsBuildInfoFile: null,
      rootDir: null,
    },
  }
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`)
  return target
}

export const nodeEngine: Engine = {
  command: "npx eskais-mockup",
  bundle: async (project, entry, cache) => {
    const chunk = await bundle(project, dirname(entry), entry, "browser", cache)
    const files = Object.keys(chunk.modules)
      .filter((id) => !id.startsWith("\0") && existsSync(id) && statSync(id).isFile())
      .map((id) => resolve(id))
    return { js: chunk.code, files }
  },
  typecheck: async (project, mockup, config, files) => {
    const bin = typescriptBin(project)
    const target = writeCheckConfig(project, mockup, config, files)
    try {
      const result = spawnSync(process.execPath, [bin, "-p", target, "--pretty", "false"], {
        cwd: project.root,
        encoding: "utf8",
      })
      return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}`, checker: "tsc" }
    } finally {
      rmSync(target, { force: true })
    }
  },
  run: (project, module, env) =>
    bundledModule(project, module, (file) => {
      const result = spawnSync(process.execPath, [file], {
        cwd: dirname(module),
        encoding: "utf8",
        env: { ...process.env, ...env },
      })
      return `${result.stdout ?? ""}${result.stderr ?? ""}`
    }),
  load: (project, module) =>
    bundledModule(project, module, async (file) => (await import(pathToFileURL(file).href)) as Record<string, unknown>),
}
