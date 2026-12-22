import {
  choiceField,
  data,
  defineResource,
  defineValues,
  ErrorFormat,
  moneyField,
  MoneyUnits,
  restService,
  textField,
  type Row,
} from "@eskais/app-sdk"
import { z } from "zod"

const invoiceStatus = defineValues({ open: "Open", paid: "Paid" })
export const InvoiceStatus = invoiceStatus.values

export const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: restService("/api/invoices", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: textField({ label: "Number" }),
    customer: textField({ label: "Customer" }),
    total: moneyField({ label: "Total", currency: "EUR", units: MoneyUnits.major }),
    status: choiceField(invoiceStatus, { label: "Status", filter: true }),
  },
})
export type Invoice = Row<typeof invoices>
