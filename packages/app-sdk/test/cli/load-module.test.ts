import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { aliasesOf } from "../../src/cli/tsconfig-paths.ts"

const cli = resolve(import.meta.dirname, "../../src/cli/cli.ts")
const sdk = resolve(import.meta.dirname, "../../src/index.ts").replaceAll("\\", "/")

const roots: string[] = []

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function project(files: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), "app-sdk-load-"))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  return root
}

const viteApp = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: { jsx: "react-jsx", paths: { "@/*": ["./src/*"] } },
    include: ["src"],
  }),
  "src/app.ts": `import "server-only"
import { orders } from "@/orders"
import { defineApp, defineLocale } from "${sdk}"
import "./app.css"
import en from "@/messages/en.json"

export const app = defineApp({
  id: "shop",
  resources: [orders],
  permissions: { ordersRead: "orders.read" },
  locales: [defineLocale("en", { messages: en })],
})
`,
  "src/app.css": ".app { color: red }",
  "src/messages/en.json": JSON.stringify({ resources: { orders: { label: { one: "Order", other: "Orders" } } } }),
  "src/orders.tsx": `import { data, defineResource, memoryService, numberField, withUi } from "${sdk}"
import logo from "./logo.svg"
import type { Order } from "@/types"

const Logo = () => <img src={logo} alt="" />
const anything = { "~standard": { version: 1, vendor: "app", validate: (value) => ({ value }) } }

export const orders = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService<Order, number>({ rows: [{ id: 1, total: import.meta.env.DEV ? 1 : 2 }] }),
  title: (row) => String(row.id),
  fields: { id: data(anything), total: withUi(numberField, { cell: Logo })({ required: true }) },
})
`,
  "src/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
  "node_modules/react/package.json": JSON.stringify({ name: "react", exports: { "./jsx-runtime": "./jsx.js" } }),
  "node_modules/react/jsx.js": "exports.jsx = (type, props) => ({ type, props })",
  "src/types.ts": "export type Order = { id: number; total: number }",
}

// Spec: where the project's packages put a compiler: Rolldown within Vite, as pnpm and npm leave it, or Next.js.
function link(root: string, path: string, name: string) {
  const manifest = createRequire(import.meta.url).resolve(`${name}/package.json`)
  mkdirSync(dirname(join(root, path)), { recursive: true })
  symlinkSync(dirname(manifest), join(root, path), "junction")
}

// Spec: in a Node of its own, as the bin runs: Vitest would load the project's sources through Vite.
function run(cwd: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" })
  return { code: status, output: `${stdout}${stderr}` }
}

const withVite = (root: string) => {
  mkdirSync(join(root, "node_modules/vite"), { recursive: true })
  writeFileSync(join(root, "node_modules/vite/package.json"), JSON.stringify({ name: "vite", version: "8.0.0" }))
  link(root, "node_modules/vite/node_modules/rolldown", "rolldown")
}
const withNext = (root: string) => {
  link(root, "node_modules/next", "next")
}
const alone = () => {}

const plainOrders = `import { defineResource, memoryService, numberField } from "${sdk}"
import type { Order } from "@/types"

export const orders = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService<Order, number>({ rows: [{ id: 1, total: import.meta.env.DEV ? 1 : 2 }] }),
  title: (row) => String(row.id),
  fields: { total: numberField({ required: true }) },
})
`
const { "src/orders.tsx": _withJsx, ...withoutJsx } = viteApp

describe("the module app-sdk check and openapi load", { timeout: 30_000 }, () => {
  test.each([
    ["with Vite's Rolldown", withVite, viteApp],
    ["with the compiler of Next.js", withNext, viteApp],
    ["in Node alone, without JSX", alone, { ...withoutJsx, "src/orders.ts": plainOrders }],
  ])(
    "may use path aliases, JSON, styles, images, Vite's env and server-only, and leaves nothing behind: %s",
    (_name, install, files) => {
      const root = project(files)
      install(root)
      const packages = readdirSync(join(root, "node_modules"))
      const { code, output } = run(root, "openapi")
      expect(code, output).toBe(0)
      expect(JSON.parse(output)).toMatchObject({ info: { title: "shop" } })
      expect(readdirSync(root).toSorted()).toEqual(["node_modules", "src", "tsconfig.json"])
      expect(readdirSync(join(root, "node_modules"))).toEqual(packages)
    },
  )

  test.each([
    ["Vite's Rolldown", withVite],
    ["Node alone", alone],
  ])("may import the package's own catalogs, as every app with a locale does: %s", (_name, install) => {
    const root = project({
      "app.ts": `import en from "@eskais/app-sdk/locales/en.json"\nthrow new Error("en says " + en.save)`,
      "node_modules/@eskais/app-sdk/package.json": JSON.stringify({
        name: "@eskais/app-sdk",
        type: "module",
        exports: { "./locales/en.json": "./locales/en.json" },
      }),
      "node_modules/@eskais/app-sdk/locales/en.json": JSON.stringify({ save: "Save" }),
    })
    install(root)
    expect(run(root, "check").output).toContain("en says Save")
  })

  test.each([
    ["Vite's Rolldown", withVite],
    ["the compiler of Next.js", withNext],
    ["Node alone", alone],
  ])("an import that isn't there fails naming it, and so does a module that throws: %s", (_name, install) => {
    const root = project({
      "gone.ts": `import { orders } from "@/gone"\nexport const app = orders`,
      "throws.ts": `throw new Error("DATABASE_URL isn't set")`,
    })
    install(root)
    const gone = run(root, "check", "--app", "gone.ts")
    expect(gone.code).toBe(1)
    expect(gone.output).toContain("@/gone")
    expect(gone.output).not.toContain("rolldown")
    expect(run(root, "check", "--app", "throws.ts").output).toContain("DATABASE_URL isn't set")
  })

  test.each([
    ["Vite's Rolldown", withVite],
    ["the compiler of Next.js", withNext],
    ["Node alone", alone],
  ])("check reads the words beside the app in one copy with it, and a language's own: %s", (_name, install) => {
    const root = project({
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
      "app.ts": `import { defineApp, defineLocale } from "${sdk}"
const es = defineLocale("es", { words: { orders: () => import("@/es") } })
export const app = defineApp({ resources: [], locales: [defineLocale("en"), es] })`,
      "size.ts": `import { defineValues } from "${sdk}"
export const size = defineValues({ big: "Big" })
export const pace = defineValues({ slow: "Slow" })`,
      "es.ts": `import { translate } from "${sdk}"
import { size } from "@/size"
export default [translate(size, "es", { big: "Grande" })]`,
    })
    install(root)
    const { code, output } = run(root, "check")
    expect(code, output).toBe(0)
    expect(output).toContain('pace (size.ts) shows "Slow" in es')
    expect(output).toMatch(/0 errors, 1 warning$/mu)
  })

  test.each([
    ["package-lock.json", "npm install -D rolldown"],
    ["pnpm-lock.yaml", "pnpm add -D rolldown"],
    ["yarn.lock", "yarn add -D rolldown"],
    ["bun.lock", "bun add -d rolldown"],
  ])("without a compiler for its JSX, says which file has it and how to add one: %s", (lockfile, command) => {
    const { code, output } = run(project({ ...viteApp, [lockfile]: "" }), "check")
    expect(code).toBe(1)
    expect(output).toContain("orders.tsx:5")
    expect(output).toContain(command)
  })
})

describe("the paths of a tsconfig", () => {
  test("come from the one it extends, relative to the file that has them, through comments and trailing commas", () => {
    const root = project({
      "config/base.json": `{
  // "paths": { "@/*": ["./wrong/*"] },
  "compilerOptions": { /* the "@/*" alias */ "paths": { "@/*": ["../src/*",], "@/lib/*": ["../lib/*"], "~": ["../app"], }, },
}`,
      "app/tsconfig.json": JSON.stringify({ extends: "../config/base" }),
    })
    const aliases = aliasesOf(join(root, "app"))
    expect(aliases("@/orders")).toEqual([join(root, "src", "orders")])
    expect(aliases("@/lib/money")).toEqual([join(root, "lib", "money")])
    expect(aliases("~")).toEqual([join(root, "app")])
    expect(aliases("react")).toEqual([])
  })
})
