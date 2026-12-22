export const pollCode = `import { usePollUntil } from "@eskais/app-sdk/live/react"

// The invoice's PDF renders on the server after it's issued: wait for it, then offer the download
function InvoicePdf({ invoiceId }: { invoiceId: number }) {
  const pdf = usePollUntil(
    ({ signal }) => api.invoicePdf(invoiceId, { signal }),
    (pdf) => pdf.status !== RenderStatus.rendering,
    { interval: 1000, backoff: 1.5, timeout: 60_000, key: invoiceId },
  )
  if (pdf.status === PollStatus.error) return <Alert tone={Tone.warning}>{pdf.errorText}</Alert>
  if (pdf.status !== PollStatus.done) return <Spinner label={t("renderingPdf")} />
  return <Link href={pdf.data.url}>{t("downloadPdf")}</Link>
}`

export const leaseCode = `import { useLease } from "@eskais/app-sdk/live/react"

// One person edits an order at a time; the lock lives on the server
const lease = useLease({
  key: order.id,
  start: ({ signal }) => api.lock(order.id, { signal }), // { token, expiresAt }; rejects when someone else has it
  heartbeat: ({ token, signal }) => api.renew(order.id, token, { signal }),
  end: ({ token, unloading }) => api.unlock(order.id, token, { keepalive: unloading }),
})

if (lease.status === LeaseStatus.failed || lease.status === LeaseStatus.lost) return <Alert>{lease.errorText}</Alert>`

export const cooldownCode = `import { workLabelsOf } from "@eskais/app-sdk"
import { useAction, useLabels } from "@eskais/app-sdk/react"
import { useCooldown, useNow } from "@eskais/app-sdk/live/react"

// 429 with Retry-After: 60 → error.retryAt; a success can return the next time itself
const resend = useAction(resendCode)
const cooldown = useCooldown(resend.result?.nextAvailableAt ?? resend.error?.retryAt)
const work = useLabels(workLabelsOf)

<Button disabled={!cooldown.ready} onClick={() => void resend.run()}>
  {cooldown.ready ? t("resend") : work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000))}
</Button>

// Any time-based text: one shared timer per granularity, undefined on the server
const now = useNow(Granularity.minute)`

export const liveCode = `import { defineLive, LiveEventType } from "@eskais/app-sdk/live"
import { useLive } from "@eskais/app-sdk/live/react"

export const ordersLive = defineLive(orders, {
  // Firestore: one batch per snapshot
  subscribe: (sink) =>
    onSnapshot(query(collection(db, "orders")), (snapshot) => {
      sink.emit(
        snapshot.docChanges().map((change) =>
          change.type === "removed"
            ? { type: LiveEventType.removed, id: change.doc.id }
            : { type: change.type === "added" ? LiveEventType.created : LiveEventType.updated, row: toOrder(change.doc) },
        ),
      )
    }, sink.fail),
})

// Or server-sent events
defineLive(orders, {
  subscribe(sink) {
    const source = new EventSource("/api/live/orders")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", (event) => sink.emit(JSON.parse(event.data)))
    source.addEventListener("error", () => sink.fail(new TypeError("The stream dropped.")))
    return () => source.close()
  },
})

function LiveBadge() {
  const live = useLive(ordersLive) // { status: LiveStatus, error, errorText, lastEventAt }
  return <StatusPill dot tone={live.status === LiveStatus.live ? Tone.success : Tone.warning} title={live.errorText}>…</StatusPill>
}`

export const jobCode = `import { defineBulkAction } from "@eskais/app-sdk"
import { defineJob } from "@eskais/app-sdk/live"
import { useJob } from "@eskais/app-sdk/live/react"

export const exportOrders = defineJob<{ ids: number[] }, { rows: number }>({
  id: "orders.export",
  label: "Export of orders",
  start: (input, { signal }) => api.startExport(input, { signal }), // "job-42" or { id: "job-42" }
  status: (id, { signal }) => api.exportStatus(id, { signal }), // { state: JobState.running, progress: { done, total } }
  cancel: (id, { signal }) => api.cancelExport(id, { signal }),
})
export const jobs = [exportOrders]

// From an action: the toast says it started, NavJobs follows it
export const exportSelected = defineBulkAction(orders, {
  id: "orders.export",
  label: "Export",
  batch: async (rows, _input, context) => {
    await exportOrders.start({ ids: rows.map((row) => row.id) }, context)
  },
  success: "The export has started.",
})

// Or from a component
const job = useJob(exportOrders) // { runs, latest, start, cancel, dismiss }

<NavShell nav={nav} actions={<NavJobs jobs={jobs} />}>…</NavShell>`
