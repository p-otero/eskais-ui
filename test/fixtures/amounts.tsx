import en from "@eskais/app-sdk/locales/en.json"
import { Aggregate, defineDashboard, defineMetric } from "@eskais/app-sdk/features"
import {
  createSession,
  defineAction,
  defineApp,
  defineErrors,
  defineLocale,
  defineResource,
  defineValues,
  Loaded,
  memoryRouter,
  memoryService,
  MoneyUnits,
  quantityTimes,
} from "@eskais/app-sdk"
import { defineAudit, RevisionKind, type HistorySource, type Revision } from "@eskais/app-sdk/history"
import { defineImport } from "@eskais/app-sdk/files"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { z } from "zod"

import { choice, data, lines, money, number, text } from "@/components/ui/fields"
import { ToastStack } from "@/components/ui/toast"

const english = defineLocale("en", { base: en })

const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })

const line = z.object({
  id: z.number().optional(),
  product: z.string(),
  price: z.int().min(0),
  quantity: z.int().min(1),
})

const order = z.object({
  id: z.number(),
  number: z.string().min(1),
  currency: z.enum(["EUR", "JPY", "BHD"]),
  total: z.int(),
  lines: z.array(line).optional(),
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
  const orders = defineResource("amount-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number", required: true }),
      currency: choice(defineValues({ EUR: "EUR", JPY: "JPY", BHD: "BHD" }), {
        label: "Currency",
        required: true,
        column: false,
      }),
      total: money({
        label: "Total",
        required: true,
        currencyField: "currency",
        sortable: true,
        filter: true,
        column: { editable: true },
      }),
      lines: lines(
        {
          id: data(z.number().optional()),
          product: text({ label: "Product" }),
          price: money({ label: "Price", required: true, currencyField: "currency", min: 0 }),
          quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        },
        { label: "Lines", column: false, loaded: Loaded.detail, total: { amount: quantityTimes("price") } },
      ),
    },
    filters: { currency: data(z.string()) },
    audit: { history },
  })
  const refunds: unknown[] = []
  const refund = defineAction(orders, {
    id: "orders.refund",
    label: "Refund",
    input: {
      total: money({ currencyField: "currency", required: true, min: 100 }),
    },
    run: (row, input, context) => {
      refunds.push(input)
      return service.update(row.id, { total: row.total - input.total }, context)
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

const clerk = createSession({ user: { id: "ana", name: "Ana" } })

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
      app={app}
      user={clerk.user}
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
