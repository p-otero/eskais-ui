import { invalidateResource } from "@eskais/app-sdk/react"
import { useDataLayer, useErrorText, useResourceList } from "@eskais/app-sdk/react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { payInvoices } from "./api"
import { InvoiceRow } from "./invoice-row"
import { invoices, InvoiceStatus } from "./resources"
import { SyncStatus } from "./sync-status"

type Status = (typeof InvoiceStatus)[keyof typeof InvoiceStatus]

const tabs: { label: string; status: Status | undefined }[] = [
  { label: "All", status: undefined },
  { label: "Open", status: InvoiceStatus.open },
  { label: "Paid", status: InvoiceStatus.paid },
]

export function InvoicesPage() {
  const client = useQueryClient()
  const { errors } = useDataLayer()
  const errorText = useErrorText()
  const [status, setStatus] = useState<Status>()
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [message, setMessage] = useState<string>()
  const list = useResourceList(invoices, { filter: status === undefined ? undefined : { status } })
  const pay = useMutation({
    mutationFn: payInvoices,
    onSuccess: async (result) => {
      setSelected(new Set())
      setMessage(`${String(result.paid)} invoice${result.paid === 1 ? "" : "s"} paid.`)
      await invalidateResource(client, invoices)
    },
    onError: (error) => setMessage(error.message),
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
      <button type="button" disabled={selected.size === 0 || pay.isPending} onClick={() => pay.mutate([...selected])}>
        Mark {selected.size} paid
      </button>
      {message === undefined ? null : <p role="alert">{message}</p>}
      {list.isLoading ? (
        <p>Loading…</p>
      ) : list.error !== undefined ? (
        <p role="alert">{errorText(errors.classify(list.error))}</p>
      ) : (
        <table aria-label="Invoices">
          <tbody>
            {list.rows.map((invoice) => (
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
