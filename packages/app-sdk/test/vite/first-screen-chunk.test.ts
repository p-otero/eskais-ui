import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { afterAll, describe, expect, test } from "vitest"

import { firstScreenChunk } from "../../src/vite/index.ts"

const repository = resolve(import.meta.dirname, "../../../..")
const viteEntry = createRequire(join(repository, "apps/showcase/package.json")).resolve("vite")
const viteFolder = viteEntry.slice(
  0,
  viteEntry.lastIndexOf(`${join("node_modules", "vite")}`) + "node_modules/vite".length,
)
const plugin = resolve(import.meta.dirname, "../../src/vite/index.ts").replaceAll("\\", "/")

type Chunk = {
  type: "chunk"
  isEntry: boolean
  fileName: string
  imports: string[]
  dynamicImports: string[]
  code: string
}
type Build = (config: object) => Promise<{ output: (Chunk | { type: "asset" })[] }>

const isVite = (value: unknown): value is { build: Build } =>
  typeof value === "object" && value !== null && "build" in value && typeof value.build === "function"
const loaded: unknown = await import(pathToFileURL(viteEntry).href)
if (!isVite(loaded)) throw new Error(`${viteEntry} exports no build()`)
const vite = loaded

const roots: string[] = []
const links: string[] = []

// Spec: the link to Vite goes first, so removing the project never reaches the repository's packages.
afterAll(() => {
  for (const link of links) unlinkSync(link)
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

const exported = (name: string) => `export const ${name} = (value) => [${JSON.stringify(name)}, value].join(":")\n`

// Spec: an app whose first screen comes in several chunks: the modules it shares with its routes go in a chunk of their own.
const app: Readonly<Record<string, string>> = {
  "index.html": `<!doctype html><html><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>`,
  "src/main.js": `import { table } from "./table.js"
import { menu } from "./menu.js"
const routes = { "/orders": () => import("./orders.js"), "/settings": () => import("./settings.js") }
document.querySelector("#app").textContent = table(menu("x"))
routes[location.pathname]?.().then((route) => route.render())
`,
  "src/table.js": `import { format } from "./format.js"\nimport { words } from "./words.js"\nexport const table = (value) => format(words(value))\n`,
  "src/menu.js": `import { words } from "./words.js"\nexport const menu = (value) => words(value)\n`,
  "src/orders.js": `import { format } from "./format.js"\nimport { chart } from "./chart.js"\nexport const render = () => chart(format("orders"))\n`,
  "src/settings.js": `import { words } from "./words.js"\nimport { chart } from "./chart.js"\nexport const render = () => chart(words("settings"))\n`,
  "src/format.js": exported("format"),
  "src/words.js": exported("words"),
  "src/chart.js": exported("chart"),
}

function project(files: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), "app-sdk-first-screen-"))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  roots.push(root)
  if (files["node_modules/vite/package.json"] === undefined) {
    mkdirSync(join(root, "node_modules"))
    symlinkSync(viteFolder, join(root, "node_modules/vite"), "junction")
    links.push(join(root, "node_modules/vite"))
  }
  return root
}

function logger() {
  const said: string[] = []
  const say = (message: string) => {
    said.push(message)
  }
  return {
    said,
    customLogger: {
      info: say,
      warn: say,
      warnOnce: say,
      error: say,
      clearScreen: () => {},
      hasErrorLogged: () => false,
      hasWarned: false,
    },
  }
}

const shared = { name: "shared", test: /(format|words)\.js$/u }

type Options = { plugins?: object[]; customLogger?: object; configFile?: string; input?: Record<string, string> }

async function chunksOf(root: string, { input, ...options }: Options = {}) {
  const { output } = await vite.build({
    root,
    configFile: false,
    logLevel: "info",
    ...options,
    build: {
      write: false,
      minify: false,
      rolldownOptions: { ...(input ? { input } : {}), output: { codeSplitting: { groups: [shared] } } },
    },
  })
  const chunks = output.filter((file): file is Chunk => file.type === "chunk")
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const first = new Set<string>()
  const add = (name: string) => {
    if (first.has(name)) return
    first.add(name)
    for (const imported of byName.get(name)?.imports ?? []) add(imported)
  }
  for (const chunk of chunks) if (chunk.isEntry) add(chunk.fileName)
  return { chunks, first: [...first].map((name) => byName.get(name)!) }
}

describe("firstScreenChunk", () => {
  test("ships what every load downloads in one chunk, and each route keeps its own", async () => {
    const root = project(app)
    const plain = await chunksOf(root)
    expect(plain.first.length).toBeGreaterThan(1)

    const { said, customLogger } = logger()
    const grouped = await chunksOf(root, { plugins: [firstScreenChunk()], customLogger })
    expect(grouped.first).toHaveLength(1)
    const [entry] = grouped.first
    for (const module of ["format", "words"]) expect(entry!.code).toContain(`"${module}"`)
    expect(entry!.code).not.toContain(`"chart"`)
    expect(entry!.dynamicImports).toHaveLength(2)
    expect(said.some((line) => line.includes("first-screen chunks go in one"))).toBe(true)
  })

  test("from the app's config file, as a project writes it", async () => {
    const root = project({
      ...app,
      "vite.config.mjs": `import { firstScreenChunk } from ${JSON.stringify(plugin)}\nexport default { plugins: [firstScreenChunk()] }\n`,
    })
    const { first } = await chunksOf(root, { configFile: join(root, "vite.config.mjs") })
    expect(first).toHaveLength(1)
  })

  test("an app with two entries builds as usual, and the build says why", async () => {
    const root = project({ ...app, "admin.html": app["index.html"]!.replace("main.js", "orders.js") })
    const input = { main: join(root, "index.html"), admin: join(root, "admin.html") }
    const plain = await chunksOf(root, { input })
    const { said, customLogger } = logger()
    const grouped = await chunksOf(root, { plugins: [firstScreenChunk()], customLogger, input })

    expect(grouped.chunks.map((chunk) => chunk.code)).toEqual(plain.chunks.map((chunk) => chunk.code))
    expect(said).toContainEqual(
      expect.stringContaining("builds as usual: it groups an app with one entry, and this one has 2"),
    )
  })

  test("a first pass that fails leaves the build as usual, with the reason", async () => {
    const root = project(app)
    let builds = 0
    const failsFirst = {
      name: "fails-first",
      buildStart() {
        builds += 1
        if (builds === 1) throw new Error("the first pass broke")
      },
    }
    const plain = await chunksOf(root)
    const { said, customLogger } = logger()
    const grouped = await chunksOf(root, { plugins: [firstScreenChunk(), failsFirst], customLogger })
    expect(grouped.first.length).toBe(plain.first.length)
    expect(said).toContainEqual(expect.stringContaining("builds as usual: its first pass failed"))
    expect(said).toContainEqual(expect.stringContaining("the first pass broke"))
  })

  test("a Vite that doesn't bundle with Rolldown builds as usual, and the build says why", async () => {
    const root = project({
      ...app,
      "node_modules/vite/package.json": JSON.stringify({ name: "vite", version: "7.3.0", main: "index.js" }),
      "node_modules/vite/index.js": "exports.build = () => { throw new Error('not called') }\n",
    })
    const plain = await chunksOf(root)
    const { said, customLogger } = logger()
    const grouped = await chunksOf(root, { plugins: [firstScreenChunk()], customLogger })
    expect(grouped.first.length).toBe(plain.first.length)
    expect(said).toContainEqual(expect.stringContaining("builds as usual: it needs Vite 8 or later"))
  })
})
