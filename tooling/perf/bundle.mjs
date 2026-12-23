import { createRequire } from "node:module"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

const root = resolve(import.meta.dirname, "..", "..")
const require = createRequire(resolve(root, "apps", "showcase", "package.json"))
const { build } = await import(pathToFileURL(require.resolve("vite")).href)

const react = /^(react|react-dom)(\/.*)?$/
const uiSdk = /^@ui-sdk\//
const entryDir = resolve(import.meta.dirname, ".builds", "entries")

async function bundle(name, files, external) {
  await mkdir(entryDir, { recursive: true })
  const entry = resolve(entryDir, `${name}.ts`)
  const source = files.map((file) => `export * from ${JSON.stringify(resolve(root, file).replaceAll("\\", "/"))}`)
  await writeFile(entry, source.join("\n"))
  const output = await build({
    configFile: false,
    logLevel: "silent",
    root,
    // Perf: measure what an app ships: its production build replaces NODE_ENV and drops the development branches.
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: {
      alias: [
        { find: /^@\/components\/ui\/(.*)$/, replacement: `${resolve(root, "registry", "ui")}/$1` },
        { find: /^@\/lib\/(.*)$/, replacement: `${resolve(root, "registry", "lib")}/$1` },
        { find: /^@eskais\/app-sdk$/, replacement: resolve(root, "packages", "app-sdk", "src", "index.ts") },
        {
          find: /^@eskais\/app-sdk\/locales\/(.*)$/,
          replacement: `${resolve(root, "packages", "app-sdk", "locales")}/$1`,
        },
        {
          find: /^@eskais\/app-sdk\/appearance$/,
          replacement: resolve(root, "packages", "app-sdk", "src", "appearance", "light.ts"),
        },
        ...["react", "next", "next/server", "openapi", "query", "testing"].map((subpath) => ({
          find: new RegExp(`^@eskais/app-sdk/${subpath}$`),
          replacement: resolve(root, "packages", "app-sdk", "src", ...subpath.split("/"), "index.ts"),
        })),
        ...["i18n", "spring"].map((feature) => ({
          find: new RegExp(`^@eskais/app-sdk/${feature}$`),
          replacement: resolve(root, "packages", "app-sdk", "src", "entry", `${feature}.ts`),
        })),
        ...["files", "live", "history", "features", "settings", "auth", "blocks"].flatMap((feature) => [
          {
            find: new RegExp(`^@eskais/app-sdk/${feature}$`),
            replacement: resolve(root, "packages", "app-sdk", "src", "entry", `${feature}.ts`),
          },
          {
            find: new RegExp(`^@eskais/app-sdk/${feature}/react$`),
            replacement: resolve(root, "packages", "app-sdk", "src", "react", "entry", `${feature}.ts`),
          },
        ]),
      ],
    },
    build: {
      write: false,
      minify: true,
      emptyOutDir: false,
      lib: { entry, formats: ["es"], fileName: "entry" },
      rolldownOptions: { external: (id) => react.test(id) || (external && uiSdk.test(id)) },
    },
  })
  const chunks = (Array.isArray(output) ? output[0] : output).output.filter((chunk) => chunk.type === "chunk")
  const initial = new Set([chunks.find((chunk) => chunk.isEntry).fileName])
  for (let added = true; added;) {
    added = false
    for (const chunk of chunks) {
      if (!initial.has(chunk.fileName)) continue
      for (const imported of chunk.imports) {
        if (!initial.has(imported) && chunks.some((other) => other.fileName === imported)) {
          initial.add(imported)
          added = true
        }
      }
    }
  }
  const initialBytes = chunks
    .filter((chunk) => initial.has(chunk.fileName))
    .reduce((sum, chunk) => sum + gzip(chunk), 0)
  return { initialBytes, lazyBytes: gzipTogether(chunks.filter((chunk) => !initial.has(chunk.fileName))) }
}

const base = (file) => file.replace(/^.*\//, "").replace(/\.tsx?$/, "")

async function entryFiles(item, files) {
  const byName = new Map(files.map((file) => [base(file), file]))
  const edges = new Map()
  const lazyRoots = new Set()
  for (const file of files) {
    const source = await readFile(resolve(root, file), "utf8")
    const imports = [
      ...source.matchAll(/^import (?!type )(?:(?!\nimport )[^;])*?from "@\/components\/ui\/([\w-]+)"/gms),
    ].map((match) => match[1])
    edges.set(file, imports.map((name) => byName.get(name)).filter(Boolean))
    for (const [, name] of source.matchAll(/import\("@\/components\/ui\/([\w-]+)"\)/g)) {
      if (byName.has(name)) lazyRoots.add(byName.get(name))
    }
  }
  const reach = (starts) => {
    const seen = new Set(starts)
    for (const file of seen) for (const next of edges.get(file) ?? []) seen.add(next)
    return seen
  }
  const lazy = reach(lazyRoots)
  // Perf: a project imports the item's own module, so it's in the first load even when a sibling loads it on demand.
  const eager = reach(files.filter((file) => !lazy.has(file) || base(file) === item))
  return files.filter((file) => !lazy.has(file) || eager.has(file))
}

// Perf: library mode inlines every `new URL(…, import.meta.url)` asset as base64, where an app's build emits a file it
// fetches only when the code asks: the DJ booth's 12 MB onnxruntime wasm would count once in each chunk that names it.
const base64 = /[A-Za-z0-9+/=]/
function withoutInlinedAssets(code) {
  let out = ""
  let from = 0
  for (let at = code.indexOf(";base64,"); at !== -1; at = code.indexOf(";base64,", from)) {
    let end = at + 8
    while (end < code.length && base64.test(code[end])) end++
    out += code.slice(from, end - at - 8 > 4096 ? at + 8 : end)
    from = end
  }
  return out + code.slice(from)
}

const gzip = (chunk) => gzipSync(withoutInlinedAssets(chunk.code), { level: 9 }).length
// Perf: the first load is what a browser downloads, chunk by chunk. The lazy part is gzipped as one file, so how many
// chunks the bundler cuts it into doesn't move the number, only what it holds does.
const gzipTogether = (chunks) =>
  chunks.length === 0
    ? 0
    : gzipSync(
        chunks
          .map((chunk) => withoutInlinedAssets(chunk.code))
          .toSorted()
          .join("\n"),
        { level: 9 },
      ).length
const kb = (bytes) => Math.round(bytes / 102.4) / 10

/** `uiSdkShare: false` skips the second build per item, for CI, which checks only the total. */
async function measureBundles({ items: names, uiSdkShare = true } = {}) {
  const registry = JSON.parse(await readFile(resolve(root, "registry.json"), "utf8"))
  const items = registry.items
    .filter((item) => ["registry:ui", "registry:lib", "registry:block"].includes(item.type))
    .filter((item) => !names || names.includes(item.name))
    .map((item) => ({ name: item.name, files: item.files.map((file) => file.path).filter((p) => /\.tsx?$/.test(p)) }))
    .filter((item) => item.files.length > 0 && !item.files.some((file) => file.endsWith("test-utils.ts")))
  const rows = []
  for (const item of items) {
    try {
      const entries = await entryFiles(item.name, item.files)
      const full = await bundle(item.name, entries, false)
      if (!uiSdkShare) {
        rows.push({ item: item.name, gzipKB: kb(full.initialBytes), lazyKB: kb(full.lazyBytes) })
        continue
      }
      const own = await bundle(item.name, entries, true)
      rows.push({
        item: item.name,
        gzipKB: kb(full.initialBytes),
        lazyKB: kb(full.lazyBytes),
        uiSdkKB: kb(full.initialBytes - own.initialBytes),
        uiSdkShare: `${String(Math.round(((full.initialBytes - own.initialBytes) / full.initialBytes) * 100))}%`,
      })
    } catch (error) {
      if (!uiSdkShare) throw error
      rows.push({ item: item.name, error: String(error.message ?? error).slice(0, 120) })
    }
  }
  return rows.toSorted((a, b) => (b.gzipKB ?? 0) - (a.gzipKB ?? 0))
}

export { measureBundles }

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const only = process.argv.slice(2)
  console.table(await measureBundles(only.length > 0 ? { items: only } : {}))
}
