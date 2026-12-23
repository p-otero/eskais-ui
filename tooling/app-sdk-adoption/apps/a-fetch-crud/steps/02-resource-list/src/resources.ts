import {
  choiceField,
  data,
  defineResource,
  defineValues,
  ErrorFormat,
  flagField,
  restService,
  textField,
} from "@eskais/app-sdk"
import { z } from "zod"

export const TicketStatus = { open: "open", resolved: "resolved" } as const

export type TicketFilter = { status?: (typeof TicketStatus)[keyof typeof TicketStatus] }

export const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: restService("/api/tickets", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.title,
  fields: {
    id: data(z.number()),
    title: textField({ label: "Title", required: true }),
    priority: choiceField(defineValues({ low: "Low", high: "High" }), { label: "Priority", required: true }),
    resolved: flagField({ label: "Resolved" }),
  },
  filters: {
    status: choiceField(defineValues({ open: "Open", resolved: "Resolved" }), { label: "Status" }),
  },
})
