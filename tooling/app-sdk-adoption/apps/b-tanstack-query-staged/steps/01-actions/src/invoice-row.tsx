import { useMutation, useQueryClient } from "@tanstack/react-query"

import { archive as archiveAction, me } from "./actions"
import { invoiceKeys, type Invoice } from "./api"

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
    mutationFn: () => me.run(archiveAction, { on: invoice }),
    onSuccess: (result) =>
      result.ok ? client.invalidateQueries({ queryKey: invoiceKeys.all }) : onError(result.message),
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
