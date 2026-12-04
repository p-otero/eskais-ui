"use client"

import { ActionTargetKind, LeaseStatus, PollStatus, type LeaseContext } from "@eskais/app-sdk"
import { useAction, useCooldown, useDataLayer, useLease, usePollUntil } from "@eskais/app-sdk/react"
import { MailIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { useMemo } from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import { callJson } from "./http"
import { remindOrder, reminderDelivery } from "./reminders"
import type { Order } from "./schemas"

const grant = z.object({ token: z.string(), expiresAt: z.number() })

const leaseCall = (method: string, id: number, context: LeaseContext, keepalive = false) =>
  callJson(method === "DELETE" ? z.undefined() : grant, `/api/order-leases/${String(id)}`, {
    method,
    signal: context.signal,
    keepalive,
    headers: context.token === undefined ? {} : { "x-lease-token": context.token },
  })

function OrderLease({ order }: { order: Order }) {
  const t = useTranslations("app.order")
  const lease = useLease({
    key: order.id,
    start: (context) => leaseCall("POST", order.id, context),
    heartbeat: (context) => leaseCall("PATCH", order.id, context),
    end: async (context) => {
      await leaseCall("DELETE", order.id, context, context.unloading)
    },
  })
  const held = lease.status === LeaseStatus.held || lease.status === LeaseStatus.renewing
  const refused = lease.status === LeaseStatus.failed || lease.status === LeaseStatus.lost
  return (
    <div data-slot="order-lease" className="flex flex-col items-start gap-inline">
      <StatusPill dot tone={held ? Tone.success : refused ? Tone.warning : Tone.neutral}>
        {held ? t("handling") : refused ? t("taken") : t("claiming")}
      </StatusPill>
      {refused ? (
        <Button variant="outline" size="sm" onClick={lease.acquire}>
          {t("claim")}
        </Button>
      ) : null}
    </div>
  )
}

function OrderReminder({ order }: { order: Order }) {
  const t = useTranslations("app.order")
  const { labels, locale } = useDataLayer()
  const target = useMemo(() => ({ kind: ActionTargetKind.row, row: order }), [order])
  const remind = useAction(remindOrder, target)
  const cooldown = useCooldown(remind.result?.nextAvailableAt ?? remind.error?.retryAt)
  const sentAt = remind.result?.sentAt
  const delivery = usePollUntil(
    ({ signal }) => reminderDelivery(order.id, signal),
    (status) => status.delivered,
    { enabled: sentAt !== undefined, key: sentAt, interval: 1000, timeout: 30_000 },
  )
  const waiting = !cooldown.ready && cooldown.remainingMs !== undefined
  const refused = remind.allowed === true ? undefined : remind.allowed.reason
  const failure = remind.error && !waiting ? remind.errorText : undefined
  const note =
    delivery.status === PollStatus.done
      ? t("delivered")
      : delivery.status === PollStatus.error
        ? delivery.errorText
        : sentAt === undefined
          ? failure
          : t("sending")
  return (
    <div data-slot="order-reminder" className="flex flex-col items-start gap-inline">
      <Button
        variant="outline"
        size="sm"
        disabled={!cooldown.ready || remind.pending || refused !== undefined}
        focusableWhenDisabled
        tooltip={refused}
        onClick={() => void remind.run().catch(() => undefined)}
      >
        <MailIcon />
        {waiting ? labels.work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000), locale) : t("remind")}
      </Button>
      {note === undefined ? null : (
        <p aria-live="polite" className="text-body-sm text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  )
}

/** The order page's side column: who's handling it, and its invoice reminder. */
export function OrderAside({ order }: { order: Order }) {
  return (
    <div className="flex flex-col gap-group">
      <OrderLease order={order} />
      <OrderReminder order={order} />
    </div>
  )
}
