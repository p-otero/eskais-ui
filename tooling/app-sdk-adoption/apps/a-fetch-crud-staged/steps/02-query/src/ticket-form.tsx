import { mutationOptionsOf } from "@eskais/app-sdk/query"
import { useMutation } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"

import { create, me } from "./actions"
import { ApiError, type FieldErrors } from "./api"
import type { Priority, Ticket } from "./types"

export function TicketForm({ onCreated }: { onCreated: (ticket: Ticket) => void }) {
  const [title, setTitle] = useState("")
  const [priority, setPriority] = useState<Priority>("low")
  const [message, setMessage] = useState<string>()
  const [fields, setFields] = useState<FieldErrors>({})
  const save = useMutation({
    ...mutationOptionsOf(create, { me }),
    onSuccess: (ticket) => {
      setTitle("")
      onCreated(ticket)
    },
    onError: (error) => {
      if (error.cause instanceof ApiError) setFields(error.cause.fields)
      setMessage(error.message)
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setMessage(undefined)
    setFields({})
    save.mutate({ input: { title, priority } })
  }

  return (
    <form aria-label="New ticket" onSubmit={submit}>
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
      <button type="submit" disabled={save.isPending}>
        Create ticket
      </button>
      {message === undefined ? null : <p role="alert">{message}</p>}
    </form>
  )
}
