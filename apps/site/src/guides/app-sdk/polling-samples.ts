export const countPollCode = `import { useResourceCount } from "@eskais/app-sdk/react"

// tickets.service.count calls GET /api/tickets/new-count?since=…
export function NewTickets({ since, onShow }: { since: string; onShow: () => void }) {
  const fresh = useResourceCount(tickets, { createdAfter: since }, { refresh: { interval: 5_000 } })
  if (!fresh.count) return null
  return (
    <Button variant="secondary" onClick={onShow}>
      {fresh.count} new tickets
    </Button>
  )
}`

export const countdownCode = `import { DurationUnit } from "@eskais/app-sdk"
import { Granularity } from "@eskais/app-sdk/live"
import { useFormat } from "@eskais/app-sdk/react"
import { useNow } from "@eskais/app-sdk/live/react"

export function Sla({ dueAt }: { dueAt: number }) {
  const fmt = useFormat()
  const now = useNow(Granularity.minute)
  if (now === undefined) return <time>{fmt.dateTime(dueAt)}</time>
  const span = fmt.duration(dueAt - now, { smallestUnit: DurationUnit.minute })
  return dueAt < now ? <StatusPill tone={Tone.destructive}>Overdue by {span}</StatusPill> : <time>{span} left</time>
}`
