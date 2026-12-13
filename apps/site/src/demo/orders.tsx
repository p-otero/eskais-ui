import {
  ActionScope,
  ActionTargetKind,
  Align,
  belongsTo,
  ColumnKind,
  defineAction,
  defineBulkAction,
  defineResource,
  FilterKind,
  Idempotency,
  MobileSlot,
  msg,
  SortDirection,
  std,
  type ActionTarget,
  type CallContext,
  type Resource,
  type TextRefusal,
} from "@eskais/app-sdk"
import { PackageIcon } from "lucide-react"

import { Tone } from "@/lib/tone"

import { customers } from "./customers"
import { exportOrders } from "./jobs"
import { OrderAside } from "./order-aside"
import { orderEditScreen } from "./order-edit"
import { Op } from "./permissions"
import { order, OrderStatus, type Order } from "./schemas"
import { orderService } from "./services"

export const orderTones = {
  [OrderStatus.pending]: Tone.warning,
  [OrderStatus.paid]: Tone.info,
  [OrderStatus.shipped]: Tone.success,
  [OrderStatus.cancelled]: Tone.neutral,
}

export const orders = defineResource<Order>()({
  key: "orders",
  icon: PackageIcon,
  schema: order,
  service: orderService,
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  title: (row) => row.number,
  relations: { customer: belongsTo(() => customers, { key: "customerId" }) },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "customer", mobile: MobileSlot.description },
    { key: "customer.country.name" },
    {
      key: "total",
      as: ColumnKind.currency,
      align: Align.end,
      sortable: true,
      mobile: MobileSlot.meta,
    },
    {
      key: "status",
      as: ColumnKind.status,
      tones: orderTones,
    },
    { key: "placedAt", as: ColumnKind.relativeTime, sortable: true, mobile: MobileSlot.description },
  ],
  filters: [{ key: "status", as: FilterKind.multiSelect }, { key: "customer" }],
  fields: [
    { key: "customer", colSpan: 2 },
    { key: "number" },
    { key: "status" },
    { key: "total" },
    { key: "placedAt" },
  ],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  audit: { updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [markOrderPaid, approveOrder, cancelOrder, exportSelectedOrders],
  detail: { primary: "orders.markPaid", aside: (row) => <OrderAside order={row} /> },
  routes: { edit: orderEditScreen((): Resource<Order, number> => orders) },
  refresh: { onFocus: true, staleTime: 10_000 },
})

function rowsOf(target: ActionTarget<Order>): readonly Order[] {
  if (target.kind === ActionTargetKind.row) return [target.row]
  if (target.kind === ActionTargetKind.rows) return target.rows
  return []
}

const setStatus = (status: Order["status"]) => async (target: ActionTarget<Order>, context: CallContext) => {
  await Promise.all(rowsOf(target).map((row) => orderService.update(row.id, { status }, context)))
}

const onlyPending =
  (reason: string) =>
  (row?: Order): true | TextRefusal =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg(reason) } : true

/** A bank transfer arrived: the order shows as paid at once, and goes back if the server says no. */
export const markOrderPaid = defineAction<Order>({
  id: "orders.markPaid",
  resource: orders,
  requires: Op.write,
  scope: [ActionScope.row, ActionScope.bulk],
  can: onlyPending("demo.orders.onlyPendingPayment"),
  run: (target, _input, context) => setStatus(OrderStatus.paid)(target, context),
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  success: msg("demo.orders.markedPaid"),
})

export const approveOrder = defineAction<Order>({
  id: "orders.approve",
  resource: orders,
  scope: ActionScope.row,
  requires: Op.approve,
  confirm: {
    title: msg("demo.orders.approveTitle"),
    description: msg("demo.orders.approveDescription"),
  },
  can: onlyPending("demo.orders.onlyPendingApproval"),
  run: (target, _input, context) => setStatus(OrderStatus.paid)(target, context),
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  success: msg("demo.orders.approved"),
})

export const cancelOrder = defineBulkAction<Order>({
  id: "orders.cancel",
  resource: orders,
  requires: Op.write,
  idempotency: Idempotency.idempotent,
  confirm: {
    tone: Tone.destructive,
    title: msg("demo.orders.cancelTitle"),
    description: msg("demo.orders.cancelDescription"),
  },
  can: onlyPending("demo.orders.onlyPending"),
  each: (row, _input, context) => orderService.update(row.id, { status: OrderStatus.cancelled }, context),
  optimistic: (row) => ({ ...row, status: OrderStatus.cancelled }),
  success: msg("demo.orders.cancelled"),
})

/** Exports the selected orders as a background job, which the shell's jobs menu follows. */
export const exportSelectedOrders = defineAction<Order>({
  id: "orders.export",
  label: msg(std.export),
  resource: orders,
  scope: ActionScope.bulk,
  requires: Op.read,
  run: (target, _input, context) => exportOrders.start({ ids: rowsOf(target).map((row) => row.id) }, context),
  success: msg("demo.orders.exportStarted"),
})
