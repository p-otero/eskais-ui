import { defineAction, defineApp } from "@eskais/app-sdk"

import { createTicket, setResolved } from "./api"
import type { Priority, Ticket } from "./types"

export const create = defineAction({
  id: "tickets.create",
  run: (input: { title: string; priority: Priority }) => createTicket(input),
})

export const resolve = defineAction<Ticket>()({
  id: "tickets.resolve",
  run: (row, input: { resolved: boolean }) => setResolved(row.id, input.resolved),
})

export const app = defineApp({ actions: [create, resolve] })

export const me = app.as(null)
