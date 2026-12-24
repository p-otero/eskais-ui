import { defineBulkAction, defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import { z } from "zod"

import { choice, money, number, relation, text } from "@/components/ui/fields"
import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice, customers } from "../examples/app-sdk-backoffice"

const orderStatus = defineValues({
  open: { label: "Open", tone: "info" },
  paid: { label: "Paid", tone: "success" },
})

const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  status: z.enum(orderStatus.values),
  total: z.number(),
})

const firstNumber = 2041

const orderService = memoryService(order, {
  seed: 11,
  count: 48,
  latency: [80, 300],
  generate: {
    number: (_, index) => `SO-${String(firstNumber + index)}`,
    customerId: (rng) => rng.int(1, 40),
    total: (rng) => rng.int(40, 2400),
  },
})

const orders = defineResource("landing-orders", {
  one: "Order",
  other: "Orders",
  service: orderService,
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", required: true }),
    customerId: relation(() => customers, { label: "Customer", show: "name", load: true, filter: true }),
    status: choice(orderStatus, { label: "Status", filter: true }),
    total: money({ label: "Total", sortable: true }),
  },
})

const markPaid = defineBulkAction(orders, {
  id: "landing-orders.markPaid",
  label: "Mark as paid",
  can: ({ row }) => row?.status !== orderStatus.values.paid || { allowed: false, reason: "It's paid already." },
  batch: async (rows, _input, { signal }) => {
    await Promise.all(rows.map((row) => orderService.update(row.id, { status: orderStatus.values.paid }, { signal })))
  },
  optimistic: (row) => ({ ...row, status: orderStatus.values.paid }),
  success: "Marked as paid",
})

const actions = [markPaid]

export default function OrdersTable() {
  return (
    <Backoffice>
      {() => <ResourceTable resource={orders} rowActions={actions} bulkActions={actions} className="w-full" />}
    </Backoffice>
  )
}
