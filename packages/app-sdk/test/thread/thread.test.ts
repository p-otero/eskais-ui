import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  AppActionRefusedError,
  createSession,
  defineResource,
  defineThread,
  HttpMethod,
  memoryService,
  refuse,
  ResourceAction,
  restThread,
  ThreadAuthorRole,
  ThreadMessageKind,
  threadMessageOf,
  threadPostedOf,
  type ThreadSource,
} from "../../src/index.ts"

const ticket = z.object({ id: z.number(), status: z.string() })

const refusingFetch = () =>
  Promise.resolve(
    new Response(JSON.stringify({ message: "Invalid", errors: [{ field: "body", message: "Too short" }] }), {
      status: 422,
    }),
  )

type Ticket = z.infer<typeof ticket>

const tickets = defineResource<Ticket>()({
  key: "threadTicketsCore",
  schema: ticket,
  service: memoryService(ticket, { rows: [{ id: 1, status: "open" }] }),
})

const source = (): ThreadSource<Ticket, number> & { post: ReturnType<typeof vi.fn> } => ({
  list: () => Promise.resolve({ items: [] }),
  post: vi.fn((_id: number, input: { kind: ThreadMessageKind; body: string }) =>
    Promise.resolve({
      message: { id: "m1", kind: input.kind, body: input.body, at: 0 },
    }),
  ),
})

describe("defineThread", () => {
  test("asks the record's update by default, and a kind's own rule when it has one", () => {
    const thread = defineThread(tickets, {
      id: "messages",
      source: source(),
      can: { note: (_row, session) => (session?.user === null ? refuse("staff only") : true) },
    })
    expect(thread.kinds).toEqual([ThreadMessageKind.reply, ThreadMessageKind.note])
    const reader = createSession({ user: { id: "c" }, can: (use) => use !== ResourceAction.update })
    expect(thread.check(ThreadMessageKind.reply, undefined, { session: reader, notAllowed: "no" })).toEqual(
      refuse("no"),
    )
    expect(thread.checkRead(undefined, { session: reader })).toBe(true)
    const guest = createSession({ user: null, can: () => true })
    expect(thread.check(ThreadMessageKind.note, undefined, { session: guest })).toEqual(refuse("staff only"))
    const replies = defineThread(tickets, { id: "replies", source: source(), kinds: [ThreadMessageKind.reply] })
    expect(replies.check(ThreadMessageKind.note, undefined, { notAllowed: "not here" })).toEqual(refuse("not here"))
  })

  test("a post checks first, trims, and refuses an empty message without sending it", async () => {
    const given = source()
    const thread = defineThread(tickets, { id: "messages", source: given })
    await expect(thread.post(1, { kind: ThreadMessageKind.reply, body: "  hi  " })).resolves.toMatchObject({
      message: { body: "hi" },
    })
    expect(given.post).toHaveBeenCalledWith(1, { kind: "reply", body: "hi" }, expect.anything())
    await expect(thread.post(1, { kind: ThreadMessageKind.reply, body: " " })).rejects.toThrow(
      "reply isn't available: the message is empty. [unavailable:reply]",
    )
    const refused = createSession({ user: null, can: () => refuse("closed") })
    await expect(
      thread.post(1, { kind: ThreadMessageKind.note, body: "x" }, { session: refused }),
    ).rejects.toBeInstanceOf(AppActionRefusedError)
    await expect(thread.read(1, { size: 10, position: { page: 1 } }, { session: refused })).rejects.toThrow(
      "get was refused: closed.",
    )
    expect(given.post).toHaveBeenCalledTimes(1)
  })
})

describe("reading messages", () => {
  test("threadMessageOf reads the common shapes and drops what it can't", () => {
    expect(
      threadMessageOf({
        id: 7,
        text: "Hola",
        createdAt: "2026-12-01T10:00:00Z",
        internal: true,
        author: { id: "a", name: "Ana", type: "agent" },
      }),
    ).toEqual({
      id: "7",
      kind: ThreadMessageKind.note,
      body: "Hola",
      at: "2026-12-01T10:00:00Z",
      author: { id: "a", name: "Ana", role: ThreadAuthorRole.staff },
    })
    expect(threadMessageOf({ id: "m", body: "x", at: 1, authorName: "Luis", authorRole: "customer" })).toMatchObject({
      kind: ThreadMessageKind.reply,
      author: { id: "Luis", name: "Luis", role: ThreadAuthorRole.customer },
    })
    expect(threadMessageOf({ id: "m", body: "x", at: "soon" })).toBeUndefined()
    expect(threadMessageOf({ body: "x", at: 1 })).toBeUndefined()
  })

  test("threadPostedOf reads { message, record }, a record under its own key, or the message alone", () => {
    const message = { id: 1, body: "x", at: 1 }
    expect(threadPostedOf({ message, record: { id: 1 } })).toMatchObject({ message: { id: "1" }, record: { id: 1 } })
    expect(threadPostedOf({ message, ticket: { id: 1 } }, { recordKey: "ticket" })).toMatchObject({
      record: { id: 1 },
    })
    expect(threadPostedOf(message)).toEqual({ message: threadMessageOf(message) })
    expect(threadPostedOf({ message: { id: 1 } })).toBeUndefined()
  })
})

describe("restThread", () => {
  test("reads pages with GET and posts JSON, answering the changed record", async () => {
    const calls: { url: string; method: string; body: unknown }[] = []
    const fetch = vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? HttpMethod.get
      calls.push({
        url: String(input),
        method,
        body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      })
      const answer =
        method === HttpMethod.get
          ? { messages: [{ id: 1, body: "a", at: 1 }], total: 1 }
          : { message: { id: 2, body: "b", at: 2, visibility: "internal" }, ticket: { id: 4, status: "open" } }
      return Promise.resolve(new Response(JSON.stringify(answer), { status: method === HttpMethod.get ? 200 : 201 }))
    })
    const rest = restThread<Ticket, number>({
      url: (id) => `/api/tickets/${String(id)}/messages`,
      fetch,
      recordKey: "ticket",
    })
    const signal = new AbortController().signal
    const page = await rest.list(4, { size: 20, position: { page: 2 } }, { signal })
    expect(page).toEqual({ items: [{ id: "1", kind: "reply", body: "a", at: 1 }], total: 1 })
    const posted = await rest.post(4, { kind: ThreadMessageKind.note, body: "b" }, { signal })
    expect(posted).toEqual({
      message: { id: "2", kind: "note", body: "b", at: 2 },
      record: { id: 4, status: "open" },
    })
    expect(calls).toEqual([
      { url: "/api/tickets/4/messages?size=20&page=2", method: HttpMethod.get, body: undefined },
      { url: "/api/tickets/4/messages", method: HttpMethod.post, body: { kind: "note", body: "b" } },
    ])
  })

  test("a failed post keeps the server's field errors", async () => {
    const rest = restThread({ url: () => "/m", fetch: refusingFetch })
    await expect(
      rest.post(1, { kind: ThreadMessageKind.reply, body: "x" }, { signal: new AbortController().signal }),
    ).rejects.toMatchObject({ fields: [{ path: "body", message: "Too short" }] })
  })
})
