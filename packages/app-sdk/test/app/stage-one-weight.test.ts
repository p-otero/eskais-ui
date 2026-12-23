import { resolve } from "node:path"

import { rolldown } from "rolldown"
import { expect, test } from "vitest"

const src = resolve(import.meta.dirname, "..", "..", "src")
const entryId = "\0stage-one.ts"
const external = /^(react|react-dom|@tanstack\/[\w-]+)(\/.*)?$/

// Perf: an app's first step, `defineApp` with its actions and TanStack's `useMutation`, ships what runs them only.
const stageOne = `
  import { defineAction, defineApp } from "@eskais/app-sdk"
  import { mutationOptionsOf } from "@eskais/app-sdk/query"
  type Order = { id: number; can: { refund: { allowed: boolean; reason?: string } } }
  export const refund = defineAction<Order>()({
    id: "orders.refund",
    can: ({ row }) => row.can.refund,
    run: (order) => fetch("/api/orders/" + String(order.id) + "/refund", { method: "POST" }),
    invalidates: [["orders"]],
  })
  export const exportAll = defineAction({ id: "orders.export", can: ({ has }) => has("orders.export"), run: () => fetch("/api/orders.csv") })
  export const app = defineApp({ actions: [refund, exportAll], permissions: { ordersExport: "orders.export" } })
  export const options = (user: { permissions: string[] }) => mutationOptionsOf(refund, { me: app.as(user) })
  export const reason = (user: { permissions: string[] }, order: Order) => app.as(user).check(refund, { on: order })
`

// Perf: a plain list screen in a `DataLayer`, with a button that runs an action, ships no feature's labels.
const listScreen = `
  import { createElement } from "react"
  import { defineAction, defineResource, numberField, restService } from "@eskais/app-sdk"
  import { DataLayer, useAction, useLabels, useResourceList } from "@eskais/app-sdk/react"
  import { dataLabelsOf } from "@eskais/app-sdk"
  type Order = { id: number; total: number }
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: restService<Order, number>("/api/orders"),
    title: (row) => String(row.id),
    fields: { id: numberField({ readOnly: true }), total: numberField({ required: true }) },
  })
  const archive = defineAction(orders, { id: "orders.archive", run: (order) => fetch("/api/orders/" + String(order.id), { method: "DELETE" }) })
  function Orders() {
    const list = useResourceList(orders)
    const labels = useLabels(dataLabelsOf, orders)
    const run = useAction(archive, { on: list.rows[0] })
    return createElement("p", { onClick: () => void run.run() }, list.rows.length === 0 ? labels.empty(orders.label(2)) : String(list.total))
  }
  export const Screen = () => createElement(DataLayer, { resources: [orders] }, createElement(Orders))
`

// Perf: a button that runs an action in a `DataLayer` ships no feature's labels either.
const actionButton = `
  import { createElement } from "react"
  import { defineAction } from "@eskais/app-sdk"
  import { DataLayer, useAction } from "@eskais/app-sdk/react"
  const ping = defineAction({ id: "ping", run: () => fetch("/api/ping", { method: "POST" }) })
  function Ping() {
    const run = useAction(ping)
    return createElement("button", { onClick: () => void run.run() }, "Ping")
  }
  export const Screen = () => createElement(DataLayer, null, createElement(Ping))
`

const featureLabels =
  /[\\/]i18n[\\/](catalog-en-(features|lines|records|history|palette|notifications|appearance)|(flow|history|lines|schedule|thread|series|board|palette|workflow|upload|work|edit-conflict|notifications|appearance|handler)-messages|view-sharing-labels|tenant-labels)\.ts$|[\\/]core[\\/]governance-labels\.ts$/

async function firstLoad(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external,
    resolve: {
      alias: {
        "@eskais/app-sdk/query": resolve(src, "query", "index.ts"),
        "@eskais/app-sdk/react": resolve(src, "react", "index.ts"),
        "@eskais/app-sdk": resolve(src, "index.ts"),
      },
    },
    plugins: [
      {
        name: "stage-one-entry",
        resolveId: (id) => (id === entryId ? id : undefined),
        load: (id) => (id === entryId ? { code: source, moduleType: "ts" } : undefined),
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

test("an app of actions ships neither ICU MessageFormat nor what sends a request", async () => {
  const modules = await firstLoad(stageOne)
  const named = (pattern: RegExp) => modules.filter((id) => pattern.test(id))
  expect(named(/[\\/]action[\\/]action-request\.ts$/)).toEqual([])
  expect(named(/[\\/]i18n[\\/](format|define-locale|catalog-en)\.ts$/)).toEqual([])
  expect(named(/[\\/]action[\\/]action\.ts$/)).toHaveLength(1)
}, 60_000)

test("a plain list screen ships the records' labels and no feature's", async () => {
  const modules = await firstLoad(listScreen)
  expect(modules.filter((id) => featureLabels.test(id))).toEqual([])
  expect(modules.filter((id) => /[\\/]i18n[\\/]catalog-en\.ts$/.test(id))).toHaveLength(1)
}, 60_000)

test("an action in a DataLayer ships no feature's labels", async () => {
  const modules = await firstLoad(actionButton)
  expect(modules.filter((id) => featureLabels.test(id))).toEqual([])
}, 60_000)
