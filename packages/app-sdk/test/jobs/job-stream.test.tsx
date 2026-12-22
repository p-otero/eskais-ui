import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  defineJob,
  eventSourceHub,
  eventSourceJob,
  JobState,
  type EventSourceHub,
  type EventSourceJobReader,
  type JobStatus,
} from "../../src/entry/live.ts"
import { data as dataField, defineResource, memoryService } from "../../src/index.ts"
import { isRecord } from "../../src/entry/blocks.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useJob } from "../../src/react/entry/live.ts"
import { fakeSources } from "../live/fake-event-source.ts"

type Export = { rows: number }

const read: EventSourceJobReader<Export> = (data, _event, id) => {
  if (!isRecord(data) || data.id !== id) return undefined
  if (data.state === JobState.done) return { state: JobState.done, result: { rows: Number(data.rows) } }
  return { state: JobState.running, progress: { done: Number(data.done), total: 100 } }
}

function server(answers: JobStatus<Export>[]) {
  return {
    start: vi.fn(() => Promise.resolve("j-1")),
    status: vi.fn(() => Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0]!)),
    cancel: vi.fn(() => Promise.resolve()),
  }
}

function exportJob(backend: ReturnType<typeof server>, hub: EventSourceHub) {
  return defineJob<void, Export>({
    id: "orders.export",
    start: () => backend.start(),
    status: () => backend.status(),
    cancel: () => backend.cancel(),
    stream: hub.job<Export>({ events: { "job.changed": read }, timeout: 5000 }),
    poll: { interval: 100, backoff: 1 },
    store: memoryPreferences(),
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("defineJob with a stream", () => {
  test("follows progress and the end from the stream, reading status once and closing the stream", async () => {
    const { sources, open } = fakeSources()
    const hub = eventSourceHub({ url: "/events", open })
    const backend = server([{ state: JobState.queued }])
    const job = exportJob(backend, hub)
    const run = await job.start()
    expect(open).toHaveBeenCalledTimes(1)
    sources[0]!.fire("open")
    await vi.advanceTimersByTimeAsync(0)
    expect(backend.status).toHaveBeenCalledTimes(1)
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.queued)
    sources[0]!.fire("job.changed", { id: "j-1", done: 40 })
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.running, progress: { done: 40, total: 100 } })
    sources[0]!.fire("job.changed", { id: "j-2", state: JobState.done, rows: 1 })
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.running)
    sources[0]!.fire("job.changed", { id: "j-1", state: JobState.done, rows: 12 })
    sources[0]!.fire("job.changed", { id: "j-1", state: JobState.done, rows: 99 })
    await vi.advanceTimersByTimeAsync(0)
    expect(job.getSnapshot().runs[0]).toMatchObject({ key: run.key, status: JobState.done, result: { rows: 12 } })
    expect(sources[0]!.closed).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(backend.status).toHaveBeenCalledTimes(1)
  })

  test("a run that ended before the stream opened ends from the first status read", async () => {
    const { sources, open } = fakeSources()
    const backend = server([{ state: JobState.done, result: { rows: 3 } }])
    const job = exportJob(backend, eventSourceHub({ url: "/events", open }))
    await job.start()
    sources[0]!.fire("open")
    await vi.advanceTimersByTimeAsync(0)
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.done, result: { rows: 3 } })
    expect(sources[0]!.closed).toBe(true)
  })

  test("falls back to polling when the stream drops or never opens", async () => {
    const dropped = fakeSources()
    const backend = server([{ state: JobState.running }, { state: JobState.done, result: { rows: 5 } }])
    const job = exportJob(backend, eventSourceHub({ url: "/events", open: dropped.open }))
    await job.start()
    dropped.sources[0]!.fire("error")
    expect(dropped.sources[0]!.closed).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.running)
    await vi.advanceTimersByTimeAsync(100)
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.done, result: { rows: 5 } })
    expect(dropped.open).toHaveBeenCalledTimes(1)

    const silent = fakeSources()
    const late = server([{ state: JobState.done, result: { rows: 8 } }])
    const own = eventSourceJob<Export>({ url: (id) => `/jobs/${id}/events`, open: silent.open, events: {} })
    const quiet = defineJob<void, Export>({
      id: "orders.recount",
      start: () => late.start(),
      status: () => late.status(),
      stream: { ...own, timeout: 5000 },
      store: memoryPreferences(),
    })
    await quiet.start()
    expect(silent.sources[0]!.url).toBe("/jobs/j-1/events")
    await vi.advanceTimersByTimeAsync(4999)
    expect(late.status).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(silent.sources[0]!.closed).toBe(true)
    expect(quiet.getSnapshot().runs[0]).toMatchObject({ status: JobState.done, result: { rows: 8 } })
  })

  test("cancelling closes the stream", async () => {
    const { sources, open } = fakeSources()
    const backend = server([{ state: JobState.running }])
    const job = exportJob(backend, eventSourceHub({ url: "/events", open }))
    const run = await job.start()
    sources[0]!.fire("open")
    await vi.advanceTimersByTimeAsync(0)
    await job.cancel(run.key)
    expect(backend.cancel).toHaveBeenCalledTimes(1)
    expect(sources[0]!.closed).toBe(true)
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.cancelled)
    sources[0]!.fire("job.changed", { id: "j-1", state: JobState.done, rows: 1 })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.cancelled)
    expect(backend.status).toHaveBeenCalledTimes(1)
  })

  test("a run the stream ends refreshes the job's invalidates", async () => {
    const { sources, open } = fakeSources()
    const backend = server([{ state: JobState.running }])
    const row = z.object({ id: z.number() })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service: memoryService(row, { rows: [] }),
      title: (record) => String(record.id),
      fields: {
        id: dataField(z.number()),
      },
    })
    const job = defineJob<void, Export>({
      id: "orders.export",
      start: () => backend.start(),
      status: () => backend.status(),
      stream: eventSourceHub({ url: "/events", open }).job({ events: { "job.changed": read } }),
      invalidates: [orders],
      store: memoryPreferences(),
    })
    const client = new QueryClient()
    const invalidate = vi.spyOn(client, "invalidateQueries")
    const wrapper = ({ children }: { children: ReactNode }) => <DataLayer client={client}>{children}</DataLayer>
    const { result } = renderHook(() => useJob(job), { wrapper })
    await act(() => result.current.start())
    sources[0]!.fire("open")
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => sources[0]!.fire("job.changed", { id: "j-1", state: JobState.done, rows: 4 }))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.latest?.status).toBe(JobState.done)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: orders.queryKey })
  })
})
