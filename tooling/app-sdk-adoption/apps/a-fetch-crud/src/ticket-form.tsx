import { useState, type FormEvent } from "react"

import { ApiError, createTicket, type FieldErrors } from "./api"
import type { Priority, Ticket } from "./types"

export function TicketForm({ onCreated }: { onCreated: (ticket: Ticket) => void }) {
  const [title, setTitle] = useState("")
  const [priority, setPriority] = useState<Priority>("low")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string>()
  const [fields, setFields] = useState<FieldErrors>({})

  async function submit(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    setMessage(undefined)
    setFields({})
    try {
      const ticket = await createTicket({ title, priority })
      setTitle("")
      onCreated(ticket)
    } catch (error) {
      if (error instanceof ApiError) {
        setFields(error.fields)
        setMessage(error.message)
      } else setMessage(String(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <form aria-label="New ticket" onSubmit={(event) => void submit(event)}>
      <label>
        Title
        <input
          value={title}
          aria-invalid={fields.title !== undefined}
          aria-describedby={fields.title === undefined ? undefined : "title-error"}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {fields.title === undefined ? null : <p id="title-error">{fields.title}</p>}
      <label>
        Priority
        <select value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
          <option value="low">Low</option>
          <option value="high">High</option>
        </select>
      </label>
      <button type="submit" disabled={pending}>
        Create ticket
      </button>
      {message === undefined ? null : <p role="alert">{message}</p>}
    </form>
  )
}
