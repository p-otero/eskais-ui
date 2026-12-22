import { defineResource, defineValues, memoryService } from "@eskais/app-sdk"
import {
  defineThread,
  ThreadAuthorRole,
  ThreadMessageKind,
  type ThreadMessage,
  type ThreadSource,
} from "@eskais/app-sdk/features"
import { isPagePosition } from "@eskais/app-sdk/blocks"
import { z } from "zod"

import { choice, number, text } from "@/components/ui/fields"
import { ResourceThread } from "@/components/ui/resource-thread"

import { Backoffice } from "./app-sdk-backoffice"

const statuses = defineValues({ open: "Open", pending: "Pending" })

const ticket = z.object({
  id: z.number(),
  subject: z.string(),
  status: z.enum(statuses.values),
})
type Ticket = z.infer<typeof ticket>

const current: Ticket = { id: 1, subject: "Can't export invoices", status: "pending" }

const tickets = defineResource("docs-thread-tickets", {
  one: "Ticket",
  other: "Tickets",
  service: memoryService(ticket, { rows: [current] }),
  title: (row) => row.subject,
  fields: {
    id: number(),
    subject: text({ label: "Subject", required: true }),
    status: choice(statuses, { label: "Status", required: true }),
  },
})

const messages: ThreadMessage[] = [
  {
    id: "m3",
    kind: ThreadMessageKind.note,
    body: "Same as last week's report: the export times out over 5,000 rows.",
    at: "2026-12-09T10:12:00.000Z",
    author: { id: "u2", name: "Iker", role: ThreadAuthorRole.staff },
  },
  {
    id: "m2",
    kind: ThreadMessageKind.reply,
    body: "Thanks, we're looking into it. Does it fail for a single month too?",
    at: "2026-12-09T09:40:00.000Z",
    author: { id: "u1", name: "Ana", role: ThreadAuthorRole.staff },
  },
  {
    id: "m1",
    kind: ThreadMessageKind.reply,
    body: "Exporting this year's invoices shows an error after a minute.",
    at: "2026-12-09T09:05:00.000Z",
    author: { id: "c1", name: "Marta", role: ThreadAuthorRole.customer },
  },
]

const source: ThreadSource<Ticket, number> = {
  list(_id, query) {
    const page = isPagePosition(query.position) ? query.position.page : 1
    const start = (page - 1) * query.size
    return Promise.resolve({ items: messages.slice(start, start + query.size), total: messages.length })
  },
  post(_id, input) {
    const message: ThreadMessage = {
      id: `m${String(messages.length + 1)}`,
      kind: input.kind,
      body: input.body,
      at: "2026-12-09T11:00:00.000Z",
      author: { id: "u1", name: "Ana", role: ThreadAuthorRole.staff },
    }
    messages.unshift(message)
    return Promise.resolve({ message })
  },
}

const ticketMessages = defineThread(tickets, { id: "messages", source })

export default function ResourceThreadDemo() {
  return (
    <Backoffice>
      {() => <ResourceThread thread={ticketMessages} id={1} row={current} className="w-full max-w-xl" />}
    </Backoffice>
  )
}
