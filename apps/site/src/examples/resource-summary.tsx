import {
  Align,
  defineResource,
  defineValues,
  memoryService,
  MobileSlot,
  SortDirection,
  type FieldsRow,
} from "@eskais/app-sdk"
import { z } from "zod"

import { choice, money, number, text } from "@/components/ui/fields"
import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice } from "./app-sdk-backoffice"

const invoiceStatus = defineValues({
  paid: { label: "Paid", tone: "success" },
  due: { label: "Due", tone: "warning" },
  overdue: { label: "Overdue", tone: "destructive" },
})
const { paid, due, overdue } = invoiceStatus.values

const fields = {
  id: number(),
  number: text({ label: "Number", sortable: true, column: { mobile: MobileSlot.title } }),
  client: text({ label: "Client", column: { mobile: MobileSlot.description } }),
  status: choice(invoiceStatus, { label: "Status", required: true, filter: true }),
  amount: money({ label: "Amount", required: true, sortable: true, column: { align: Align.end } }),
}
type Invoice = FieldsRow<typeof fields>

const clients = ["Atlas Furniture", "Bravo Interiors", "Cielo Design", "Dune Studio"]

const rows: Invoice[] = Array.from({ length: 24 }, (_, index) => ({
  id: index + 1,
  number: `INV-${String(1024 - index)}`,
  client: clients[index % clients.length]!,
  status: index % 5 === 0 ? overdue : index % 3 === 0 ? due : paid,
  amount: 180 + ((index * 137) % 900),
}))

const owed = (matching: readonly Invoice[]) =>
  matching.filter((row) => row.status !== paid).reduce((sum, row) => sum + row.amount, 0)

const invoices = defineResource("docs-invoices", {
  one: "Invoice",
  other: "Invoices",
  service: memoryService({
    rows,
    latency: 120,
    summary: (matching) => ({
      count: matching.length,
      overdue: matching.filter((row) => row.status === overdue).length,
      owed: owed(matching),
      amount: matching.reduce((sum, row) => sum + row.amount, 0),
    }),
  }),
  title: (row) => row.number,
  fields,
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
  summary: {
    schema: z.object({ count: z.number(), overdue: z.number(), owed: z.number(), amount: z.number() }),
    line: "{overdue} of {count} invoices are overdue",
    stats: {
      owed: money({ label: "Still to collect" }),
      overdue: number({ label: "Overdue" }),
    },
    totals: { amount: "amount" },
  },
})

export default function ResourceSummaryDemo() {
  return (
    <Backoffice>
      {() => <ResourceTable resource={invoices} pageSize={5} onRowOpen={false} className="w-full" />}
    </Backoffice>
  )
}
