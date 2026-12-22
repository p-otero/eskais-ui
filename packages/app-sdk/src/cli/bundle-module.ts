import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import type { Plugin } from "rolldown"

import { isFunction, isRecord } from "../core/guards.ts"
import type { Beside, ModuleGroup } from "./module-group.ts"
import { assetExtensions, stylesheet, viteEnv } from "./module-sources.ts"

const inPackages = (path: string) => /[\\/]node_modules[\\/]/u.test(path)

// Spec: `server-only` and `client-only` throw outside the bundler that gives them their condition.
const markers: Plugin = {
  name: "app-sdk-markers",
  resolveId: { filter: { id: /^(?:server|client)-only$/u }, handler: (id) => `\0${id}` },
  load: { filter: { id: /^\0(?:server|client)-only$/u }, handler: () => "export {}" },
}

const stylesheets: Plugin = {
  name: "app-sdk-stylesheets",
  load: {
    filter: { id: stylesheet },
    handler: () => ({ code: "export default {}", moduleType: "js" }),
  },
}

const entryId = "app-sdk-entry"

const importOf = (path: string) => `await import(${JSON.stringify(path)})`

// Spec: one bundle for them all, or each would have its own copy of what they share. What a module beside throws stays
// its own.
const entryOf = (path: string, beside: Beside): Plugin => ({
  name: entryId,
  resolveId: { filter: { id: new RegExp(`^${entryId}$`, "u") }, handler: () => `\0${entryId}` },
  load: {
    filter: { id: new RegExp(`^\0${entryId}$`, "u") },
    handler: () =>
      [
        `export const module = ${importOf(path)}`,
        "export const beside = {}",
        "export const unread = {}",
        ...Object.entries(beside).map(([name, file]) => {
          const key = JSON.stringify(name)
          return `try { beside[${key}] = ${importOf(file)} } catch (error) { unread[${key}] = String(error?.message ?? error) }`
        }),
      ].join("\n"),
  },
})

type Rolldown = Pick<typeof import("rolldown"), "rolldown">

const isRolldown = (value: unknown): value is Rolldown => isRecord(value) && isFunction(value.rolldown)

async function bundle({ rolldown }: Rolldown, cwd: string, path: string, beside: Beside): Promise<string> {
  const unresolved: string[] = []
  const build = await rolldown({
    input: entryId,
    cwd,
    platform: "node",
    tsconfig: true,
    // Spec: the app and the command share one copy of the SDK, so the language the app sets words its labels. Its
    // catalogs are bundled: Node refuses a JSON import without an attribute, which bundlers don't ask for.
    external: /^@eskais\/app-sdk(?!.*\.json$)(?:$|\/)/u,
    onLog: (_level, log) => {
      if (log.code === "UNRESOLVED_IMPORT" && !inPackages(log.id ?? "")) unresolved.push(log.message)
    },
    moduleTypes: {
      ".js": "jsx",
      ...Object.fromEntries(assetExtensions.map((extension) => [extension, "dataurl" as const])),
    },
    transform: { jsx: { runtime: "automatic", development: false }, define: { "import.meta.env": viteEnv } },
    plugins: [entryOf(path, beside), markers, stylesheets],
  })
  try {
    const { output } = await build.generate({ format: "esm", codeSplitting: false })
    if (unresolved.length > 0) throw new Error(unresolved.join("\n"))
    return output[0].code
  } finally {
    await build.close()
  }
}

// Spec: where Node finds the project's packages from, its nearest `node_modules`, or its root under Plug'n'Play.
function cacheFolder(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const packages = join(folder, "node_modules")
    if (existsSync(packages)) return join(packages, ".eskais-app-sdk")
    if (dirname(folder) === folder) return join(cwd, ".eskais-app-sdk")
  }
}

// Spec: another run may be loading from the folder; Node refuses to remove one that holds a file.
function removeIfEmpty(folder: string) {
  try {
    rmdirSync(folder)
  } catch {
    return
  }
}

const isGroup = (value: unknown): value is ModuleGroup =>
  isRecord(value) && "module" in value && isRecord(value.beside) && isRecord(value.unread)

/** Bundles the module and the ones beside it with the project's Rolldown, at `bundler`, and imports the result. */
export async function importBundled(bundler: string, cwd: string, path: string, beside: Beside): Promise<ModuleGroup> {
  const rolldown: unknown = await import(/* @vite-ignore */ pathToFileURL(bundler).href)
  if (!isRolldown(rolldown)) throw new Error(`${bundler} isn't a version of Rolldown this command knows`)
  const code = await bundle(rolldown, cwd, path, beside)
  const folder = cacheFolder(cwd)
  const file = join(folder, `${randomUUID()}.mjs`)
  mkdirSync(folder, { recursive: true })
  try {
    try {
      writeFileSync(file, code)
    } catch {
      // Workaround: a concurrent run's `removeIfEmpty` can remove `folder` between `mkdirSync` and `writeFileSync`.
      mkdirSync(folder, { recursive: true })
      writeFileSync(file, code)
    }
    const group: unknown = await import(/* @vite-ignore */ pathToFileURL(file).href)
    return isGroup(group) ? group : { module: group, beside: {}, unread: {} }
  } finally {
    rmSync(file, { force: true })
    removeIfEmpty(folder)
  }
}
