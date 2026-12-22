// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import { createControllerScope } from "../../src/controller/controller.ts"
import { createSession, data, defineBulkAction, defineResource, memoryService, textField } from "../../src/index.ts"
import {
  defineSearch,
  defineThread,
  ThreadMessageKind,
  type ThreadMessage,
  type ThreadSource,
} from "../../src/entry/features.ts"
import { createBulkAction } from "../../src/react/bulk-action-controller.ts"
import { createEditConflict } from "../../src/react/edit-conflict-controller.ts"
import { createResource } from "../../src/react/resource-controller.ts"
import { createResourceFeed } from "../../src/react/feed-controller.ts"
import { createSearch } from "../../src/react/search-controller.ts"
import { createThread } from "../../src/react/thread-controller.ts"
import { backoffice, CustomerStatus, signal, type Customer } from "../fixtures.ts"
import { denied } from "../decisions.ts"

const ticketSchema = z.object({ id: z.number(), status: z.string() })
type Ticket = z.infer<typeof ticketSchema>

describe("createBulkAction in pure Node", () => {
  test("runs bulk target, keeps failed ids in selection, retries failed rows and resets via scope", async () => {
    expect(typeof document).toBe("undefined")
    const { customers, customerService } = backoffice({ count: 3 })
    const rows = customerService.rows().slice(0, 3)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const selectedHistory: (readonly string[])[] = []
    let failSecond = true

    const archive = defineBulkAction(customers, {
      id: "customers.archive-node",
      each: (row) => {
        if (row.id === rows[1]?.id && failSecond) return Promise.reject(new Error("locked"))
        return Promise.resolve()
      },
    })

    const bulk = createBulkAction(archive, {
      client,
      scope,
      selection: { select: (ids) => selectedHistory.push(ids) },
    })

    const first = await bulk.run(rows)
    expect(first.ok && first.value.succeeded).toHaveLength(2)
    expect(first.ok && first.value.failed).toHaveLength(1)
    expect(bulk.getState().failed).toHaveLength(1)
    expect(selectedHistory).toEqual([[String(rows[1]?.id)]])

    failSecond = false
    const retried = await bulk.retryFailed()
    expect(retried.ok && retried.value.succeeded).toHaveLength(1)
    expect(retried.ok && retried.value.failed).toHaveLength(0)
    expect(bulk.getState().failed).toEqual([])
    expect(selectedHistory).toEqual([[String(rows[1]?.id)], []])

    scope.reset()
    expect(bulk.getState().result).toBeUndefined()
    bulk.dispose()
  })
})

describe("createEditConflict in pure Node", () => {
  test("holds concurrent version conflict, reloads cache or saves anyway over newer version", async () => {
    expect(typeof document).toBe("undefined")
    const { customers, customerService } = backoffice({ count: 2, versioned: true })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const session = createSession({ user: { id: 1 } })
    const reloaded: Customer[] = []
    const savedRows: Customer[] = []

    const detail = createResource(customers, 1, { client, session, scope })
    const edit = createEditConflict(customers, 1, {
      client,
      session,
      scope,
      onReload: (row) => reloaded.push(row),
      onSaved: (row) => savedRows.push(row),
    })
    await detail.settled()

    await customerService.update(1, { name: "Server v2" }, { signal: signal() })
    const held = await edit.save({ status: CustomerStatus.blocked })
    expect(held).toBeUndefined()
    expect(edit.getState().conflict?.mine).toEqual({ status: CustomerStatus.blocked })
    expect(edit.getState().conflict?.current.name).toBe("Server v2")

    edit.reload()
    expect(edit.getState().conflict).toBeUndefined()
    expect(reloaded[0]?.name).toBe("Server v2")
    expect(detail.getState().row?.name).toBe("Server v2")

    await customerService.update(1, { name: "Server v3" }, { signal: signal() })
    await edit.save({ status: CustomerStatus.blocked })
    expect(edit.getState().conflict?.current.name).toBe("Server v3")

    const forced = await edit.saveAnyway()
    expect(forced).toMatchObject({ name: "Server v3", status: CustomerStatus.blocked })
    expect(savedRows.at(-1)?.status).toBe(CustomerStatus.blocked)
    expect(edit.getState().conflict).toBeUndefined()
    await expect(edit.saveAnyway()).rejects.toThrow(/saveAnyway/u)

    scope.dispose()
  })
})

describe("createResourceFeed in pure Node", () => {
  test("loads pages, deduplicates rows across loadMore, and cleans up observers on dispose", async () => {
    expect(typeof document).toBe("undefined")
    const { customers } = backoffice({ count: 12 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const session = createSession({ user: { id: 1 } })

    const feed = createResourceFeed(customers, { client, size: 5, session, scope })
    await feed.settled()
    expect(feed.getState().rows).toHaveLength(5)
    expect(feed.getState().hasMore).toBe(true)

    feed.loadMore()
    await feed.settled()
    expect(feed.getState().rows).toHaveLength(10)
    expect(feed.getState().hasMore).toBe(true)

    feed.loadMore()
    await feed.settled()
    expect(feed.getState().rows).toHaveLength(12)
    expect(feed.getState().hasMore).toBe(false)

    feed.dispose()
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})

describe("createSearch in pure Node", () => {
  test("debounces setText, resolves deterministically via settled(), clears short text and resets timer", async () => {
    expect(typeof document).toBe("undefined")
    const { countries } = backoffice()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const search = defineSearch({ resources: [countries], debounce: 15 })

    const ctrl = createSearch(search, { client, scope })
    expect(ctrl.getState().isFetching).toBe(false)
    expect(ctrl.getState().results).toBeUndefined()

    ctrl.setText("Es")
    ctrl.setText("Espa")
    expect(ctrl.getState().isFetching).toBe(true)
    await ctrl.settled()
    expect(ctrl.getState().isFetching).toBe(false)
    expect(ctrl.getState().results?.hits[0]?.title).toBe("España")

    ctrl.setText("F")
    expect(ctrl.getState().results).toBeUndefined()

    ctrl.setText("Francia")
    scope.reset()
    expect(ctrl.getState().isFetching).toBe(false)
    expect(ctrl.getState().results).toBeUndefined()
    ctrl.dispose()
  })
})

describe("createThread in pure Node", () => {
  test("reads paginated messages oldest-first, posts with parent record cache update, and checks read refusal", async () => {
    expect(typeof document).toBe("undefined")
    const service = memoryService<Ticket, number>(ticketSchema, { rows: [{ id: 1, status: "open" }] })
    const tickets = defineResource("nodeTickets", {
      one: "Ticket",
      other: "Tickets",
      service,
      title: (row) => row.status,
      fields: {
        id: data(z.number()),
        status: textField(),
      },
      can: { get: ({ has }) => has("tickets.read") },
    })
    const pages: ThreadMessage[][] = [
      [
        { id: "m3", kind: ThreadMessageKind.reply, body: "Third", at: 300 },
        { id: "m2", kind: ThreadMessageKind.reply, body: "Second", at: 200 },
      ],
      [{ id: "m1", kind: ThreadMessageKind.reply, body: "First", at: 100 }],
    ]
    const threadSource: ThreadSource<Ticket, number> = {
      list: (_id, query) => {
        const index = "page" in query.position ? query.position.page - 1 : 0
        return Promise.resolve({ items: pages[index] ?? [], total: 3 })
      },
      post: (_id, input) =>
        Promise.resolve({
          message: { id: "m4", kind: input.kind, body: input.body, at: 400 },
          record: { id: 1, status: "replied" },
        }),
    }
    const thread = defineThread(tickets, { id: "messages", source: threadSource })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scope = createControllerScope()
    const admin = createSession({ user: { id: 1 }, permissions: ["tickets.read"] })
    const reader = createSession({ user: { id: 2 } })

    const detail = createResource(tickets, 1, { client, session: admin, scope })
    const ctrl = createThread(thread, 1, { client, size: 2, session: admin, scope })
    await scope.settled()

    expect(ctrl.getState().messages.map((m) => m.id)).toEqual(["m2", "m3"])
    expect(ctrl.getState().hasMore).toBe(true)

    ctrl.loadMore()
    await ctrl.settled()
    expect(ctrl.getState().messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"])
    expect(ctrl.getState().hasMore).toBe(false)

    await ctrl.post({ kind: ThreadMessageKind.reply, body: "Fourth" })
    expect(ctrl.getState().messages.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4"])
    expect(detail.getState().row?.status).toBe("replied")

    const blocked = createThread(thread, 1, { client, session: reader })
    expect(blocked.getState().decision).toEqual(denied())
    expect(blocked.getState().isLoading).toBe(false)
    blocked.dispose()
    scope.dispose()
  })
})
