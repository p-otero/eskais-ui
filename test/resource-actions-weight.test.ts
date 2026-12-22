import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { expect, test } from "vitest"

type Chunk = {
  type: string
  fileName: string
  isEntry: boolean
  imports: string[]
  modules: Record<string, { renderedLength: number }>
}
type Bundle = {
  generate(options: { format: "es" }): Promise<{ output: Chunk[] }>
  close(): Promise<void>
}
type Rolldown = { rolldown(options: unknown): Promise<Bundle> }

const root = resolve(import.meta.dirname, "..")
// Workaround: rolldown is App SDK's development dependency, not the root's.
const fromSdk = createRequire(resolve(root, "packages", "app-sdk", "package.json"))
const { rolldown } = (await import(pathToFileURL(fromSdk.resolve("rolldown")).href)) as Rolldown
const sdk = (...path: string[]) => resolve(root, "packages", "app-sdk", "src", ...path)
const entryId = "\0action-button.tsx"
const external = /^(react|react-dom|@tanstack\/[\w-]+|@ui-sdk\/[\w-]+|lucide-react|zod)(\/.*)?$/

// Perf: a page with an action's button, its dialog behind a press.
const page = `
  import { createElement } from "react"
  import { defineAction, defineApp, numberField } from "@eskais/app-sdk"
  import { DataLayer } from "@eskais/app-sdk/react"
  import { ResourceActionButton } from "@/components/ui/resource-actions"
  type Order = { id: number; total: number; can: { refund: boolean } }
  const refund = defineAction<Order>()({
    id: "orders.refund",
    input: { amount: numberField({ required: true, min: 1 }) },
    can: ({ row }) => row?.can?.refund,
    run: (order) => fetch("/api/orders/" + String(order.id) + "/refund", { method: "POST" }),
  })
  const app = defineApp({ actions: [refund] })
  const order: Order = { id: 1, total: 10, can: { refund: true } }
  export const Page = () => createElement(DataLayer, { app }, createElement(ResourceActionButton, { action: refund, on: order }))
`

async function firstLoad(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external,
    resolve: {
      alias: {
        "@eskais/app-sdk/blocks/react": sdk("react", "entry", "blocks.ts"),
        "@eskais/app-sdk/history/react": sdk("react", "entry", "history.ts"),
        "@eskais/app-sdk/blocks": sdk("entry", "blocks.ts"),
        "@eskais/app-sdk/history": sdk("entry", "history.ts"),
        "@eskais/app-sdk/files": sdk("entry", "files.ts"),
        "@eskais/app-sdk/react": sdk("react", "index.ts"),
        "@eskais/app-sdk": sdk("index.ts"),
        "@/components/ui": resolve(root, "registry", "ui"),
        "@/lib": resolve(root, "registry", "lib"),
      },
    },
    transform: { define: { "process.env.NODE_ENV": JSON.stringify("production") } },
    plugins: [
      {
        name: "action-button-entry",
        resolveId: (id: string) => (id === entryId ? id : undefined),
        load: (id: string) => (id === entryId ? { code: source, moduleType: "tsx" } : undefined),
      },
    ],
  })
  try {
    const { output } = await bundle.generate({ format: "es" })
    const chunks = new Map(
      output.flatMap((chunk) => (chunk.type === "chunk" ? [[chunk.fileName, chunk] as const] : [])),
    )
    const loaded = new Set(output.flatMap((chunk) => (chunk.type === "chunk" && chunk.isEntry ? [chunk.fileName] : [])))
    for (const name of loaded) for (const imported of chunks.get(name)?.imports ?? []) loaded.add(imported)
    return [...loaded].flatMap((name) =>
      Object.entries(chunks.get(name)?.modules ?? {}).flatMap(([id, info]) => (info.renderedLength > 0 ? [id] : [])),
    )
  } finally {
    await bundle.close()
  }
}

test("an action's button ships neither history's words nor amounts until its dialog or an agent needs them", async () => {
  const modules = await firstLoad(page)
  const named = (pattern: RegExp) => modules.filter((id) => pattern.test(id))
  expect(
    named(
      /[\\/](history[\\/](history-words|history)|i18n[\\/](flow|history)-messages|resource[\\/](amounts|list-all)|money[\\/]amount)\.ts$/,
    ),
  ).toEqual([])
  expect(named(/[\\/]registry[\\/]ui[\\/]resource-actions\.tsx$/)).toHaveLength(1)
}, 60_000)

// Perf: a form's fields with no relation, lines or group, and no hasMany.
const plainForm = `
  export { ResourceFields } from "@/components/ui/resource-fields"
`

test("a form's fields ship nothing that reads related records until a relation, lines, a group or hasMany asks", async () => {
  const modules = await firstLoad(plainForm)
  expect(
    modules.filter((id) =>
      /[\\/](field-through|field-child-rules|inline-row-fields|currency-paths|children-rules)\.ts$/.test(id),
    ),
  ).toEqual([])
  expect(modules.filter((id) => /[\\/]registry[\\/]ui[\\/]resource-fields\.tsx$/.test(id))).toHaveLength(1)
}, 60_000)
