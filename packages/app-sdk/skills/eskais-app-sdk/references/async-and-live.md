# Background work: jobs, live data, polling, leases and the clock

Each piece has a controller without React (`defineJob`, `defineLive`, `pollUntil`, `createLease`, `subscribeNow`, from `@eskais/app-sdk/live`) and a hook in `@eskais/app-sdk/live/react`. Failures go through the `DataLayer`'s error policy and retry with the same `RetryOptions`. Don't write `setInterval` loops, reconnect logic or your own job trackers.

A small JSON helper the samples share; it parses every answer at the boundary:

```ts
// admin/http.ts
import { problemDetailError } from "@eskais/app-sdk"
import type { z } from "zod"

export async function callJson<S extends z.ZodType>(schema: S, url: string, init: RequestInit): Promise<z.infer<S>> {
  const response = await fetch(url, init)
  if (!response.ok) throw await problemDetailError(response)
  return schema.parse(response.status === 204 ? undefined : await response.json())
}
```

## Long server jobs: `defineJob`

An export, a bulk recompute, a report:

- `start` gives the job's id;
- `status` is polled for progress;
- `cancel` stops it.

Running ids survive a reload, and `NavJobs` lists the runs in the shell.

```ts
// admin/jobs.ts
import { defineBulkAction, msg } from "@eskais/app-sdk"
import { defineJob, JobState } from "@eskais/app-sdk/live"
import { z } from "zod"

import { callJson } from "./http"
import { orders } from "./resources"

const progress = z.object({ done: z.number(), total: z.number().optional() })
const exportStatus = z.union([
  z.object({ state: z.enum([JobState.queued, JobState.running]), progress: progress.optional() }),
  z.object({ state: z.literal(JobState.done), result: z.object({ rows: z.number() }), download: z.string() }),
  z.object({ state: z.literal(JobState.failed), message: z.string().optional() }),
  z.object({ state: z.literal(JobState.cancelled) }),
])

export const exportOrders = defineJob<{ ids: readonly number[] }, { rows: number }>({
  id: "orders.export",
  label: "Export of orders",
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
  invalidates: [orders],
})

export const exportSelected = defineBulkAction(orders, {
  id: "orders.exportSelected",
  batch: async (rows, _input, context) => {
    await exportOrders.start({ ids: rows.map((row) => row.id) }, context)
  },
})

export const jobs = [exportOrders]
```

```tsx
// admin/jobs-in-shell.tsx
"use client"

import { NavJobs } from "@/components/ui/nav-jobs"

import { jobs } from "./jobs"

export function JobsButton() {
  return <NavJobs jobs={jobs} />
}
```

Put `NavJobs` in `NavShell actions`. It shows progress, Cancel, Download and Dismiss, and a toast when a run ends. `useJob(job)` gives `{ runs, latest, start, checkCancel, cancel, dismiss }` (a run's lifecycle is in `status`) and `useJobs(jobs, { onSettled })` lists every run, for a UI of your own. The label defaults to `jobs.<id>` in the catalog.

### Job progress over a stream

A backend that pushes a job's progress takes `stream` instead of waiting on polls. The readers get the run's `id` and answer its `JobStatus`, or `undefined` for another run's event. The `eventSourceHub` that live data shares (below) serves it, or `eventSourceJob({ url: (id) => … })` opens a connection per run.

```ts
// admin/export-stream.ts
import { defineJob, eventSourceHub, JobState, type JobStatus } from "@eskais/app-sdk/live"
import { z } from "zod"

import { callJson } from "./http"
import { orders } from "./resources"

const events = eventSourceHub({ url: "/api/events" })

const status = z.union([
  z.object({ state: z.enum([JobState.queued, JobState.running]), progress: z.object({ done: z.number() }).optional() }),
  z.object({ state: z.literal(JobState.done), result: z.object({ rows: z.number() }) }),
  z.object({ state: z.literal(JobState.failed), message: z.string().optional() }),
])

function readStatus(data: unknown, _event: MessageEvent<unknown>, id: string): JobStatus<{ rows: number }> | undefined {
  if (!z.object({ jobId: z.literal(id) }).safeParse(data).success) return undefined
  const parsed = status.safeParse(data)
  return parsed.success ? parsed.data : undefined
}

export const recountOrders = defineJob<void, { rows: number }>({
  id: "orders.recount",
  start: (_input, { signal }) =>
    callJson(z.object({ id: z.string() }), "/api/jobs/recount", { method: "POST", signal }),
  status: (id, { signal }) => callJson(status, `/api/jobs/recount/${id}`, { signal }),
  stream: events.job({ events: { "job.progress": readStatus, "job.finished": readStatus } }),
  invalidates: [orders],
})
```

- `status` is read once when the stream opens, for what happened before it. The first finished status ends the run once, closes its subscription and refreshes `invalidates`.
- A stream that fails, or doesn't open within `timeout` (10 s), leaves the run to polling with `poll`, so a run never hangs. `cancel` closes it.

## Live data: `defineLive`

A push source (an `EventSource`, a WebSocket, Firestore's `onSnapshot`) writes a resource's changes into the cache. Lists and records then follow the server without polling, and a list under `newRows: NewRows.hold` keeps new rows behind its "N new rows" button.

```ts
// admin/live.ts
import { defineLive, LiveEventType, type LiveEvent } from "@eskais/app-sdk/live"
import { z } from "zod"

import { orders, type Order } from "./resources"

const liveEvent = z.union([
  z.object({ type: z.enum([LiveEventType.removed, LiveEventType.restored]), id: z.number() }),
  z.object({ type: z.literal(LiveEventType.invalidate) }),
])

function parse(data: unknown): LiveEvent<Order, number> {
  const parsed = liveEvent.safeParse(JSON.parse(String(data)))
  return parsed.success ? parsed.data : { type: LiveEventType.invalidate }
}

export const ordersLive = defineLive(orders, {
  subscribe(sink) {
    const source = new EventSource("/api/live/orders")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", (event) => sink.emit(parse(event.data)))
    source.addEventListener("error", () => sink.fail(new TypeError("The order stream dropped.")))
    return () => source.close()
  },
})
```

```tsx
// admin/live-badge.tsx
"use client"

import { LiveStatus } from "@eskais/app-sdk/live"
import { useLive } from "@eskais/app-sdk/live/react"
import { useText } from "@eskais/app-sdk/react"

import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import { ordersLive } from "./live"

export function LiveBadge() {
  const t = useText()
  const live = useLive(ordersLive)
  const tone =
    live.status === LiveStatus.live ? Tone.success : live.status === LiveStatus.error ? Tone.warning : Tone.neutral
  return (
    <StatusPill dot tone={tone} title={live.errorText}>
      {t(live.status === LiveStatus.live ? "live.on" : "live.connecting")}
    </StatusPill>
  )
}
```

- Every component on the same source shares one subscription, in the browser only. On the server and while hydrating, the status is `LiveStatus.connecting`.
- A failure, or no `ready()` within `timeout` (20 s), reconnects with backoff, and at once when the browser is back online.
- It's a separate define rather than a resource option, because a resource is imported on the server too.
- Outside React, `ordersLive.open({ apply })` returns a `LiveRun` (`getSnapshot`, `subscribe`, `close`).

### Several resources on one stream: `eventSourceHub`

For server-sent events, don't write the `EventSource` by hand: `eventSourceLive({ url, events })` reads each named event's JSON. When one stream carries events for several resources, share an `eventSourceHub` so they ride one connection (browsers allow few per origin over HTTP/1.1):

A pushed body is parsed before it reaches the cache. `rowOf` checks it with the resource's fields:

```ts
// admin/row-of.ts
import type { StandardSchema } from "@eskais/app-sdk"

export function rowOf<Row>(resource: { readonly schema: StandardSchema<unknown, Row> }, body: unknown) {
  const read = resource.schema["~standard"].validate(body)
  return read instanceof Promise || read.issues ? undefined : read.value
}
```

```ts
// admin/live-events.ts
import { defineLive, eventSourceHub, LiveEventType, type LiveEvent } from "@eskais/app-sdk/live"

import { customers, orders, type Customer, type Order } from "./resources"
import { rowOf } from "./row-of"

const events = eventSourceHub({ url: "/api/events", withCredentials: true })

function orderChanged(data: unknown): LiveEvent<Order, number> {
  const row = rowOf(orders, data)
  return row === undefined ? { type: LiveEventType.invalidate } : { type: LiveEventType.updated, row }
}

function customerChanged(data: unknown): LiveEvent<Customer, number> {
  const row = rowOf(customers, data)
  return row === undefined ? { type: LiveEventType.invalidate } : { type: LiveEventType.updated, row }
}

export const ordersLive = defineLive(orders, events.live({ events: { "order.updated": orderChanged } }))
export const customersLive = defineLive(customers, events.live({ events: { "customer.updated": customerChanged } }))
```

- The connection opens with the first subscriber and closes with the last; one that joins an open stream is live at once.
- A dropped stream fails every resource on it. Each reconnects with its own backoff, and the first one back opens the single new connection the others join.
- A reader that throws invalidates only its own resource. `data` is the parsed JSON (the text when it isn't JSON).

## Poll until done: `usePollUntil`

Reads until the answer is final: a payment verified after the provider's redirect, a document being rendered.

```tsx
// admin/payment-status.tsx
"use client"

import { PollStatus } from "@eskais/app-sdk/live"
import { usePollUntil } from "@eskais/app-sdk/live/react"
import { useText } from "@eskais/app-sdk/react"
import { z } from "zod"

import { callJson } from "./http"

const payment = z.object({ settled: z.boolean() })

export function PaymentStatus({ orderId }: { orderId: number }) {
  const t = useText()
  const poll = usePollUntil(
    ({ signal }) => callJson(payment, `/api/orders/${String(orderId)}/payment`, { signal }),
    (status) => status.settled,
    { key: orderId, interval: 1_000, timeout: 30_000 },
  )
  if (poll.status === PollStatus.error) return <p role="alert">{poll.errorText}</p>
  return <p aria-live="polite">{t(poll.status === PollStatus.done ? "payments.settled" : "payments.checking")}</p>
}
```

The interval grows by `backoff` (1.5) up to 30 s. Polling pauses while the tab is hidden and gives up after `timeout` with the catalog's `work.pollTimedOut`. A read the server rate limits (429) isn't a failure: the poll waits for its `Retry-After` (the error's `retryAt`), at least the interval, and reads again.

## Polling and rate limits

Every poll in App SDK backs off when the server answers 429 and resumes after its `Retry-After`:

- `refresh: { interval }` on a resource or a list (`useResourceList`, `useResourceFeed`, `ResourceTable`): a rate-limited poll keeps the rows on screen with no error, waits until the error's `retryAt`, then polls at `interval` again.
- `useResource(resource, id, { refresh: { interval } })`: the same for one record on a screen of your own, like a payment that settles. A record's page polls at its resource's `refresh.interval` by itself.
- `useResourceCount(resource, filter, { refresh: { interval } })`: the same for a count, which is how a "3 new tickets" notice polls. The last count stays through a 429.
- `pollUntil` and `usePollUntil`: they wait and read again instead of rejecting.
- `defineErrors().run` (every read and write): a retry waits at least the `Retry-After`; one further than 5 s isn't retried, so the poll asks later instead of holding the request.

```tsx
// admin/new-orders-notice.tsx
"use client"

import { defineWords } from "@eskais/app-sdk"
import { useResourceCount, useText } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

import { orders, orderStatus } from "./resources"

const pending = { status: [orderStatus.values.pending] }
const words = defineWords("new-orders", { more: "{count, plural, one {# new order} other {# new orders}}" })

export function NewOrdersNotice({ shown, onShow }: { shown: number; onShow: () => void }) {
  const t = useText()
  const waiting = useResourceCount(orders, pending, { refresh: { interval: 5_000 } })
  const fresh = (waiting.count ?? shown) - shown
  if (fresh <= 0) return null
  return (
    <div aria-live="polite">
      <Button variant="secondary" onClick={onShow}>
        {t(words.more({ count: fresh }))}
      </Button>
    </div>
  )
}
```

A backend with its own "new items" endpoint ("3 new tickets since you looked") goes in `refresh.newRowsCount`, not on the service: the service's `count` is also the table's total. `ResourceTable`, `ResourcePage` and `useResourceList` then show its count in the "N new rows" notice, and pressing it reads the list again:

```ts
import { defineResource, restService } from "@eskais/app-sdk"
import { createBackendClient } from "@eskais/app-sdk/auth"

import { number, text } from "@/components/ui/fields"

const backend = createBackendClient({ baseUrl: "/api" })

export const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: restService("/api/tickets"),
  title: (row) => row.subject,
  fields: { id: number(), subject: text({ label: "Subject", required: true }) },
  refresh: {
    newRowsCount: {
      key: "new-count",
      interval: 30_000,
      count: ({ since, signal }) =>
        backend.get<number>("/tickets/new-count", { query: { since: since.toISOString() }, signal }),
      label: "{count, plural, one {# new ticket} other {# new tickets}}",
    },
  },
})
```

`since` is when the list last read its rows; the first count waits one interval, polls stop while the page is hidden, and a 429 keeps the last count until its `Retry-After`. Without `label`, the catalog's `newRows` (or `resources.<key>.newRows`) words it. For a count outside a list, `useResourceCount(resource, filter, { read: { key: "new", count: (filter, context) => … } })`. `newRows: NewRows.hold` is for a list that holds back rows it already read. For a poll of your own, `usePollUntil` waits for a 429's `Retry-After` the same way.

## A server lock: `useLease`

Holds a lock while a screen shows: an edit lock on an order, a seat at checkout. It's taken once (also under StrictMode), kept alive with heartbeats, and given back on unmount, sign-out, `endSession` and `pagehide`.

```tsx
// admin/order-lock.tsx
"use client"

import { LeaseStatus, type LeaseContext } from "@eskais/app-sdk/live"
import { problemDetailError } from "@eskais/app-sdk"
import { useLease } from "@eskais/app-sdk/live/react"

import { Alert, AlertDescription } from "@/components/ui/alert"

async function leaseCall(method: string, orderId: number, context: LeaseContext, keepalive = false) {
  const response = await fetch(`/api/order-leases/${String(orderId)}`, {
    method,
    headers: context.token === undefined ? {} : { "x-lease-token": context.token },
    signal: context.signal,
    keepalive,
  })
  if (!response.ok) throw await problemDetailError(response)
}

export function OrderLock({ orderId }: { orderId: number }) {
  const lease = useLease({
    key: orderId,
    start: (context) => leaseCall("POST", orderId, context),
    heartbeat: (context) => leaseCall("PATCH", orderId, context),
    end: (context) => leaseCall("DELETE", orderId, context, context.unloading),
  })
  if (lease.status !== LeaseStatus.failed && lease.status !== LeaseStatus.lost) return null
  return (
    <Alert tone="warning">
      <AlertDescription>{lease.errorText}</AlertDescription>
    </Alert>
  )
}
```

## The shared clock: `useNow` and `useCooldown`

One timer per granularity serves the whole page. Never call `Date.now()` in render: the server and the browser disagree, and hydration fails.

```tsx
// admin/resend-code.tsx
"use client"

import { Granularity } from "@eskais/app-sdk/live"
import { useCooldown, useNow } from "@eskais/app-sdk/live/react"
import { useText } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

export function DueIn({ dueAt }: { dueAt: number }) {
  const t = useText()
  const now = useNow(Granularity.minute)
  return now === undefined ? null : <span>{t("orders.dueIn", { minutes: Math.ceil((dueAt - now) / 60_000) })}</span>
}

export function ResendCode({
  nextAvailableAt,
  onResend,
}: {
  nextAvailableAt: number | undefined
  onResend: () => void
}) {
  const t = useText()
  const cooldown = useCooldown(nextAvailableAt)
  return (
    <Button disabled={!cooldown.ready} onClick={onResend}>
      {t("auth.resend", { seconds: Math.ceil((cooldown.remainingMs ?? 0) / 1_000) })}
    </Button>
  )
}
```

`useNow` is `undefined` on the server and while hydrating. `useCooldown` takes an epoch, a `Date`, an ISO string or an error's `retryAt` (from `Retry-After`).

A countdown to a deadline, like an SLA, is `useNow` and `fmt.duration`: "1h 29m left", then overdue. Render nothing time-dependent until `now` is known, and say overdue in words beside the colour:

```tsx
// admin/sla.tsx
"use client"

import { DurationUnit } from "@eskais/app-sdk"
import { Granularity } from "@eskais/app-sdk/live"
import { useFormat, useText } from "@eskais/app-sdk/react"
import { useNow } from "@eskais/app-sdk/live/react"

import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

export function Sla({ dueAt }: { dueAt: number }) {
  const t = useText()
  const fmt = useFormat()
  const now = useNow(Granularity.minute)
  if (now === undefined) return <time dateTime={new Date(dueAt).toISOString()}>{fmt.dateTime(dueAt)}</time>
  const left = dueAt - now
  const span = fmt.duration(left, { smallestUnit: DurationUnit.minute })
  return left < 0 ? (
    <StatusPill tone={Tone.destructive}>{t("tickets.overdue", { span })}</StatusPill>
  ) : (
    <time dateTime={new Date(dueAt).toISOString()}>{t("tickets.left", { span })}</time>
  )
}
```

The registry's `TimeLeft` (in `relative-time`) is the same countdown as a component, on its own clock: `<TimeLeft deadline={dueAt} labels={{ left: (span) => t("tickets.left", { span }), overdue: () => t("tickets.breached") }} smallestUnit="minute" />` reads "1h 29m left", "9m left", "0m left" (rounded down, never seconds), then "Breached". Use it rather than computing minutes from milliseconds by hand; without `smallestUnit` the last minute counts in seconds. Past a day it reads "2d 1h"; for an SLA counted in hours, `largestUnit="hour"` keeps "49h 30m left" (`fmt.duration` takes `largestUnit: DurationUnit.hour` too).
