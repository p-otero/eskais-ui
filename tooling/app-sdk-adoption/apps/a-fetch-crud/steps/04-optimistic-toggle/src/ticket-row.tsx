import { useDataLayer, useErrorText, useResourceMutations } from "@eskais/app-sdk/react"

import { tickets } from "./resources"
import type { Ticket } from "./types"

export function TicketRow({ ticket, onError }: { ticket: Ticket; onError: (message: string) => void }) {
  const { update } = useResourceMutations(tickets)
  const { errors } = useDataLayer()
  const errorText = useErrorText()

  function toggle() {
    update(ticket.id, { resolved: !ticket.resolved }, { optimistic: true }).catch((error: unknown) =>
      onError(errorText(errors.classify(error))),
    )
  }

  return (
    <li>
      <label>
        <input type="checkbox" checked={ticket.resolved} onChange={toggle} />
        {ticket.title}
      </label>{" "}
      <span>{ticket.priority === "high" ? "High" : "Low"}</span>
    </li>
  )
}
