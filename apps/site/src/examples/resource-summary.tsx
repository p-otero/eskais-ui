import {
  Align,
  ColumnKind,
  defineResource,
  FilterKind,
  memoryService,
  MobileSlot,
  SortDirection,
} from "@eskais/app-sdk"
import { z } from "zod"

import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice } from "./app-sdk-backoffice"

const InvoiceStatus = { paid: "paid", due: "due", overdue: "overdue" } as const

const invoice = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Number" }),
  client: z.string().meta({ title: "Client" }),
  status: z.enum(InvoiceStatus).meta({ title: "Status" }),
  amount: z.number().meta({ title: "Amount" }),
})
type Invoice = z.infer<typeof invoice>

const clients = ["Atlas Furniture", "Bravo Interiors", "Cielo Design", "Dune Studio"]

const rows: Invoice[] = Array.from({ length: 24 }, (_, index) => ({
  id: index + 1,
  number: `INV-${String(1024 - index)}`,
  client: clients[index % clients.length]!,
  status: index % 5 === 0 ? InvoiceStatus.overdue : index % 3 === 0 ? InvoiceStatus.due : InvoiceStatus.paid,
  amount: 180 + ((index * 137) % 900),
}))

const owed = (matching: readonly Invoice[]) =>
  matching.filter((row) => row.status !== InvoiceStatus.paid).reduce((sum, row) => sum + row.amount, 0)

const invoices = defineResource<Invoice>()({
  key: "docs-invoices",
  label: { one: "Invoice", other: "Invoices" },
  schema: invoice,
  title: (row) => row.number,
  service: memoryService<Invoice, number>(invoice, {
    rows,
    latency: 120,
    summary: (matching) => ({
      count: matching.length,
      overdue: matching.filter((row) => row.status === InvoiceStatus.overdue).length,
      owed: owed(matching),
      amount: matching.reduce((sum, row) => sum + row.amount, 0),
    }),
  }),
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "client", mobile: MobileSlot.description },
    { key: "status", as: ColumnKind.status, tones: { paid: "success", due: "warning", overdue: "destructive" } },
    { key: "amount", as: ColumnKind.currency, currency: "EUR", align: Align.end, sortable: true },
  ],
  filters: [{ key: "status", as: FilterKind.select }],
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
  summary: {
    schema: z.object({ count: z.number(), overdue: z.number(), owed: z.number(), amount: z.number() }),
    line: "{overdue} of {count} invoices are overdue",
    stats: [
      { key: "owed", label: "Still to collect", as: ColumnKind.currency, currency: "EUR" },
      { key: "overdue", label: "Overdue" },
    ],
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
