import {
  Align,
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  Filter,
  Idempotency,
  MobileSlot,
  msg,
  PendingError,
  resolveText,
  SortDirection,
  std,
  type CallContext,
  type CanAnswer,
  type Resource,
} from "@eskais/app-sdk"
import { PackageIcon } from "lucide-react"
import { z } from "zod"

import { choice, datetime, money, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { customers } from "./customers"
import { exportOrders } from "./jobs"
import { OrderAside, sendReminder } from "./order-aside"
import { orderEditScreen } from "./order-edit"
import { approvalLimit, both, Permission, readOnly, writes } from "./permissions"
import { orderStatus, type Order } from "./schemas"
import { customerCountry, orderService } from "./services"

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: orderService,
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", sortable: true, column: { mobile: MobileSlot.title } }),
    customerId: relation(() => customers, {
      label: "Customer",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.description },
      form: { colSpan: 2 },
    }),
    total: money({
      label: "Total",
      required: true,
      min: 0,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    status: choice(orderStatus, { label: "Status", required: true, filter: Filter.multiple }),
    placedAt: datetime({
      label: "Placed",
      required: true,
      relative: true,
      sortable: true,
      column: { mobile: MobileSlot.description },
    }),
    country: text({ label: "Country", nullable: true, computed: true }),
    updatedAt: data(z.iso.datetime()),
  },
  computed: { country: ({ customerId }) => customerCountry(customerId) ?? null },
  can: { create: writes, update: writes, remove: writes, import: writes },
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  icon: PackageIcon,
  audit: { updatedAt: "updatedAt" },
  actions: () => [markOrderPaid, approveOrder, cancelOrder, exportSelectedOrders],
  detail: { aside: (row) => <OrderAside order={row} remind={remindOrder} /> },
  routes: { edit: orderEditScreen((): Resource<Order, number> => orders) },
  refresh: { onFocus: true, staleTime: 10_000 },
})

const setStatus = (status: Order["status"]) => (rows: readonly Order[], context: CallContext) =>
  Promise.all(rows.map((row) => orderService.update(row.id, { status }, context)))

const onlyPending = (row: Order | undefined, reason: string): CanAnswer =>
  row?.status === orderStatus.values.pending || { allowed: false, reason: msg(reason) }

/** A bank transfer arrived: the order shows as paid at once, and goes back if the server says no. */
export const markOrderPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  can: (context) => both(writes(context), () => onlyPending(context.row, "demo.orders.onlyPendingPayment")),
  batch: async (rows, _input, context) => {
    await setStatus(orderStatus.values.paid)(rows, context)
  },
  optimistic: (row) => ({ ...row, status: orderStatus.values.paid }),
  success: msg("demo.orders.markedPaid"),
})

/**
 * A manager approves orders up to the limit, an administrator any. Spec: the backend takes a larger one from a manager
 * and answers 202 until an administrator decides, which this in-browser stand-in does by throwing `PendingError`.
 */
export const approveOrder = defineAction(orders, {
  id: "orders.approve",
  label: "Approve",
  confirm: {
    title: msg("demo.orders.approveTitle"),
    description: msg("demo.orders.approveDescription"),
  },
  can: ({ has, row }) =>
    both(has(Permission.approveOrders) || readOnly, () => onlyPending(row, "demo.orders.onlyPendingApproval")),
  run: async (row, _input, context) => {
    if (row.total > approvalLimit && context.session?.has(Permission.approveAnyTotal) !== true)
      throw new PendingError(resolveText(msg("demo.permissions.overLimit", { limit: approvalLimit })))
    await setStatus(orderStatus.values.paid)([row], context)
  },
  success: msg("demo.orders.approved"),
})

export const cancelOrder = defineBulkAction(orders, {
  id: "orders.cancel",
  label: "Cancel order",
  idempotency: Idempotency.idempotent,
  confirm: {
    tone: Tone.destructive,
    title: msg("demo.orders.cancelTitle"),
    description: msg("demo.orders.cancelDescription"),
  },
  can: (context) => both(writes(context), () => onlyPending(context.row, "demo.orders.onlyPending")),
  each: (row, _input, context) => orderService.update(row.id, { status: orderStatus.values.cancelled }, context),
  optimistic: (row) => ({ ...row, status: orderStatus.values.cancelled }),
  success: msg("demo.orders.cancelled"),
})

/** Exports the selected orders as a background job, which the shell's jobs menu follows. */
export const exportSelectedOrders = defineBulkAction(orders, {
  id: "orders.export",
  label: msg(std.export),
  batch: async (rows, _input, context) => {
    await exportOrders.start({ ids: rows.map((row) => row.id) }, context)
  },
  success: msg("demo.orders.exportStarted"),
})

/** Emails the customer a reminder of the unpaid order: once every 30 seconds per order. */
export const remindOrder = defineAction<Order, void, { sentAt: number; nextAvailableAt: number }>(orders, {
  id: "orders.remind",
  label: "Send payment reminder",
  can: (context) => both(writes(context), () => onlyPending(context.row, "demo.orders.onlyPendingReminder")),
  run: (row) => Promise.resolve(sendReminder(row.id)),
})
