import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  defineLive,
  eventSourceHub,
  JobState,
  LiveEventType,
  LiveStatus,
  type LiveEvent,
  type LiveSink,
} from "../../src/entry/live.ts"
import { data as dataField, defineResource, memoryService, textField } from "../../src/index.ts"
import { isRecord } from "../../src/entry/blocks.ts"
import { fakeSources } from "./fake-event-source.ts"

const row = z.object({ id: z.number(), name: z.string() })
type Row = z.infer<typeof row>

function sink() {
  return { emit: vi.fn(), ready: vi.fn(), fail: vi.fn() } satisfies LiveSink<Row, number>
}

const created = (data: unknown): LiveEvent<Row, number> | undefined => {
  const parsed = row.safeParse(data)
  return parsed.success ? { type: LiveEventType.created, row: parsed.data } : undefined
}

const call = { signal: new AbortController().signal }

const retry = (ms: number) => ({ delay: () => ms })

afterEach(() => {
  vi.useRealTimers()
})

describe("eventSourceHub", () => {
  test("one connection serves several resources, each with its own events", () => {
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: "/events", open })
    const queues = sink()
    const agents = sink()
    hub.live<Row, number>({ events: { "queue.updated": created } }).subscribe(queues, call)
    hub.live<Row, number>({ events: { "agent.updated": created, shared: created } }).subscribe(agents, call)
    expect(open).toHaveBeenCalledTimes(1)
    const [source] = sources
    source!.fire("open")
    expect(queues.ready).toHaveBeenCalledTimes(1)
    expect(agents.ready).toHaveBeenCalledTimes(1)
    source!.fire("queue.updated", { id: 1, name: "Inbound" })
    expect(queues.emit).toHaveBeenCalledWith({ type: LiveEventType.created, row: { id: 1, name: "Inbound" } })
    expect(agents.emit).not.toHaveBeenCalled()
    source!.fire("agent.updated", { id: 7, name: "Ana" })
    expect(agents.emit).toHaveBeenCalledWith({ type: LiveEventType.created, row: { id: 7, name: "Ana" } })
    expect(queues.emit).toHaveBeenCalledTimes(1)
    const late = sink()
    hub.live<Row, number>({ events: { "queue.updated": created } }).subscribe(late, call)
    expect(open).toHaveBeenCalledTimes(1)
    expect(late.ready).toHaveBeenCalledTimes(1)
  })

  test("opens on the first subscriber and closes with the last", () => {
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: () => "/events?t=1", open, withCredentials: true })
    const live = hub.live<Row, number>({ events: { message: created } })
    const first = live.subscribe(sink(), call)
    const second = live.subscribe(sink(), call)
    expect(open).toHaveBeenCalledWith("/events?t=1", { withCredentials: true })
    first?.()
    expect(sources[0]!.closed).toBe(false)
    first?.()
    second?.()
    expect(sources[0]!.closed).toBe(true)
    live.subscribe(sink(), call)
    expect(open).toHaveBeenCalledTimes(2)
    expect(sources[1]!.closed).toBe(false)
  })

  test("a reader that throws invalidates only its resource", () => {
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: "/events", open })
    const broken = sink()
    const fine = sink()
    hub
      .live<Row, number>({
        events: {
          changed: () => {
            throw new Error("unreadable")
          },
        },
      })
      .subscribe(broken, call)
    hub.live<Row, number>({ events: { changed: created } }).subscribe(fine, call)
    sources[0]!.fire("changed", { id: 2, name: "Billing" })
    expect(broken.emit).toHaveBeenCalledWith({ type: LiveEventType.invalidate })
    expect(fine.emit).toHaveBeenCalledWith({ type: LiveEventType.created, row: { id: 2, name: "Billing" } })
    expect(broken.fail).not.toHaveBeenCalled()
    expect(sources[0]!.closed).toBe(false)
  })

  test("a dropped stream fails every resource, and one reconnect serves them all", async () => {
    vi.useFakeTimers()
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: "/events", open })
    const service = memoryService(row, { rows: [] })
    const resource = (key: string) =>
      defineResource(key, {
        one: "Record",
        other: "Records",
        service,
        title: (record) => record.name,
        fields: {
          id: dataField(z.number()),
          name: textField(),
        },
      })
    const queues = defineLive(resource("queues"), hub.live({ events: { queue: created }, retry: retry(1000) }))
    const agents = defineLive(resource("agents"), hub.live({ events: { agent: created }, retry: retry(1500) }))
    const applied = { queues: vi.fn(), agents: vi.fn() }
    const queueRun = queues.open({ apply: applied.queues })
    const agentRun = agents.open({ apply: applied.agents })
    expect(open).toHaveBeenCalledTimes(1)
    sources[0]!.fire("open")
    expect(queueRun.getSnapshot().status).toBe(LiveStatus.live)
    expect(agentRun.getSnapshot().status).toBe(LiveStatus.live)

    sources[0]!.fire("error")
    expect(sources[0]!.closed).toBe(true)
    expect(queueRun.getSnapshot().status).toBe(LiveStatus.error)
    expect(agentRun.getSnapshot().status).toBe(LiveStatus.error)
    expect(open).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1000)
    expect(open).toHaveBeenCalledTimes(2)
    sources[1]!.fire("open")
    expect(queueRun.getSnapshot().status).toBe(LiveStatus.live)
    await vi.advanceTimersByTimeAsync(500)
    expect(open).toHaveBeenCalledTimes(2)
    expect(agentRun.getSnapshot().status).toBe(LiveStatus.live)

    sources[1]!.fire("agent", { id: 3, name: "Luis" })
    await vi.advanceTimersByTimeAsync(0)
    expect(applied.agents).toHaveBeenCalledWith([{ type: LiveEventType.created, row: { id: 3, name: "Luis" } }])
    expect(applied.queues).not.toHaveBeenCalled()

    queueRun.close()
    expect(sources[1]!.closed).toBe(false)
    agentRun.close()
    expect(sources[1]!.closed).toBe(true)
  })

  test("a job stream reads only its own run", () => {
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: "/events", open })
    const stream = hub.job<{ rows: number }>({
      events: {
        "job.progress": (data, _event, id) =>
          isRecord(data) && data.id === id
            ? { state: JobState.running, progress: { done: Number(data.done) } }
            : undefined,
      },
    })
    const status = vi.fn()
    const ready = vi.fn()
    const fail = vi.fn()
    const stop = stream.subscribe("j-1", { status, ready, fail }, call)
    sources[0]!.fire("open")
    expect(ready).toHaveBeenCalledTimes(1)
    sources[0]!.fire("job.progress", { id: "j-2", done: 5 })
    expect(status).not.toHaveBeenCalled()
    sources[0]!.fire("job.progress", { id: "j-1", done: 5 })
    expect(status).toHaveBeenCalledWith({ state: JobState.running, progress: { done: 5 } })
    if (stop) stop()
    expect(sources[0]!.closed).toBe(true)
  })
})
