import { mkdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gzipSync } from "node:zlib"

import { catalogPart, primitiveEntries, subpathEntries } from "../../packages/app-sdk/test/primitive-entries.ts"

const root = resolve(import.meta.dirname, "..", "..")
const given = process.argv.find((arg) => arg.startsWith("--sdk="))?.slice("--sdk=".length)
const sdk = resolve(given ?? resolve(root, "packages", "app-sdk"), "src")
const require = createRequire(resolve(root, "apps", "showcase", "package.json"))
const { build } = await import(pathToFileURL(require.resolve("vite")).href)

const external = /^(react|react-dom|@tanstack\/[\w-]+)(\/.*)?$/
const entryDir = resolve(import.meta.dirname, ".builds", "app-sdk-entries")

async function bundleEntry(name, source) {
  await mkdir(entryDir, { recursive: true })
  const entry = resolve(entryDir, `${name.replaceAll(/[^\w-]+/g, "-")}.ts`)
  await writeFile(entry, source)
  const output = await build({
    configFile: false,
    logLevel: "silent",
    root,
    // Perf: measure what an app ships: its production build replaces NODE_ENV and drops the development branches.
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: {
      alias: [
        { find: /^@eskais\/app-sdk$/, replacement: resolve(sdk, "index.ts") },
        { find: /^@eskais\/app-sdk\/([\w-]+)$/, replacement: resolve(sdk, "entry", "$1.ts") },
      ],
    },
    build: {
      write: false,
      minify: true,
      emptyOutDir: false,
      // Perf: an app's build, not a library's: a chunk loaded on demand reads what the entry already has from it.
      rolldownOptions: {
        input: entry,
        preserveEntrySignatures: "allow-extension",
        external: (id) => external.test(id),
      },
    },
  })
  const chunks = (Array.isArray(output) ? output[0] : output).output.filter((chunk) => chunk.type === "chunk")
  const initial = new Set([chunks.find((chunk) => chunk.isEntry).fileName])
  for (let added = true; added;) {
    added = false
    for (const chunk of chunks) {
      if (!initial.has(chunk.fileName)) continue
      for (const imported of chunk.imports) {
        if (!initial.has(imported)) {
          initial.add(imported)
          added = true
        }
      }
    }
  }
  const modules = []
  let gzip = 0
  const lazyCode = []
  for (const chunk of chunks) {
    if (!initial.has(chunk.fileName)) {
      lazyCode.push(chunk.code)
      continue
    }
    gzip += gzipSync(chunk.code, { level: 9 }).length
    for (const [id, info] of Object.entries(chunk.modules)) {
      if (info.renderedLength > 0) modules.push({ id, bytes: info.renderedLength })
    }
  }
  // Perf: like the items' lazy part, one gzip of every lazy chunk, so the number doesn't follow how many chunks there are.
  const lazy = lazyCode.length === 0 ? 0 : gzipSync(lazyCode.toSorted().join("\n"), { level: 9 }).length
  return { gzip, lazy, modules: modules.toSorted((a, b) => b.bytes - a.bytes) }
}

const kb = (bytes) => Math.round(bytes / 102.4) / 10

/**
 * Each primitive entry's first-load gzip size in KB with React and TanStack external, the lazy chunks it may load
 * later, the catalog parts in its first bytes and its modules by minified size.
 */
export async function measureAppSdkEntries() {
  const rows = []
  for (const [name, source] of Object.entries({ ...primitiveEntries, ...subpathEntries })) {
    const { gzip, lazy, modules } = await bundleEntry(name, source)
    rows.push({
      entry: name,
      gzipKB: kb(gzip),
      lazyKB: kb(lazy),
      catalog: modules.filter((module) => catalogPart.test(module.id)).map((module) => relative(sdk, module.id)),
      modules,
    })
  }
  return rows
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const rows = await measureAppSdkEntries()
  console.table(
    rows.map(({ entry, gzipKB, lazyKB, catalog }) => ({ entry, gzipKB, lazyKB, catalog: catalog.join(" ") })),
  )
  if (process.argv.includes("--modules")) {
    for (const row of rows) {
      console.log(`\n${row.entry}`)
      for (const module of row.modules.slice(0, 30))
        console.log(`  ${String(module.bytes).padStart(7)}  ${relative(root, module.id)}`)
    }
  }
}
