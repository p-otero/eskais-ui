import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { stripVTControlCharacters } from "node:util"
import type { Plugin } from "rolldown"

const assets = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".otf"]

// Spec: Vite defines `import.meta.env` in the sources it serves; Node has none, and reading a key of it would throw.
const viteEnv = JSON.stringify({ BASE_URL: "/", DEV: true, MODE: "development", PROD: false, SSR: true })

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
    filter: { id: /\.(?:css|scss|sass|less|styl)$/u },
    handler: () => ({ code: "export default {}", moduleType: "js" }),
  },
}

const readable = (error: unknown) =>
  stripVTControlCharacters(error instanceof Error ? error.message : String(error))
    .replaceAll(/^ +at .*$/gmu, "")
    .trim()

async function bundle(cwd: string, entry: string): Promise<string> {
  // Perf: only `check` and `openapi` load the bundler, and no entry of the package imports it.
  const { rolldown } = await import("rolldown")
  const unresolved: string[] = []
  const build = await rolldown({
    input: entry,
    cwd,
    platform: "node",
    tsconfig: true,
    // Spec: the app and the command share one copy of the SDK, so the language the app sets words its labels. Its
    // catalogs are bundled: Node refuses a JSON import without an attribute, which bundlers don't ask for.
    external: /^@eskais\/app-sdk(?!.*\.json$)(?:$|\/)/u,
    onLog: (_level, log) => {
      if (log.code === "UNRESOLVED_IMPORT" && !inPackages(log.id ?? "")) unresolved.push(log.message)
    },
    moduleTypes: { ".js": "jsx", ...Object.fromEntries(assets.map((extension) => [extension, "dataurl" as const])) },
    transform: { jsx: { runtime: "automatic", development: false }, define: { "import.meta.env": viteEnv } },
    plugins: [markers, stylesheets],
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

/**
 * Imports a module of the project as its own build would: TypeScript, JSX, the `paths` of its tsconfig, JSON, styles
 * and images. Rejects with what the bundler or the module says.
 */
export async function loadModule(cwd: string, path: string): Promise<unknown> {
  let code: string
  try {
    code = await bundle(cwd, path)
  } catch (error) {
    throw new Error(readable(error), { cause: error })
  }
  const folder = cacheFolder(cwd)
  const file = join(folder, `${randomUUID()}.mjs`)
  mkdirSync(folder, { recursive: true })
  try {
    writeFileSync(file, code)
    return await import(/* @vite-ignore */ pathToFileURL(file).href)
  } finally {
    rmSync(file, { force: true })
    removeIfEmpty(folder)
  }
}
