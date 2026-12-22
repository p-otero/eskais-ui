import { mutationOptionsOf } from "@eskais/app-sdk/query"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"

import { me, resolve } from "./actions"
import type { Ticket } from "./types"

export function TicketRow({ ticket, onError }: { ticket: Ticket; onError: (message: string) => void }) {
  const [resolved, setLocal] = useState(ticket.resolved)
  const save = useMutation(mutationOptionsOf(resolve, { me }))

  function toggle() {
    const next = !resolved
    setLocal(next)
    save.mutate(
      { on: ticket, input: { resolved: next } },
      {
        onSuccess: (saved) => setLocal(saved.resolved),
        onError: (error) => {
          setLocal(!next)
          onError(error.message)
        },
      },
    )
  }

  return (
    <li>
      <label>
        <input type="checkbox" checked={resolved} disabled={save.isPending} onChange={toggle} />
        {ticket.title}
      </label>{" "}
      <span>{ticket.priority === "high" ? "High" : "Low"}</span>
    </li>
  )
}
