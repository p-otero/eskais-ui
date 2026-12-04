import { JobState, LiveEventType, type JobStatus, type ResourceService } from "@eskais/app-sdk"

import type { Order } from "./schemas"

type ExportRun = { startedAt: number; rows: number; cancelled: boolean }
type Lease = { token: string; expiresAt: number }

declare global {
  var work: ReturnType<typeof createWork> | undefined
}

// Spec: the server side of the background work, on `globalThis` like the backend, so every route handler's bundle
// sees one store. A real app keeps these in a queue, a mail provider and its database.
const createWork = () => ({
  exports: new Map<string, ExportRun>(),
  reminders: new Map<number, number>(),
  leases: new Map<number, Lease>(),
  liveListeners: new Set<(data: string) => void>(),
})

export const work = (globalThis.work ??= createWork())

/** How long an export takes, and how long a reminder waits before the next one for the same order. */
export const exportMs = 8000
export const reminderCooldownMs = 60_000
export const reminderDeliveryMs = 3000
export const leaseMs = 30_000

export function exportStatus(id: string, now = Date.now()): JobStatus<{ rows: number }> | undefined {
  const run = work.exports.get(id)
  if (!run) return undefined
  if (run.cancelled) return { state: JobState.cancelled }
  const done = Math.min(run.rows, Math.round(((now - run.startedAt) / exportMs) * run.rows))
  if (done >= run.rows)
    return { state: JobState.done, result: { rows: run.rows }, download: `/api/jobs/orders-export/${id}/file` }
  return { state: JobState.running, progress: { done, total: run.rows } }
}

function publish(event: unknown) {
  const data = JSON.stringify(event)
  for (const listener of work.liveListeners) listener(data)
}

/** The orders backend, telling the live stream about every write so open screens follow it. */
export function withLiveEvents(service: ResourceService<Order, number>): ResourceService<Order, number> {
  return {
    ...service,
    async create(input, context) {
      const row = await service.create(input, context)
      publish({ type: LiveEventType.created, row })
      return row
    },
    async update(id, patch, context) {
      const row = await service.update(id, patch, context)
      publish({ type: LiveEventType.updated, row })
      return row
    },
    async remove(target, context) {
      await service.remove(target, context)
      publish({ type: LiveEventType.invalidate })
    },
  }
}

export const problem = (status: number, title: string, extra: Record<string, unknown> = {}, headers = {}) =>
  Response.json(
    { title, status, ...extra },
    { status, headers: { "content-type": "application/problem+json", ...headers } },
  )
