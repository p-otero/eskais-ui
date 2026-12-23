import { useState } from "react"

import { me, resolve } from "./actions"
import type { Ticket } from "./types"

export function TicketRow({ ticket, onError }: { ticket: Ticket; onError: (message: string) => void }) {
  const [resolved, setLocal] = useState(ticket.resolved)
  const [saving, setSaving] = useState(false)

  async function toggle() {
    const next = !resolved
    setLocal(next)
    setSaving(true)
    const result = await me.run(resolve, { on: ticket, input: { resolved: next } })
    setSaving(false)
    setLocal(result.ok ? result.value.resolved : !next)
    if (!result.ok) onError(result.message)
  }

  return (
    <li>
      <label>
        <input type="checkbox" checked={resolved} disabled={saving} onChange={() => void toggle()} />
        {ticket.title}
      </label>{" "}
      <span>{ticket.priority === "high" ? "High" : "Low"}</span>
    </li>
  )
}
