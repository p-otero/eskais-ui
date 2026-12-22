import {
  createSession,
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  memoryRouter,
  memoryService,
  MoneyUnits,
} from "@eskais/app-sdk"
import { defineAudit, RevisionKind, type HistorySource } from "@eskais/app-sdk/history"
import { defineImport } from "@eskais/app-sdk/files"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { z } from "zod"

import { data, money, relation, text } from "@/components/ui/fields"
import { ToastStack } from "@/components/ui/toast"

import { english } from "./amounts"

const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })

const invoice = z.object({ id: z.number(), number: z.string(), currency: z.string() })
const payment = z.object({ id: z.number(), number: z.string(), invoice_id: z.number(), amount: z.int() })
type Payment = z.infer<typeof payment>

/** Both of 1234: the first of an invoice in yen, the second of one that can't be read. */
const paymentRows: Payment[] = [
  { id: 1, number: "P-1", invoice_id: 1, amount: 1234 },
  { id: 2, number: "P-2", invoice_id: 9, amount: 1234 },
]

/** Payments whose currency is their invoice's, which nothing carries with them. */
function paymentShop() {
  const invoices = defineResource("payment-invoices", {
    one: "Invoice",
    other: "Invoices",
    service: memoryService(invoice, { rows: [{ id: 1, number: "F-1", currency: "JPY" }] }),
    title: (row) => row.number,
    fields: { id: data(z.number()), number: text({ label: "Number" }), currency: text({ label: "Currency" }) },
  })
  const service = memoryService(payment, { rows: paymentRows, versioned: true })
  const actor = { id: "ana", name: "Ana" }
  const history: HistorySource<Payment, number> = {
    list: (id) => {
      const row = paymentRows.find((each) => each.id === id)!
      const items = [
        { id: "r2", at: Date.UTC(2026, 11, 2), actor, snapshot: row },
        { id: "r1", at: Date.UTC(2026, 11, 1), kind: RevisionKind.created, snapshot: { ...row, amount: 900 } },
      ]
      return Promise.resolve({ items, total: items.length })
    },
  }
  const payments = defineResource("payments", {
    one: "Payment",
    other: "Payments",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number" }),
      invoice_id: relation(() => invoices, { label: "Invoice", show: "number", load: true, required: true }),
      amount: money({
        label: "Amount",
        currencyField: "invoice.currency",
        required: true,
        column: { editable: true },
      }),
    },
    audit: { history },
  })
  const refunds: unknown[] = []
  const refund = defineAction(payments, {
    id: "payments.refund",
    label: "Refund",
    input: { amount: money({ label: "Amount", currencyField: "invoice.currency", required: true }) },
    run: (_row, input) => {
      refunds.push(input)
      return Promise.resolve()
    },
  })
  return {
    payments,
    service,
    refund,
    refunds,
    importer: defineImport(payments, { fields: ["number", "invoice_id", "amount"] }),
    audit: defineAudit({ resources: [payments] }),
    rowOf: (id: number) => service.rows().find((row) => row.id === id)!,
  }
}

const clerk = createSession({ user: { id: "ana", name: "Ana" } })

function PaymentLayer({ children, audit }: { children: ReactNode; audit?: ReturnType<typeof defineAudit> }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/payments")}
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

export { clerk, PaymentLayer, paymentShop }
