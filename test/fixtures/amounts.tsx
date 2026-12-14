import en from "@eskais/app-sdk/locales/en.json"
import {
  ActionTargetKind,
  Aggregate,
  createSession,
  defineAction,
  defineAudit,
  defineDashboard,
  defineErrors,
  defineImport,
  defineLocale,
  defineMetric,
  defineResource,
  embeds,
  memoryRouter,
  memoryService,
  quantityTimes,
  RevisionKind,
  type HistorySource,
  type Revision,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { z } from "zod"

import { ToastStack } from "@/components/ui/toast"

const english = defineLocale("en", { base: en, currency: "EUR" })

const line = z.object({
  id: z.number(),
  product: z.string().meta({ title: "Product" }),
  price: z.int().min(0).meta({ title: "Price" }),
  quantity: z.int().min(1).meta({ title: "Quantity" }),
})

const order = z.object({
  id: z.number(),
  number: z.string().min(1).meta({ title: "Number" }),
  currency: z.enum(["EUR", "JPY", "BHD"]).meta({ title: "Currency" }),
  total: z.int().meta({ title: "Total" }),
  lines: z.array(line).optional().meta({ title: "Lines" }),
})
type Order = z.infer<typeof order>

/** 12.34 €, 1500 ¥ and 1005.005 BHD, each stored in its currency's minor units. */
const orderRows: Order[] = [
  {
    id: 1,
    number: "A-1",
    currency: "EUR",
    total: 1234,
    lines: [{ id: 1, product: "Bolt", price: 250, quantity: 2 }],
  },
  {
    id: 2,
    number: "A-2",
    currency: "JPY",
    total: 1500,
    lines: [{ id: 2, product: "Nut", price: 750, quantity: 2 }],
  },
  { id: 3, number: "A-3", currency: "BHD", total: 1_005_005, lines: [] },
]

const revisions: Revision<Order>[] = [
  { id: "r3", at: Date.UTC(2026, 11, 3), actor: { id: "ana", name: "Ana" }, snapshot: orderRows[0]! },
  {
    id: "r2",
    at: Date.UTC(2026, 11, 2),
    actor: { id: "ana", name: "Ana" },
    snapshot: { ...orderRows[0]!, currency: "JPY", total: 1200 },
  },
  {
    id: "r1",
    at: Date.UTC(2026, 11, 1),
    kind: RevisionKind.created,
    snapshot: { ...orderRows[0]!, currency: "JPY", total: 900 },
  },
]

const history: HistorySource<Order, number> = {
  list: () => Promise.resolve({ items: revisions, total: revisions.length }),
}

function amountShop() {
  const service = memoryService(order, { rows: orderRows, versioned: true })
  const orders = defineResource<Order>()({
    key: "amount-orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    service,
    title: (row) => row.number,
    audit: { history },
    relations: { lines: embeds(z.array(line)) },
    columns: [
      { key: "number" },
      { key: "total", minorUnits: true, currency: (row) => row.currency, editable: true, sortable: true },
    ],
    fields: [
      { key: "number" },
      { key: "currency" },
      { key: "total" },
      {
        key: "lines",
        fields: [
          { key: "product" },
          { key: "price", minorUnits: true, currency: (_line, record) => String(record.currency) },
          { key: "quantity" },
        ],
        total: { amount: quantityTimes("price") },
      },
    ],
    filters: [{ key: "total" }],
  })
  const refunds: unknown[] = []
  const refund = defineAction<Order, { total: number }, Order>({
    id: "orders.refund",
    label: "Refund",
    resource: orders,
    input: z.object({ total: z.int().min(100) }),
    preview: (target, input) => {
      const row = target.kind === ActionTargetKind.row ? target.row : undefined
      return Promise.resolve({
        summary: "Refunds part of the order",
        records: row
          ? [
              {
                id: String(row.id),
                title: row.number,
                record: row,
                changes: [{ path: "total", before: row.total, after: row.total - input.total }],
              },
            ]
          : [],
      })
    },
    run: (target, input, context) => {
      if (target.kind !== ActionTargetKind.row) throw new TypeError("row only")
      refunds.push(input)
      return service.update(target.row.id, { total: target.row.total - input.total }, context)
    },
  })
  const revenue = defineMetric(orders, {
    id: "revenue",
    label: "Revenue",
    aggregate: Aggregate.sum,
    field: "total",
    filter: { currency: "EUR" },
    currency: "EUR",
    target: 5000,
  })
  const byNumber = defineMetric(orders, {
    id: "byNumber",
    label: "By order",
    aggregate: Aggregate.sum,
    field: "total",
    filter: { currency: "EUR" },
    currency: "EUR",
    groupBy: "number",
  })
  const dashboard = defineDashboard({ id: "sales", label: "Sales", metrics: [revenue, byNumber] })
  return {
    service,
    orders,
    refund,
    refunds,
    dashboard,
    importer: defineImport(orders, { fields: ["number", "currency", "total"] }),
    audit: defineAudit({ resources: [orders] }),
    rowOf: (id: number) => service.rows().find((row) => row.id === id),
  }
}

const clerk = createSession({ user: { id: "ana", name: "Ana" }, can: () => true })

function AmountLayer({
  children,
  audit,
  path = "/amount-orders",
  router = memoryRouter(path),
}: {
  children: ReactNode
  audit?: ReturnType<typeof defineAudit>
  path?: string
  router?: ReturnType<typeof memoryRouter>
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={router}
      session={clerk}
      locale={english}
      errors={defineErrors({ retry: { attempts: 0 } })}
      {...(audit ? { audit } : {})}
    >
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

export { AmountLayer, amountShop, clerk, english }
export type { Order }
