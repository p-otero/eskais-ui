import { afterEach, describe, expect, test, vi } from "vitest"

import { createSession, HttpMethod } from "../../src/index.ts"
import { CursorDirection } from "../../src/core/constants.ts"
import { eventSourceLive } from "../../src/live/event-source-live.ts"
import {
  LiveEventType,
  memoryNotifications,
  NotificationAct,
  restNotifications,
  type EventSourceLike,
  type LiveSink,
  type Notification,
} from "../../src/entry/live.ts"
import { isNotification } from "../../src/notifications/rest-notifications.ts"
import { isFunction } from "../../src/core/guards.ts"
import { backendProxy, eventStream, notificationsHandler } from "../../src/next/server/index.ts"

const call = { signal: new AbortController().signal }
const noSession = { signal: call.signal }

class FakeSource implements EventSourceLike {
  readonly listeners = new Map<string, ((event: MessageEvent<unknown>) => void)[]>()
  closed = false
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  close() {
    this.closed = true
  }
  fire(type: string, data?: string) {
    for (const listener of this.listeners.get(type) ?? []) listener(new MessageEvent(type, { data }))
  }
}

function sink() {
  return {
    emit: vi.fn(),
    ready: vi.fn(),
    fail: vi.fn(),
  } satisfies LiveSink<Notification, string>
}

const row = (id: string, minute: number): Notification => ({
  id,
  kind: "mention",
  at: new Date(Date.UTC(2026, 11, 10, 9, minute)).toISOString(),
})

describe("eventSourceLive", () => {
  test("is ready once the stream opens, reads each named event's JSON and fails when the stream drops", () => {
    const sources: FakeSource[] = []
    let token = "a"
    const live = eventSourceLive<Notification, string>({
      url: () => `/stream?t=${token}`,
      events: {
        notification: (data) => (isNotification(data) ? { type: LiveEventType.created, row: data } : undefined),
        read: () => ({ type: LiveEventType.invalidate }),
        broken: () => {
          throw new Error("unreadable")
        },
        ignored: () => undefined,
      },
      open: (url) => {
        const source = new FakeSource(url)
        sources.push(source)
        return source
      },
    })
    const events = sink()
    const stop: unknown = live.subscribe(events, noSession)
    const [source] = sources
    expect(source?.url).toBe("/stream?t=a")
    source?.fire("open")
    expect(events.ready).toHaveBeenCalledTimes(1)
    source?.fire("notification", JSON.stringify(row("n1", 1)))
    expect(events.emit).toHaveBeenLastCalledWith({ type: LiveEventType.created, row: row("n1", 1) })
    source?.fire("broken", "x")
    expect(events.emit).toHaveBeenLastCalledWith({ type: LiveEventType.invalidate })
    source?.fire("ignored", "{}")
    expect(events.ready).toHaveBeenCalledTimes(2)
    source?.fire("error")
    expect(events.fail).toHaveBeenCalledTimes(1)
    if (isFunction(stop)) stop()
    expect(source?.closed).toBe(true)
    token = "b"
    live.subscribe(sink(), noSession)
    expect(sources[1]?.url).toBe("/stream?t=b")
  })
})

describe("memoryNotifications", () => {
  test("pages newest first with a cursor and pushes what arrives to live subscribers and streams", async () => {
    const backend = memoryNotifications({ rows: [row("n1", 1), row("n2", 2), row("n3", 3)] })
    const first = await backend.service.list(
      {
        filter: { archived: false },
        sort: [],
        size: 2,
        position: { cursor: null, direction: CursorDirection.forward },
      },
      call,
    )
    expect(first.items.map((entry) => entry.id)).toEqual(["n3", "n2"])
    const second = await backend.service.list(
      {
        filter: { archived: false },
        sort: [],
        size: 2,
        position: { cursor: first.nextCursor ?? null, direction: CursorDirection.forward },
      },
      call,
    )
    expect(second.items.map((entry) => entry.id)).toEqual(["n1"])
    const events = sink()
    backend.live?.subscribe(events, noSession)
    const sent = vi.fn()
    const stop = backend.stream(sent, call)
    backend.push(row("n4", 4))
    expect(events.emit).toHaveBeenCalledWith([{ type: LiveEventType.created, row: row("n4", 4) }])
    expect(sent).toHaveBeenCalledWith({ event: "notification", data: row("n4", 4) })
    await backend.markRead({ ids: ["n4"] }, call)
    expect(sent).toHaveBeenLastCalledWith({ event: "changed", data: { ids: ["n4"] } })
    stop()
    backend.push(row("n5", 5))
    expect(sent).toHaveBeenCalledTimes(2)
  })
})

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, needle: string) {
  const decoder = new TextDecoder()
  let text = ""
  while (!text.includes(needle)) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read one chunk after the other
    const { value, done } = await reader.read()
    if (done) break
    text += decoder.decode(value)
  }
  return text
}

describe("eventStream", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test("frames each event, beats while idle and stops when the request goes", async () => {
    vi.useFakeTimers()
    const request = new AbortController()
    const stopped = vi.fn()
    let send: ((event: string, data: unknown) => void) | undefined
    const response = eventStream(
      (given) => {
        send = given
        return stopped
      },
      { signal: request.signal, heartbeat: 1000 },
    )
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform")
    expect(response.headers.get("x-accel-buffering")).toBe("no")
    const reader = response.body!.getReader()
    expect(await readUntil(reader, ": open")).toBe(": open\n\n")
    send?.("notification", { id: "n1", text: "two\nlines" })
    expect(await readUntil(reader, "\n\n")).toBe('event: notification\ndata: {"id":"n1","text":"two\\nlines"}\n\n')
    await vi.advanceTimersByTimeAsync(1000)
    expect(await readUntil(reader, "beat")).toBe(": beat\n\n")
    request.abort()
    expect(stopped).toHaveBeenCalledTimes(1)
    expect((await reader.read()).done).toBe(true)
  })

  test("runs the stop once when the browser cancels the stream", async () => {
    const stopped = vi.fn()
    const response = eventStream(() => stopped, { heartbeat: 0 })
    const reader = response.body!.getReader()
    await readUntil(reader, ": open")
    await reader.cancel()
    expect(stopped).toHaveBeenCalledTimes(1)
  })
})

function server(options: { supports?: readonly NotificationAct[]; storeSupports?: readonly NotificationAct[] } = {}) {
  const store = memoryNotifications({
    rows: [row("n1", 1), row("n2", 2), row("n3", 3)],
    ...(options.storeSupports ? { supports: options.storeSupports } : {}),
  })
  const session = { ...createSession({ user: { name: "Ana" } }), token: () => Promise.resolve("t-1") }
  let signedIn = true
  const handler = notificationsHandler({ store, session: () => (signedIn ? session : undefined), heartbeat: 0 })
  const seen: Request[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://app.test"), init)
    seen.push(request)
    const rest = new URL(request.url).pathname.replace(/^\/api\/notifications\/?/u, "")
    const route = { params: Promise.resolve({ path: rest === "" ? undefined : rest.split("/") }) }
    if (request.method === HttpMethod.post) return handler.POST(request, route)
    return request.method === HttpMethod.delete ? handler.DELETE(request, route) : handler.GET(request, route)
  }
  const backend = restNotifications("/api/notifications", {
    fetch,
    stream: false,
    ...(options.supports ? { supports: options.supports } : {}),
  })
  return {
    store,
    backend,
    seen,
    signOut: () => {
      signedIn = false
    },
    context: { ...call, session },
  }
}

describe("notificationsHandler with restNotifications", () => {
  test("lists in cursor pages, counts, and every act reaches the store", async () => {
    const { store, backend, seen, context } = server()
    const page = await backend.service.list(
      {
        filter: { archived: false },
        sort: [],
        size: 2,
        position: { cursor: null, direction: CursorDirection.forward },
      },
      context,
    )
    expect(page.items.map((entry) => entry.id)).toEqual(["n3", "n2"])
    expect(seen.at(-1)?.headers.get("authorization")).toBe("Bearer t-1")
    const next = await backend.service.list(
      {
        filter: { archived: false },
        sort: [],
        size: 2,
        position: { cursor: page.nextCursor ?? null, direction: CursorDirection.forward },
      },
      context,
    )
    expect(next.items.map((entry) => entry.id)).toEqual(["n1"])
    expect(await backend.counts?.(context)).toEqual({ unseen: 3, unread: 3 })
    await backend.markSeen!({ until: row("n2", 2).at }, context)
    await backend.markRead({ ids: ["n3"] }, context)
    await backend.archive!({ ids: ["n1"] }, context)
    expect(await backend.counts?.(context)).toEqual({ unseen: 0, unread: 1 })
    await backend.unarchive!({ ids: ["n1"] }, context)
    await backend.markUnread!({ ids: ["n3"] }, context)
    await backend.snooze!({ ids: ["n3"], until: "2999-01-01T00:00:00.000Z" }, context)
    expect(store.rows().find((entry) => entry.id === "n3")?.snoozedUntil).toBe("2999-01-01T00:00:00.000Z")
    expect(await backend.service.count?.({ archived: false, read: false }, context)).toBe(2)
  })

  test("deletes by ids and everything in a box up to a time, only when the API lists them", async () => {
    const plain = server()
    expect(plain.backend.remove).toBeUndefined()
    expect(plain.backend.markSeen).toBeTypeOf("function")
    const { store, backend, seen, context } = server({
      supports: [NotificationAct.remove, NotificationAct.removeAll, NotificationAct.archive],
    })
    expect(backend.markSeen).toBeUndefined()
    expect(backend.snooze).toBeUndefined()
    await backend.remove!({ ids: ["n1"] }, context)
    expect(seen.at(-1)?.method).toBe(HttpMethod.delete)
    expect(new URL(seen.at(-1)!.url).pathname).toBe("/api/notifications")
    expect(store.rows().map((entry) => entry.id)).toEqual(["n3", "n2"])
    await backend.archive!({ ids: ["n3"] }, context)
    await backend.removeAll!({ until: row("n9", 9).at }, context)
    expect(store.rows().map((entry) => entry.id)).toEqual(["n3"])
    await backend.removeAll!({ until: row("n9", 9).at, archived: true }, context)
    expect(store.rows()).toEqual([])
  })

  test("answers 404 for an act the store lacks", async () => {
    const { backend, context } = server({
      supports: [NotificationAct.remove, NotificationAct.archive],
      storeSupports: [NotificationAct.markSeen],
    })
    await expect(backend.remove!({ ids: ["n1"] }, context)).rejects.toMatchObject({ error: { kind: "not-found" } })
    await expect(backend.archive!({ ids: ["n1"] }, context)).rejects.toMatchObject({ error: { kind: "not-found" } })
  })

  test("refuses a request with no session and a body that isn't one, as problems", async () => {
    const { backend, signOut, context } = server()
    await expect(backend.markRead({ until: "not a date" }, context)).rejects.toMatchObject({
      error: { kind: "validation" },
    })
    signOut()
    await expect(backend.counts?.(context)).rejects.toMatchObject({ error: { status: 401 } })
  })

  test("streams the store's changes as server-sent events", async () => {
    const { store } = server()
    const handler = notificationsHandler({ store, requireSignIn: false, heartbeat: 0 })
    const request = new AbortController()
    const response = await handler.GET(
      new Request("http://app.test/api/notifications/stream", { signal: request.signal }),
      {
        params: Promise.resolve({ path: ["stream"] }),
      },
    )
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
    const reader = response.body!.getReader()
    await readUntil(reader, ": open")
    store.push(row("n9", 9))
    expect(await readUntil(reader, "\n\n")).toBe(`event: notification\ndata: ${JSON.stringify(row("n9", 9))}\n\n`)
    request.abort()
    expect((await reader.read()).done).toBe(true)
  })
})

describe("backendProxy", () => {
  test("passes an event stream through unbuffered, with headers that keep proxies from holding it", async () => {
    const upstream = eventStream(() => undefined, { heartbeat: 0 })
    const proxy = backendProxy({
      baseUrl: "http://backend.test",
      fetch: () => Promise.resolve(new Response(upstream.body, { headers: { "content-type": "text/event-stream" } })),
    })
    const response = await proxy.GET(new Request("http://app.test/api/notifications/stream"))
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform")
    expect(response.headers.get("x-accel-buffering")).toBe("no")
    const reader = response.body!.getReader()
    expect(await readUntil(reader, ": open")).toBe(": open\n\n")
    await reader.cancel()
  })
})
