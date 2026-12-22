import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { me, pay as payAction } from "./actions"
import { invoiceKeys, listInvoices, type Invoice, type InvoiceStatus } from "./api"
import { InvoiceRow } from "./invoice-row"
import { SyncStatus } from "./sync-status"

const tabs: { label: string; status: InvoiceStatus | undefined }[] = [
  { label: "All", status: undefined },
  { label: "Open", status: "open" },
  { label: "Paid", status: "paid" },
]

export function InvoicesPage() {
  const client = useQueryClient()
  const [status, setStatus] = useState<InvoiceStatus>()
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [message, setMessage] = useState<string>()
  const invoices = useQuery({ queryKey: invoiceKeys.list(status), queryFn: () => listInvoices(status) })
  const pay = useMutation({
    mutationFn: (rows: readonly Invoice[]) => me.run(payAction, { on: rows }),
    onSuccess: async (result) => {
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      setSelected(new Set())
      const paid = result.value.succeeded.length
      setMessage(`${String(paid)} invoice${paid === 1 ? "" : "s"} paid.`)
      await client.invalidateQueries({ queryKey: invoiceKeys.all })
    },
  })

  const select = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <main>
      <h1>Invoices</h1>
      <SyncStatus />
      <div role="group" aria-label="Status">
        {tabs.map((tab) => (
          <button
            key={tab.label}
            type="button"
            aria-pressed={status === tab.status}
            onClick={() => setStatus(tab.status)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={selected.size === 0 || pay.isPending}
        onClick={() => pay.mutate((invoices.data ?? []).filter((invoice) => selected.has(invoice.id)))}
      >
        Mark {selected.size} paid
      </button>
      {message === undefined ? null : <p role="alert">{message}</p>}
      {invoices.isPending ? (
        <p>Loading…</p>
      ) : invoices.isError ? (
        <p role="alert">{invoices.error.message}</p>
      ) : (
        <table aria-label="Invoices">
          <tbody>
            {invoices.data.map((invoice) => (
              <InvoiceRow
                key={invoice.id}
                invoice={invoice}
                selected={selected.has(invoice.id)}
                onSelect={(on) => select(invoice.id, on)}
                onError={setMessage}
              />
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
