import { useAction } from "@eskais/app-sdk/react"

import { archiveInvoice } from "./actions"
import type { Invoice } from "./resources"

const money = new Intl.NumberFormat("en", { style: "currency", currency: "EUR" })

export function InvoiceRow({
  invoice,
  selected,
  onSelect,
}: {
  invoice: Invoice
  selected: boolean
  onSelect: (selected: boolean) => void
}) {
  const archive = useAction(archiveInvoice, { on: invoice })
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
          onClick={() => void archive.run()}
        >
          Archive
        </button>
        {archive.errorText === undefined ? null : <p role="alert">{archive.errorText}</p>}
      </td>
    </tr>
  )
}
