import {
  ActionTargetKind,
  defineAction,
  LeaseStatus,
  msg,
  PollStatus,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  type LeaseContext,
} from "@eskais/app-sdk"
import { useAction, useCooldown, useDataLayer, useLease, usePollUntil } from "@eskais/app-sdk/react"
import { MailIcon } from "lucide-react"
import { useMemo } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import { Op } from "./permissions"
import { OrderStatus, type Order } from "./schemas"
import { useText } from "./use-text"

const leaseFor = 15_000
const reminderEvery = 30_000
const deliveryTakes = 2_500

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

const sentAt = new Map<number, number>()

/** Emails the customer a reminder of the unpaid order: once every 30 seconds per order. */
export const remindOrder = defineAction<Order, void, { sentAt: number; nextAvailableAt: number }>({
  id: "orders.remind",
  label: msg("demo.orders.remind"),
  requires: Op.write,
  can: (row) =>
    row && row.status !== OrderStatus.pending
      ? { allowed: false, reason: msg("demo.orders.onlyPendingReminder") }
      : true,
  run: (target) => {
    if (target.kind !== ActionTargetKind.row)
      throw new ServiceFailure(serviceError(ServiceErrorKind.validation, "One order at a time."))
    const now = Date.now()
    sentAt.set(target.row.id, now)
    return Promise.resolve({
      sentAt: now,
      nextAvailableAt: now + reminderEvery,
    })
  },
  feedback: {},
})

const delivered = (id: number) =>
  Promise.resolve({
    delivered: Date.now() - (sentAt.get(id) ?? 0) >= deliveryTakes,
  })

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

function OrderReminder({ order }: { order: Order }) {
  const text = useText()
  const { labels, localeCode } = useDataLayer()
  const target = useMemo(() => ({ kind: ActionTargetKind.row, row: order }), [order])
  const remind = useAction(remindOrder, target)
  const cooldown = useCooldown(remind.result?.nextAvailableAt)
  const sent = remind.result?.sentAt
  const delivery = usePollUntil(
    () => delivered(order.id),
    (status) => status.delivered,
    { enabled: sent !== undefined, key: sent, interval: 500, timeout: 10_000 },
  )
  const waiting = !cooldown.ready && cooldown.remainingMs !== undefined
  const refused = remind.allowed === true ? undefined : remind.allowed.reason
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
        onClick={() => void remind.run().catch(() => undefined)}
      >
        <MailIcon />
        {waiting
          ? labels.work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000), localeCode)
          : text("demo.orders.remind")}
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
export function OrderAside({ order }: { order: Order }) {
  const text = useText()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text("demo.order.followUp")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-items">
        <OrderLease order={order} />
        <OrderReminder order={order} />
      </CardContent>
    </Card>
  )
}
