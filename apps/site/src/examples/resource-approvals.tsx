import {
  ActionTargetKind,
  createSession,
  defineAction,
  defineApprovals,
  defineLocale,
  defineResource,
  memoryService,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { z } from "zod"

import { ResourceApprovals } from "@/components/ui/resource-approvals"

const order = z.object({
  id: z.number(),
  number: z.string(),
  total: z.number().meta({ title: "Total" }),
})
type Order = z.infer<typeof order>

const rows: Order[] = [
  { id: 1, number: "SO-1042", total: 1890 },
  { id: 2, number: "SO-1057", total: 240 },
]

const service = memoryService(order, { rows })

const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Order", other: "Orders" },
  schema: order,
  service,
  title: (row) => row.number,
})

const refund = defineAction<Order>({
  id: "orders.refund",
  label: "Refund",
  resource: orders,
  confirm: { title: "Refund the order?", confirmLabel: "Refund" },
  preview: (target) => {
    if (target.kind !== ActionTargetKind.row) return Promise.resolve({})
    const { id, number, total } = target.row
    return Promise.resolve({
      summary: `Refunds ${number} in full`,
      records: [{ id: String(id), title: number, changes: [{ path: "total", before: total, after: 0 }] }],
    })
  },
  run: async (target, _input, context) => {
    if (target.kind === ActionTargetKind.row) await service.update(target.row.id, { total: 0 }, context)
  },
})

const session = createSession({ user: { id: "u1", name: "Ana Ruiz" }, can: () => true })

const approvals = defineApprovals({
  rules: [{ actions: [refund], when: ({ agent }) => agent, reason: "A refund an agent asks for needs a person" }],
})

const assistant = session.actAs?.({ id: "assistant", name: "Assistant" })

function askForRefunds() {
  for (const row of rows) {
    approvals
      .execute(refund, { kind: ActionTargetKind.row, row }, undefined, { session: assistant })
      .catch(() => undefined)
  }
}

askForRefunds()

const locale = defineLocale("en", { base: en })

export default function ResourceApprovalsDemo() {
  const [client] = useState(() => new QueryClient())
  return (
    <DataLayer client={client} session={session} locale={locale} approvals={approvals}>
      <ResourceApprovals className="w-full max-w-xl" />
    </DataLayer>
  )
}
