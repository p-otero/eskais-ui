import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

import { lineCount, ownPaths, root } from "./apps.mjs"

const require = createRequire(resolve(root, "apps", "showcase", "package.json"))
const load = async (name) => import(pathToFileURL(require.resolve(name)).href)

const posix = (path) => path.replaceAll("\\", "/")
const from = (path) => `${posix(resolve(root, path))}/$1`
const sdk = (path) => resolve(root, "packages", "app-sdk", "src", path)

/** The aliases a consumer's `components.json` and `node_modules` give: the registry's copies and the published SDK. */
export const aliases = [
  {
    find: /^@adoption\/harness\/(.*)$/,
    replacement: `${posix(resolve(root, "tooling", "app-sdk-adoption", "harness"))}/$1`,
  },
  { find: /^@\/components\/ui\/(.*)$/, replacement: from("registry/ui") },
  { find: /^@\/lib\/(.*)$/, replacement: from("registry/lib") },
  { find: /^@eskais\/app-sdk\/locales\/(.+)$/, replacement: from("packages/app-sdk/locales") },
  { find: /^@eskais\/app-sdk$/, replacement: sdk("index.ts") },
  { find: /^@eskais\/app-sdk\/appearance$/, replacement: sdk("appearance/light.ts") },
  ...["react", "next", "openapi", "query", "testing"].map((entry) => ({
    find: new RegExp(`^@eskais/app-sdk/${entry}$`),
    replacement: sdk(`${entry}/index.ts`),
  })),
  ...["files", "live", "history", "features", "settings", "auth", "blocks"].flatMap((entry) => [
    { find: new RegExp(`^@eskais/app-sdk/${entry}$`), replacement: sdk(`entry/${entry}.ts`) },
    { find: new RegExp(`^@eskais/app-sdk/${entry}/react$`), replacement: sdk(`react/entry/${entry}.ts`) },
  ]),
  ...["i18n", "spring"].map((entry) => ({
    find: new RegExp(`^@eskais/app-sdk/${entry}$`),
    replacement: sdk(`entry/${entry}.ts`),
  })),
]

let tools
async function viteTools() {
  tools ??= await Promise.all([load("vite"), load("@vitejs/plugin-react"), load("@tailwindcss/vite")]).then(
    ([vite, react, tailwind]) => ({
      build: vite.build,
      createServer: vite.createServer,
      react: react.default,
      tailwind: tailwind.default,
    }),
  )
  return tools
}

/** Vite's options for a state: React, Tailwind when the app styles with the registry's theme, the aliases. */
export async function viteConfig(dir, { tailwind = false, sources } = {}) {
  const vite = await viteTools()
  return {
    configFile: false,
    logLevel: "silent",
    root: dir,
    base: "/",
    plugins: [
      ...(sources === undefined ? [] : [onlySources(sources)]),
      vite.react(),
      ...(tailwind ? [vite.tailwind()] : []),
    ],
    resolve: { alias: aliases },
  }
}

const registrySource = /^@source "[^"]*registry\/(?:ui|lib)";$/gm

// Spec: points the stylesheet's `@source` of the whole registry at the files the page reached, as in a project that added
// only the items it uses.
function onlySources(sources) {
  const lines = sources.map((path) => `@source "${posix(path)}";`).join("\n")
  return {
    name: "adoption-registry-sources",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(".css")) return undefined
      let first = true
      const next = code.replace(registrySource, () => {
        const replacement = first ? lines : ""
        first = false
        return replacement
      })
      return next === code ? undefined : next
    },
  }
}

const gzip = (code) => gzipSync(code, { level: 9 }).length

/**
 * Builds a state as its production page and measures it the way `tooling/perf/bundle.mjs` does: Vite with
 * `NODE_ENV` production and minified, each file gzipped at level 9. The page is what loads first: the HTML, the
 * entry's chunk and the chunks it imports statically, and the stylesheets; dynamic chunks count as `lazy`.
 */
export async function measureBuild(dir, options) {
  const vite = await viteTools()
  const run = async (sources) =>
    vite.build({
      ...(await viteConfig(dir, { ...options, sources })),
      mode: "production",
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
      build: { write: false, minify: true, emptyOutDir: false, chunkSizeWarningLimit: 100_000 },
    })
  let output = await run()
  if (options?.tailwind === true) output = await run(registryModules(modulesOf(output)))
  const files = outputFiles(output)
  const chunks = files.filter((file) => file.type === "chunk")
  const initial = new Set(chunks.filter((chunk) => chunk.isEntry).map((chunk) => chunk.fileName))
  for (let added = true; added;) {
    added = false
    for (const chunk of chunks)
      if (initial.has(chunk.fileName))
        for (const imported of chunk.imports)
          if (!initial.has(imported)) {
            initial.add(imported)
            added = true
          }
  }
  const page = { raw: 0, gzip: 0 }
  const lazy = { raw: 0, gzip: 0 }
  for (const file of files) {
    const code = file.type === "chunk" ? file.code : file.source
    const bucket = file.type === "chunk" && !initial.has(file.fileName) ? lazy : page
    bucket.raw += Buffer.byteLength(code)
    bucket.gzip += gzip(code)
  }
  return { page, lazy, modules: modulesOf(output) }
}

const outputFiles = (output) => (Array.isArray(output) ? output : [output]).flatMap((result) => result.output)

function modulesOf(output) {
  const chunks = outputFiles(output).filter((file) => file.type === "chunk")
  return [...new Set(chunks.flatMap((chunk) => chunk.moduleIds.map((id) => posix(id).replace(/^\0/, ""))))]
}

const registryModules = (modules) => {
  const folder = `${posix(resolve(root, "registry"))}/`
  return modules.filter((id) => id.startsWith(`${folder}ui/`) || id.startsWith(`${folder}lib/`))
}

let registryItems
function registry() {
  if (registryItems) return registryItems
  const { items } = JSON.parse(readFileSync(join(root, "registry.json"), "utf8"))
  registryItems = new Map(items.map((item) => [item.name, item]))
  return registryItems
}

const itemName = (dependency) => dependency.replace(/^@eskais\//, "")

/**
 * What `shadcn add` copies for the registry files a build reached: every item that ships one of them, with its
 * `registryDependencies`, counted in lines of every file those items install.
 */
export function registryCopied(modules) {
  const items = registry()
  const owner = new Map()
  for (const item of items.values())
    for (const file of item.files ?? []) owner.set(posix(resolve(root, file.path)), item.name)
  const chosen = new Set(modules.map((id) => owner.get(id.split("?")[0])).filter(Boolean))
  for (const name of chosen)
    for (const dependency of items.get(name)?.registryDependencies ?? []) chosen.add(itemName(dependency))
  let lines = 0
  const files = new Set()
  for (const name of chosen)
    for (const file of items.get(name)?.files ?? []) {
      const path = resolve(root, file.path)
      if (files.has(path) || !existsSync(path)) continue
      files.add(path)
      lines += lineCount(readFileSync(path, "utf8"))
    }
  return { items: [...chosen].toSorted(), files: files.size, lines }
}

/** Lines of the app's own code added and removed from one state to the next, as `git diff --numstat` counts them. */
export function lineDiff(before, after) {
  let added = 0
  let removed = 0
  for (const path of ownPaths) {
    const result = spawnSync(
      "git",
      ["diff", "--no-index", "--numstat", "--no-renames", posix(join(before, path)), posix(join(after, path))],
      { encoding: "utf8" },
    )
    if (result.status !== 0 && result.status !== 1) throw new Error(`git diff failed: ${result.stderr}`)
    for (const line of result.stdout.split("\n")) {
      const [plus, minus] = line.split("\t")
      if (plus === undefined || minus === undefined || plus === "-") continue
      added += Number(plus)
      removed += Number(minus)
    }
  }
  return { added, removed }
}
