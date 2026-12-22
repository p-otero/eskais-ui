import { defineAction } from "@eskais/app-sdk"

import { invoices } from "./resources"

export const archiveInvoice = defineAction(invoices, {
  id: "invoices.archive",
  request: { path: "{id}/archive" },
})
