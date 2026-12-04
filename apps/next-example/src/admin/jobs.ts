import { defineJob, JobState, msg } from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"

const progress = z.object({ done: z.number(), total: z.number().optional() })
const exportStatus = z.union([
  z.object({ state: z.enum([JobState.queued, JobState.running]), progress: progress.optional() }),
  z.object({ state: z.literal(JobState.done), result: z.object({ rows: z.number() }), download: z.string() }),
  z.object({ state: z.literal(JobState.failed), message: z.string().optional() }),
  z.object({ state: z.literal(JobState.cancelled) }),
])

type ExportInput = { ids: readonly number[] }

/** A server export of orders: it runs in the background, and its download shows in the shell's jobs. */
export const exportOrders = defineJob<ExportInput, { rows: number }>({
  id: "orders.export",
  label: msg("orders.exportJob"),
  start: ({ ids }, { signal }) =>
    callJson(z.object({ id: z.string() }), "/api/jobs/orders-export", {
      method: "POST",
      body: JSON.stringify({ ids }),
      headers: { "content-type": "application/json" },
      signal,
    }),
  status: (id, { signal }) => callJson(exportStatus, `/api/jobs/orders-export/${id}`, { signal }),
  cancel: async (id, { signal }) => {
    await callJson(z.undefined(), `/api/jobs/orders-export/${id}`, { method: "DELETE", signal })
  },
})

/** The jobs the shell follows; a module constant, so `NavJobs` subscribes once. */
export const jobs = [exportOrders]
