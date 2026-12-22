import {
  DecisionKind,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  workLabelsOf,
  type Action,
} from "@eskais/app-sdk"
import { LeaseStatus, PollStatus, type LeaseContext } from "@eskais/app-sdk/live"
import { useAction, useDataLayer, useLabels, useLocalized, useText } from "@eskais/app-sdk/react"
import { useCooldown, useLease, usePollUntil } from "@eskais/app-sdk/live/react"
import { MailIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import type { Order } from "./schemas"

const leaseFor = 15_000
const reminderEvery = 30_000
const deliveryTakes = 2_500

type Reminder = { sentAt: number; nextAvailableAt: number }

const sentAt = new Map<number, number>()

/** Emails the customer a reminder of the unpaid order: the next one waits 30 seconds. */
export function sendReminder(id: number): Reminder {
  const now = Date.now()
  sentAt.set(id, now)
  return { sentAt: now, nextAvailableAt: now + reminderEvery }
}

const delivered = (id: number) => Promise.resolve({ delivered: Date.now() - (sentAt.get(id) ?? 0) >= deliveryTakes })

type Lock = { token: string; expiresAt: number }

const lockKey = (id: number) => `eskais-demo:order-lock:${String(id)}`

function readLock(id: number): Lock | undefined {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(lockKey(id)) ?? "null")
    if (typeof stored !== "object" || stored === null || !("token" in stored) || !("expiresAt" in stored)) return
    const { token, expiresAt } = stored
    return typeof token === "string" && typeof expiresAt === "number" ? { token, expiresAt } : undefined
  } catch {
    return undefined
  }
}

function writeLock(id: number, lock: Lock) {
  try {
    localStorage.setItem(lockKey(id), JSON.stringify(lock))
    return true
  } catch {
    return false
  }
}

function claim(id: number, context: LeaseContext) {
  const held = readLock(id)
  if (held && held.expiresAt > Date.now() && held.token !== context.token)
    return Promise.reject(
      new ServiceFailure(serviceError(ServiceErrorKind.conflict, "Someone else holds the order.", { status: 409 })),
    )
  const lock = {
    token: context.token ?? crypto.randomUUID(),
    expiresAt: Date.now() + leaseFor,
  }
  writeLock(id, lock)
  return Promise.resolve(lock)
}

function release(id: number, context: LeaseContext) {
  try {
    if (readLock(id)?.token === context.token) localStorage.removeItem(lockKey(id))
  } catch {
    return
  }
}

function OrderLease({ order }: { order: Order }) {
  const text = useText()
  const lease = useLease({
    key: order.id,
    every: leaseFor / 3,
    start: (context) => claim(order.id, context),
    heartbeat: (context) => claim(order.id, context),
    end: (context) => release(order.id, context),
  })
  const held = lease.status === LeaseStatus.held || lease.status === LeaseStatus.renewing
  const refused = lease.status === LeaseStatus.failed || lease.status === LeaseStatus.lost
  return (
    <div className="flex flex-col items-start gap-inline">
      <StatusPill dot tone={held ? Tone.success : refused ? Tone.warning : Tone.neutral}>
        {held ? text("demo.order.handling") : refused ? text("demo.order.taken") : text("demo.order.claiming")}
      </StatusPill>
      {refused ? (
        <Button variant="outline" size="sm" onClick={lease.acquire}>
          {text("demo.order.claim")}
        </Button>
      ) : null}
    </div>
  )
}

type ReminderProps = { order: Order; remind: Action<Order, void, Reminder> }

function OrderReminder({ order, remind: given }: ReminderProps) {
  const text = useText()
  const { localeCode } = useDataLayer()
  const action = useLocalized(given)
  const work = useLabels(workLabelsOf)
  const remind = useAction(action, { on: order })
  const cooldown = useCooldown(remind.result?.nextAvailableAt)
  const sent = remind.result?.sentAt
  const delivery = usePollUntil(
    () => delivered(order.id),
    (status) => status.delivered,
    { enabled: sent !== undefined, key: sent, interval: 500, timeout: 10_000 },
  )
  const waiting = !cooldown.ready && cooldown.remainingMs !== undefined
  const refused = remind.decision.kind === DecisionKind.allowed ? undefined : remind.decision.reason
  const note =
    sent === undefined
      ? undefined
      : delivery.status === PollStatus.done
        ? text("demo.order.delivered")
        : text("demo.order.sending")
  return (
    <div className="flex flex-col items-start gap-inline">
      <Button
        variant="outline"
        size="sm"
        disabled={waiting || remind.isPending || refused !== undefined}
        focusableWhenDisabled
        tooltip={refused}
        onClick={() => void remind.run()}
      >
        <MailIcon />
        {waiting ? work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000), localeCode) : action.label}
      </Button>
      {note === undefined ? null : (
        <p aria-live="polite" className="text-body-sm text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  )
}

/** The order page's side column: who's handling it, and the reminder with its cooldown and delivery. */
export function OrderAside({ order, remind }: ReminderProps) {
  const text = useText()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text("demo.order.followUp")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-items">
        <OrderLease order={order} />
        <OrderReminder order={order} remind={remind} />
      </CardContent>
    </Card>
  )
}
