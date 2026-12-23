import { useDataLayer, useErrorText, useResourceMutations } from "@eskais/app-sdk/react"
import { useState, type FormEvent } from "react"

import { tickets } from "./resources"
import type { Priority } from "./types"

export function TicketForm() {
  const { create } = useResourceMutations(tickets)
  const { errors } = useDataLayer()
  const errorText = useErrorText()
  const [title, setTitle] = useState("")
  const [priority, setPriority] = useState<Priority>("low")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string>()
  const [fields, setFields] = useState<Record<string, string>>({})

  async function submit(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    setMessage(undefined)
    setFields({})
    try {
      await create({ title, priority })
      setTitle("")
    } catch (error) {
      const failure = errors.classify(error)
      setFields(errors.fieldTexts(failure))
      setMessage(errorText(failure))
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
