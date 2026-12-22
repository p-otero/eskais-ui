import type { Example } from "../gallery"

export const liveExamples: readonly Example[] = [
  {
    title: "tickets-live.ts",
    lead: "New and updated tickets pushed over a WebSocket; a reply from a colleague updates the row in place.",
    code: `export const ticketsLive = defineLive(tickets, {
  subscribe(sink) {
    const socket = new WebSocket("wss://example.com/live/tickets")
    socket.addEventListener("open", () => sink.ready())
    socket.addEventListener("message", (event) => sink.emit(parseTicketEvent(event.data)))
    socket.addEventListener("close", () => sink.fail(new TypeError("The ticket stream closed.")))
    return () => socket.close()
  },
})`,
  },
  {
    title: "stock-live.ts",
    lead: "Stock changes arrive in bursts from the warehouse: one reload for a whole burst, and a hint when it's quiet.",
    code: `export const stockLive = defineLive(items, {
  subscribe(sink, { signal }) {
    const source = new EventSource("/api/live/stock")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", () => sink.emit({ type: LiveEventType.invalidate })) // just "something changed"
    signal.addEventListener("abort", () => source.close())
  },
  coalesce: 500, // events within half a second apply together
  retry: { delay: (attempt) => Math.min(30_000, 1000 * 2 ** attempt) },
})`,
  },
  {
    title: "live-badge.tsx",
    lead: "Only the approvals page listens; leaving it closes the subscription for every component that used it.",
    code: `function ApprovalsHeader() {
  const live = useLive(approvalsLive)
  return live.status === LiveStatus.error ? <Alert tone={Tone.warning}>{live.errorText}</Alert> : null
}

useLive(approvalsLive, { enabled: tab === "pending" }) // off on the other tabs`,
  },
]

export const jobExamples: readonly Example[] = [
  {
    title: "payroll-report.ts",
    lead: "A payroll report the server builds in a minute or two, with a download when it's done.",
    code: `export const payrollReport = defineJob<{ month: string }, { url: string }>({
  id: "reports.payroll",
  label: "Payroll report",
  start: (input, { signal }) => api.post("/api/reports/payroll", input, { signal }), // { id }
  status: (id, { signal }) => api.get(\`/api/reports/payroll/\${id}\`, { signal }), // { state, progress } or { state: JobState.done, download }
  cancel: (id, { signal }) => api.delete(\`/api/reports/payroll/\${id}\`, { signal }),
})`,
  },
  {
    title: "reindex.ts",
    lead: "Re-indexing the product catalogue: polled every two seconds, and the product lists reload when it ends.",
    code: `export const reindex = defineJob({
  id: "catalogue.reindex",
  label: "Re-index the catalogue",
  start: (_input, { signal }) => api.reindex({ signal }),
  status: (id, { signal }) => api.reindexStatus(id, { signal }),
  poll: { interval: 2000, backoff: 1 },
  invalidates: () => [products],
})`,
  },
  {
    title: "bulk-email.tsx",
    lead: "Emailing a customer segment from a button, with the run's progress beside it.",
    code: `const job = useJob(sendCampaign)
<Button onClick={() => void job.start({ segmentId })} disabled={job.latest?.status === JobState.running}>
  {t("send")}
</Button>
{job.latest?.progress ? <Progress value={job.latest.progress.done} max={job.latest.progress.total} /> : null}`,
  },
]

export const pollExamples: readonly Example[] = [
  {
    title: "refund-status.tsx",
    lead: "After a refund, wait until the bank confirms it, for at most two minutes.",
    code: `const refund = usePollUntil(
  ({ signal }) => api.refund(refundId, { signal }),
  (refund) => refund.status !== RefundStatus.pending,
  { interval: 2000, backoff: 1.5, maxInterval: 15_000, timeout: 120_000, key: refundId },
)`,
  },
  {
    title: "domain-check.tsx",
    lead: "A custom domain's DNS check that runs only while the settings dialog is open, even in a background tab.",
    code: `const dns = usePollUntil(
  ({ signal }) => api.checkDomain(domain, { signal }),
  (check) => check.verified,
  { enabled: open, interval: 5000, whileHidden: true, key: domain },
)
// dns.attempts, dns.cancel(), dns.restart()`,
  },
]

export const leaseExamples: readonly Example[] = [
  {
    title: "ticket-lock.tsx",
    lead: "One agent answers a ticket at a time; the others see who has it.",
    code: `const lease = useLease({
  key: ticket.id,
  start: ({ signal }) => api.lockTicket(ticket.id, { signal }), // { token, expiresAt }
  heartbeat: ({ token, signal }) => api.renewTicket(ticket.id, token, { signal }),
  end: ({ token, unloading }) => api.unlockTicket(ticket.id, token, { keepalive: unloading }),
  every: 20_000,
})
const mine = lease.status === LeaseStatus.held || lease.status === LeaseStatus.renewing`,
  },
  {
    title: "stocktake.tsx",
    lead: "A stocktake locks a warehouse location while it's counted, only once the count starts.",
    code: `const lease = useLease({
  key: location.id,
  enabled: counting,
  start: ({ signal }) => api.claimLocation(location.id, { signal }),
  heartbeat: ({ token, signal }) => api.renewLocation(location.id, token, { signal }),
  end: ({ token }) => api.releaseLocation(location.id, token),
  retry: { attempts: 5 }, // failed heartbeats before it's lost
})
if (lease.status === LeaseStatus.lost) return <Alert tone={Tone.warning}>{lease.errorText}</Alert>`,
  },
]

export const nowExamples: readonly Example[] = [
  {
    title: "sla.tsx",
    lead: "Time left on every ticket's response target in a table of 200, all on one shared timer.",
    code: `function SlaCell({ dueAt }: { dueAt: string }) {
  const now = useNow(Granularity.minute) // undefined on the server: render the date until then
  if (now === undefined) return <time dateTime={dueAt}>{fmt.dateTime(dueAt)}</time>
  const minutes = Math.round((Date.parse(dueAt) - now) / 60_000)
  return <span className={minutes < 0 ? "text-destructive" : undefined}>{fmt.relative(dueAt, { now })}</span>
}`,
  },
  {
    title: "offer-ends.tsx",
    lead: "A discount that ends today, counting down to the second.",
    code: `const now = useNow(Granularity.second)
const left = now === undefined ? undefined : Math.max(0, Date.parse(offer.endsAt) - now)`,
  },
]

export const cooldownExamples: readonly Example[] = [
  {
    title: "resend-invite.tsx",
    lead: "Resending an invitation once a minute, from the time the server returns.",
    code: `const resend = useAction(resendInvite, { on: member })
const cooldown = useCooldown(resend.result?.nextAvailableAt)
const work = useLabels(workLabelsOf)
<Button disabled={!cooldown.ready} onClick={() => void resend.run()}>
  {cooldown.ready ? t("resend") : work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000), locale)}
</Button>`,
  },
  {
    title: "sync-rate-limit.tsx",
    lead: "A manual sync the API rate-limits: a 429's Retry-After arrives as the error's retryAt.",
    code: `const sync = useAction(syncCatalogue)
const cooldown = useCooldown(sync.error?.retryAt)`,
  },
]
