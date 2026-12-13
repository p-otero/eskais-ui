import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

import { describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { loadModule } from "../../src/cli/load-module.ts"

const sdk = resolve(import.meta.dirname, "../../src/index.ts").replaceAll("\\", "/")

function project(files: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), "app-sdk-load-"))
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
import { defineApp, defineLocale, defineLocales, definePermissions } from "${sdk}"
import "./app.css"
import en from "@/messages/en.json"

const Op = { read: "orders.read" } as const

export const app = defineApp({
  id: "shop",
  resources: [orders],
  permissions: definePermissions({ operations: Op, uses: { list: Op.read }, rules: {} }),
  i18n: defineLocales({ locales: [defineLocale("en", { messages: en })], default: "en" }),
})
`,
  "src/app.css": ".app { color: red }",
  "src/messages/en.json": JSON.stringify({ resources: { orders: { label: { one: "Order", other: "Orders" } } } }),
  "src/orders.tsx": `import { defineResource, memoryService } from "${sdk}"
import logo from "./logo.svg"
import type { Order } from "@/types"

const Logo = () => <img src={logo} alt="" />

export const orders = defineResource<Order>()({
  key: "orders",
  service: memoryService<Order, number>({ rows: [{ id: 1, total: import.meta.env.DEV ? 1 : 2 }] }),
  columns: [{ key: "total", render: () => <Logo /> }],
})
`,
  "src/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
  "node_modules/react/package.json": JSON.stringify({ name: "react", exports: { "./jsx-runtime": "./jsx.js" } }),
  "node_modules/react/jsx.js": "exports.jsx = (type, props) => ({ type, props })",
  "src/types.ts": "export type Order = { id: number; total: number }",
}

describe("the module app-sdk check and openapi load", () => {
  test("may use path aliases, JSX, JSON, styles, images, Vite's env and server-only, and leaves nothing behind", async () => {
    const root = project(viteApp)
    const lines: string[] = []
    const code = await main(["openapi"], root, (line) => lines.push(line))
    expect(code, lines.join("\n")).toBe(0)
    const document: unknown = JSON.parse(lines.join("\n"))
    expect(document).toMatchObject({ info: { title: "shop" } })
    expect(readdirSync(root).toSorted()).toEqual(["node_modules", "src", "tsconfig.json"])
    expect(readdirSync(join(root, "node_modules"))).toEqual(["react"])
  })

  test("may import the package's own catalogs, as every app with a locale does", async () => {
    const root = project({
      "app.ts": `import en from "@eskais/app-sdk/locales/en.json"\nexport const saves = en.save`,
      "node_modules/@eskais/app-sdk/package.json": JSON.stringify({
        name: "@eskais/app-sdk",
        type: "module",
        exports: { "./locales/en.json": "./locales/en.json" },
      }),
      "node_modules/@eskais/app-sdk/locales/en.json": JSON.stringify({ save: "Save" }),
    })
    expect(await loadModule(root, join(root, "app.ts"))).toMatchObject({ saves: "Save" })
  })

  test("an import that isn't there fails naming it, and so does a module that throws", async () => {
    const root = project({
      "gone.ts": `import { orders } from "@/gone"\nexport const app = orders`,
      "throws.ts": `throw new Error("DATABASE_URL isn't set")`,
    })
    await expect(loadModule(root, join(root, "gone.ts"))).rejects.toThrow("@/gone")
    await expect(loadModule(root, join(root, "throws.ts"))).rejects.toThrow("DATABASE_URL isn't set")
  })
})
