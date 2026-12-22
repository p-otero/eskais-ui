import { defineLocale, defineResource, defineValues, memoryService, MoneyUnits, type FieldsRow } from "@eskais/app-sdk"
import { isPagePosition } from "@eskais/app-sdk/blocks"
import { type HistorySource, type Revision } from "@eskais/app-sdk/history"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"

import { choice, money, number, text } from "@/components/ui/fields"
import { ResourceHistory } from "@/components/ui/resource-history"

const orderStatus = defineValues({ draft: "Draft", review: "In review", approved: "Approved" })

const fields = {
  id: number(),
  number: text({ label: "Number", column: false }),
  status: choice(orderStatus, { label: "Status", required: true }),
  total: money({ label: "Total", required: true, currency: "EUR", units: MoneyUnits.major }),
  carrier: text({ label: "Carrier", column: false }),
}
type Order = FieldsRow<typeof fields>

const current: Order = { id: 1042, number: "SO-1042", status: "approved", total: 1890, carrier: "DHL" }

const ana = { id: "u1", name: "Ana Ruiz" }
const leo = { id: "u2", name: "Leo Gil" }
const marta = { id: "u3", name: "Marta Vidal" }

const log: Revision<Order>[] = [
  { id: 6, at: "2026-12-11T15:20:00Z", actor: ana, action: "approved", step: "finance" },
  { id: 5, at: "2026-12-11T09:05:00Z", actor: leo, action: "submitted", reason: "The quote is attached now." },
  {
    id: 4,
    at: "2026-12-10T16:40:00Z",
    actor: leo,
    changes: [
      { path: "total", before: 2140, after: 1890 },
      { path: "carrier", before: "SEUR", after: "DHL" },
    ],
  },
  {
    id: 3,
    at: "2026-12-10T11:30:00Z",
    actor: marta,
    action: "rejected",
    step: "manager",
    reason: "The carrier's quote is missing, and the total doesn't match the lines.",
    changes: [{ path: "status", before: "review", after: "draft" }],
  },
  { id: 2, at: "2026-12-09T10:00:00Z", actor: leo, action: "submitted" },
  { id: 1, at: "2026-12-09T09:12:00Z", actor: leo, kind: "created" },
]

const history: HistorySource<Order, number> = {
  list(_id, { position, size }) {
    const start = ((isPagePosition(position) ? position.page : 1) - 1) * size
    return Promise.resolve({ items: log.slice(start, start + size), total: log.length })
  },
}

const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService({ rows: [current] }),
  title: (row) => row.number,
  fields,
  audit: { history },
})

const locale = defineLocale("en", {
  base: en,
  messages: {
    resources: {
      orders: {
        did: {
          submitted: "sent it for approval",
          approved: "approved it",
          rejected: "rejected it",
        },
        steps: { manager: "Manager", finance: "Finance" },
      },
    },
  },
})

export default function ResourceHistoryDemo() {
  return (
    <DataLayer locale={locale}>
      <ResourceHistory resource={orders} id={current.id} row={current} size={5} className="w-full max-w-xl" />
    </DataLayer>
  )
}
