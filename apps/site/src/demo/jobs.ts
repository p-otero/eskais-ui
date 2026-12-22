import { defineJob, JobState, type JobStatus } from "@eskais/app-sdk/live"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { msg } from "@eskais/app-sdk"
import { toCsv } from "@eskais/app-sdk/files"

import type { Order } from "./schemas"
import { orderService } from "./services"

type ExportInput = { ids: readonly number[] }
type ExportRun = {
  ids: readonly number[]
  startedAt: number
  cancelled: boolean
}

const msPerRow = 250
const minimumMs = 4_000

const columns = [
  { key: "number", label: "number" },
  { key: "customerId", label: "customer" },
  { key: "total", label: "total" },
  { key: "status", label: "status" },
  { key: "placedAt", label: "placedAt" },
] as const

const runs = new Map<string, ExportRun>()

function statusOf(id: string): JobStatus<{ rows: number }> {
  const run = runs.get(id)
  if (!run) return { state: JobState.failed, message: "The export is gone." }
  if (run.cancelled) return { state: JobState.cancelled }
  const total = run.ids.length
  const done = Math.min(total, Math.floor((Date.now() - run.startedAt) / Math.max(msPerRow, minimumMs / total)))
  if (done < total) return { state: JobState.running, progress: { done, total } }
  const wanted = new Set(run.ids)
  const rows: Order[] = orderService.rows().filter((row) => wanted.has(row.id))
  return {
    state: JobState.done,
    result: { rows: rows.length },
    download: `data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(rows, columns))}`,
  }
}

/** A server export of orders: it runs in the background, with progress and Cancel in the shell's jobs menu. */
export const exportOrders = defineJob<ExportInput, { rows: number }>({
  id: "orders.export",
  label: msg("demo.orders.exportJob"),
  start: ({ ids }) => {
    const id = crypto.randomUUID()
    runs.set(id, { ids, startedAt: Date.now(), cancelled: false })
    return Promise.resolve(id)
  },
  status: (id) => Promise.resolve(statusOf(id)),
  cancel: (id) => {
    const run = runs.get(id)
    if (run) run.cancelled = true
    return Promise.resolve()
  },
  poll: { interval: 400, backoff: 1 },
  store: memoryPreferences(),
})

/** The jobs the shell follows: a module constant, so `NavJobs` subscribes once. */
export const jobs = [exportOrders]
