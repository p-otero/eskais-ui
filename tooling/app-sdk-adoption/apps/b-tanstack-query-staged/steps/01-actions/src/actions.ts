import { defineAction, defineApp, defineBulkAction } from "@eskais/app-sdk"

import { archiveInvoice, payInvoices, type Invoice } from "./api"

export const archive = defineAction<Invoice>()({
  id: "invoices.archive",
  run: (row) => archiveInvoice(row.id),
})

export const pay = defineBulkAction<Invoice>()({
  id: "invoices.pay",
  batch: async (rows) => {
    await payInvoices(rows.map((row) => row.id))
  },
})

export const app = defineApp({ actions: [archive, pay] })

export const me = app.as(null)
