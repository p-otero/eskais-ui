import { defineAction, defineBulkAction } from "@eskais/app-sdk"

import { invoices } from "./resources"

export const archiveInvoice = defineAction(invoices, {
  id: "invoices.archive",
  request: { path: "{id}/archive" },
})

export const payInvoices = defineBulkAction(invoices, {
  id: "invoices.pay",
  request: { path: "batch-pay" },
})
