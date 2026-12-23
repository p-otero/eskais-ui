"use client"

import { DurationUnit, HttpMethod } from "@eskais/app-sdk"
import { workLabelsOf } from "@eskais/app-sdk"
import { Granularity, LeaseStatus, PollStatus, type LeaseContext } from "@eskais/app-sdk/live"
import {
  useAction,
  useDataLayer,
  useFormat,
  useLabels,
  usePermission,
  useResourceMutations,
} from "@eskais/app-sdk/react"
import { useCooldown, useLease, useNow, usePollUntil } from "@eskais/app-sdk/live/react"
import { MailIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { z } from "zod"

import { Button } from "@/components/ui/button"
import { Link } from "@/components/ui/link"
import { NativeSelect } from "@/components/ui/native-select"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceStatus } from "@/components/ui/resource-status"
import { StatusPill } from "@/components/ui/status-pill"
import { Tone } from "@/lib/tone"

import { callJson } from "./http"
import { Permission } from "./permissions"
import type { orderAssignee, orderWorkflow, remindOrder } from "./resources"
import { orderStatus, type Order } from "./schemas"
import { teamOptions } from "./team"

const grant = z.object({ token: z.string(), expiresAt: z.number() })

const leaseCall = (method: HttpMethod, id: number, context: LeaseContext, keepalive = false) =>
  callJson(method === HttpMethod.delete ? z.undefined() : grant, `/api/order-leases/${String(id)}`, {
    method,
    signal: context.signal,
    keepalive,
    headers: context.token === undefined ? {} : { "x-lease-token": context.token },
  })

function OrderLease({ order }: { order: Order }) {
  const t = useTranslations("app.order")
  const lease = useLease({
    key: order.id,
    start: (context) => leaseCall(HttpMethod.post, order.id, context),
    heartbeat: (context) => leaseCall(HttpMethod.patch, order.id, context),
    end: async (context) => {
      await leaseCall(HttpMethod.delete, order.id, context, context.unloading)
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

const reminderDelivery = (id: number, signal: AbortSignal) =>
  callJson(z.object({ delivered: z.boolean() }), `/api/order-reminders/${String(id)}`, { signal })

function OrderReminder({ order, action }: { order: Order; action: typeof remindOrder }) {
  const t = useTranslations("app.order")
  const { localeCode } = useDataLayer()
  const work = useLabels(workLabelsOf)
  const remind = useAction(action, { on: order })
  const cooldown = useCooldown(remind.result?.nextAvailableAt ?? remind.error?.retryAt)
  const sentAt = remind.result?.sentAt
  const delivery = usePollUntil(
    ({ signal }) => reminderDelivery(order.id, signal),
    (status) => status.delivered,
    { enabled: sentAt !== undefined, key: sentAt, interval: 1000, timeout: 30_000 },
  )
  const waiting = !cooldown.ready && cooldown.remainingMs !== undefined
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
      <Button variant="outline" size="sm" {...remind.props} disabled={remind.props.disabled || !cooldown.ready}>
        <MailIcon />
        {waiting ? work.availableIn(Math.ceil((cooldown.remainingMs ?? 0) / 1000), localeCode) : t("remind")}
      </Button>
      {note === undefined ? null : (
        <p aria-live="polite" className="text-body-sm text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  )
}

const shippingWindow = 48 * 3_600_000

function OrderShipBy({ order }: { order: Order }) {
  const t = useTranslations("app.order")
  const fmt = useFormat()
  const now = useNow(Granularity.minute)
  const dueAt = Date.parse(order.placedAt) + shippingWindow
  const open = order.status === orderStatus.values.pending || order.status === orderStatus.values.paid
  if (!open || now === undefined) return null
  const left = dueAt - now
  const span = fmt.duration(left, { smallestUnit: DurationUnit.minute })
  return (
    <time data-slot="order-ship-by" dateTime={new Date(dueAt).toISOString()} title={fmt.dateTime(dueAt)}>
      <StatusPill dot tone={left < 0 ? Tone.destructive : Tone.neutral}>
        {left < 0 ? t("shippingOverdue", { span }) : t("shipWithin", { span })}
      </StatusPill>
    </time>
  )
}

function OrderLinesLink({ path }: { path: string }) {
  const t = useTranslations("app.order")
  const { router } = useDataLayer()
  return (
    <Link href={router?.href(path) ?? path} onNavigate={() => router?.navigate(path)}>
      {t("allLines")}
    </Link>
  )
}

// Spec: anyone who can write takes an order with "Assign to me"; a manager hands it to someone else or to nobody.
function OrderAssigneeField({ order, assignee }: { order: Order; assignee: typeof orderAssignee }) {
  const t = useTranslations("app.order")
  const { locale } = useDataLayer()
  const mutations = useResourceMutations(assignee.resource())
  const reassign = usePermission(Permission.ordersReassign)
  return (
    <div data-slot="order-assignee" className="flex flex-col items-start gap-inline">
      <NativeSelect
        aria-label={t("assignee")}
        options={assignee.fieldOptions(teamOptions, locale)}
        value={String(order.assigneeId ?? "")}
        disabled={!reassign}
        onValueChange={(raw) =>
          void mutations.update(order.id, { assigneeId: assignee.value(raw) }).catch(() => undefined)
        }
      />
      <ResourceActionButton action={assignee.assignToMe} on={order} />
    </div>
  )
}

type OrderAsideProps = {
  order: Order
  linesPath: string
  workflow: typeof orderWorkflow
  assignee: typeof orderAssignee
  remind: typeof remindOrder
}

export function OrderAside({ order, linesPath, workflow, assignee, remind }: OrderAsideProps) {
  return (
    <div className="flex flex-col gap-group">
      <ResourceStatus workflow={workflow} row={order} />
      <OrderAssigneeField order={order} assignee={assignee} />
      <OrderShipBy order={order} />
      <OrderLease order={order} />
      <OrderReminder order={order} action={remind} />
      <OrderLinesLink path={linesPath} />
    </div>
  )
}
