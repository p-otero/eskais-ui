import { useState } from "react"

import { setResolved } from "./api"
import type { Ticket } from "./types"

export function TicketRow({ ticket, onError }: { ticket: Ticket; onError: (message: string) => void }) {
  const [resolved, setLocal] = useState(ticket.resolved)
  const [saving, setSaving] = useState(false)

  async function toggle() {
    const next = !resolved
    setLocal(next)
    setSaving(true)
    try {
      const saved = await setResolved(ticket.id, next)
      setLocal(saved.resolved)
    } catch (error) {
      setLocal(!next)
      onError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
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
