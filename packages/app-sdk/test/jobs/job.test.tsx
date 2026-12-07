import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { StrictMode, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import {
  ActionTargetKind,
  AppActionRefusedError,
  appError,
  dataLabelsEn,
  dataLabelsEs,
  defineAction,
  defineJob,
  defineLocale,
  ErrorReason,
  JobState,
  memoryPreferences,
  msg,
  type JobStatus,
  type PreferencesStore,
} from "../../src/index.ts"
import { DataLayer, useJob, useJobs } from "../../src/react/index.ts"

type Export = { download: string }

function exportServer() {
  const jobs = new Map<string, JobStatus<Export>[]>()
  let next = 0
  return {
    start: vi.fn((_input: { format: string }) => {
      next += 1
      const id = `job-${String(next)}`
      jobs.set(id, [
        { state: JobState.queued },
        { state: JobState.running, progress: { done: 40, total: 100 } },
        { state: JobState.done, download: `/files/${id}.csv` },
      ])
      return Promise.resolve(id)
    }),
    status: vi.fn((id: string) => {
      const steps = jobs.get(id) ?? []
      const step = steps.length > 1 ? steps.shift()! : steps[0]!
      return Promise.resolve(step)
    }),
    cancel: vi.fn((id: string) => {
      jobs.set(id, [{ state: JobState.cancelled }])
      return Promise.resolve()
    }),
    fail(id: string) {
      jobs.set(id, [{ state: JobState.failed, error: appError(ErrorReason.server, "Disk full") }])
    },
  }
}

function exportJob(server: ReturnType<typeof exportServer>, store: PreferencesStore) {
  return defineJob<{ format: string }, Export>({
    id: "orders.export",
    label: msg("jobs.exportOrders"),
    start: (input) => server.start(input),
    status: (id) => server.status(id),
    cancel: (id) => server.cancel(id),
    poll: { interval: 100, backoff: 1 },
    store,
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("defineJob", () => {
  test("starts, reports progress and ends with its download, keeping the id only while it runs", async () => {
    const server = exportServer()
    const store = memoryPreferences()
    const job = exportJob(server, store)
    const run = await job.start({ format: "csv" })
    expect(run).toMatchObject({ id: "job-1", key: "orders.export:job-1", status: JobState.queued })
    expect(store.get("orders.export")).toEqual([{ id: "job-1", startedAt: Date.now() }])
    await vi.advanceTimersByTimeAsync(100)
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.running, progress: { done: 40, total: 100 } })
    await vi.advanceTimersByTimeAsync(100)
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.done, download: "/files/job-1.csv" })
    expect(store.get("orders.export")).toBeNull()
    job.dismiss(run.key)
    expect(job.getSnapshot().runs).toEqual([])
  })

  test("a reload picks up the runs it left", async () => {
    const server = exportServer()
    const store = memoryPreferences()
    await exportJob(server, store).start({ format: "csv" })
    const reloaded = exportJob(server, store)
    expect(reloaded.getSnapshot().runs).toEqual([])
    reloaded.resume()
    reloaded.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(reloaded.getSnapshot().runs).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(300)
    expect(reloaded.getSnapshot().runs[0]?.status).toBe(JobState.done)
  })

  test("cancels on the server, and a job without cancel can't", async () => {
    const server = exportServer()
    const job = exportJob(server, memoryPreferences())
    const run = await job.start({ format: "csv" })
    expect(job.checkCancel(run.key)).toBe(true)
    await job.cancel(run.key)
    expect(server.cancel).toHaveBeenCalledWith("job-1")
    expect(job.getSnapshot().runs[0]?.status).toBe(JobState.cancelled)
    expect(job.checkCancel(run.key)).toEqual({ allowed: false, reason: dataLabelsEn.work.cantCancel })
    await expect(job.cancel(run.key)).rejects.toBeInstanceOf(AppActionRefusedError)
    await expect(job.cancel(run.key)).rejects.toThrow("[unavailable:cancel]")
    await expect(job.cancel("missing")).rejects.toThrow("there is no run missing")
    const plain = defineJob({ id: "report", start: () => Promise.resolve("r-1"), status: () => server.status("r-1") })
    const report = await plain.start()
    expect(plain.checkCancel(report.key, { notAllowed: "No" })).toEqual({ allowed: false, reason: "No" })
  })

  test("the deprecated canCancel, runs and state still answer", async () => {
    const server = exportServer()
    const job = exportJob(server, memoryPreferences())
    const run = await job.start({ format: "csv" })
    expect(job.canCancel(run.key)).toBe(true)
    expect(job.runs()).toBe(job.getSnapshot().runs)
    expect(job.runs()[0]?.state).toBe(job.runs()[0]?.status)
    await job.cancel(run.key)
    expect(job.canCancel(run.key)).toBe(false)
    expect(job.runs()[0]).toMatchObject({ status: JobState.cancelled, state: JobState.cancelled })
  })

  test("a failed run keeps the server's error with its reason", async () => {
    const server = exportServer()
    const job = exportJob(server, memoryPreferences())
    const run = await job.start({ format: "csv" })
    server.fail(run.id)
    await vi.advanceTimersByTimeAsync(100)
    expect(job.getSnapshot().runs[0]).toMatchObject({ status: JobState.failed, error: { reason: ErrorReason.server } })
  })

  test("an action starts it from its run", async () => {
    const server = exportServer()
    const job = exportJob(server, memoryPreferences())
    const startExport = defineAction<unknown, { format: string }>({
      id: "orders.export",
      run: (_target, input, context) => job.start(input, context),
    })
    const run = await startExport.execute({ kind: ActionTargetKind.none }, { format: "csv" })
    expect(server.start).toHaveBeenCalledWith({ format: "csv" })
    expect(job.getSnapshot().runs).toEqual([run])
  })
})

describe("useJob", () => {
  const locale = defineLocale("es", { base: es, messages: { jobs: { exportOrders: "Exportar pedidos" } } })

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <StrictMode>
        <DataLayer client={new QueryClient()} locale={locale}>
          {children}
        </DataLayer>
      </StrictMode>
    )
  }

  test("starts and follows runs, and tells when one ends", async () => {
    const server = exportServer()
    const job = exportJob(server, memoryPreferences())
    const settled = vi.fn()
    const { result } = renderHook(() => useJob(job, { onSettled: settled }), { wrapper })
    expect(result.current.latest).toBeUndefined()
    await act(() => result.current.start({ format: "csv" }))
    expect(result.current.latest?.status).toBe(JobState.queued)
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(result.current.latest?.status).toBe(JobState.done)
    expect(settled).toHaveBeenCalledTimes(1)
    expect(settled.mock.calls[0]?.[0]).toMatchObject({ status: JobState.done })
    const key = result.current.latest?.key ?? ""
    expect(result.current.checkCancel(key)).toEqual({ allowed: false, reason: dataLabelsEs.work.cantCancel })
  })

  test("useJobs picks up a reload's runs and merges jobs oldest first", async () => {
    const server = exportServer()
    const store = memoryPreferences()
    await exportJob(server, store).start({ format: "csv" })
    const reloaded = exportJob(server, store)
    const jobs = [reloaded]
    const { result } = renderHook(() => useJobs(jobs), { wrapper })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current).toHaveLength(1)
    expect(reloaded.label(locale)).toBe("Exportar pedidos")
  })
})
