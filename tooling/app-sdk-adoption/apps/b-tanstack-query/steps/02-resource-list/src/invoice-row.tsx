import { invalidateResource } from "@eskais/app-sdk/react"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { archiveInvoice } from "./api"
import { invoices, type Invoice } from "./resources"

const money = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" })

export function InvoiceRow({
  invoice,
  selected,
  onSelect,
  onError,
}: {
  invoice: Invoice
  selected: boolean
  onSelect: (selected: boolean) => void
  onError: (message: string) => void
}) {
  const client = useQueryClient()
  const archive = useMutation({
    mutationFn: () => archiveInvoice(invoice.id),
    onSuccess: () => invalidateResource(client, invoices),
    onError: (error) => onError(error.message),
  })
  return (
    <tr>
      <td>
        <input
          type="checkbox"
          aria-label={`Select ${invoice.number}`}
          checked={selected}
          onChange={(event) => onSelect(event.target.checked)}
        />
      </td>
      <td>{invoice.number}</td>
      <td>{invoice.customer}</td>
      <td>{money.format(invoice.total)}</td>
      <td>{invoice.status === "paid" ? "Paid" : "Open"}</td>
      <td>
        <button
          type="button"
          aria-label={`Archive ${invoice.number}`}
          disabled={archive.isPending}
          onClick={() => archive.mutate()}
        >
          Archive
        </button>
      </td>
    </tr>
  )
}
