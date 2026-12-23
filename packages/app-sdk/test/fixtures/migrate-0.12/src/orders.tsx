import {
  ActionTargetKind,
  AppActionRefusedError,
  createSession,
  defineAction,
  defineResource,
  firstRefusal,
  memoryService,
  refusalReason,
  refuse,
  toAllowed,
  unavailableError,
  type Allowed,
  type ResourceService,
} from "@eskais/app-sdk"
import { useAction, useActionForm } from "@eskais/app-sdk/react"
import { z } from "zod"

type Order = { id: number; status: string; total: number }

export const orders = defineResource<Order>()({
  key: "orders",
  service: memoryService<Order, number>(z.object({ id: z.number(), status: z.string(), total: z.number() })),
})

export const refund = defineAction<Order>({
  id: "orders.refund",
  label: "Refund",
  resource: orders,
  can: (order) => order?.status === "paid" || refuse("Only paid orders are refunded."),
  run: () => Promise.resolve(),
})

const session = createSession({ user: { id: 1 }, can: () => true })

export function refundable(order: Order): Allowed {
  const own = refund.check({ kind: ActionTargetKind.row, row: order }, { session })
  return firstRefusal(own, toAllowed(order.total < 500, "Over 500 needs a manager."))
}

export function canRefund(order: Order): boolean {
  return refund.check({ kind: ActionTargetKind.row, row: order }, { session }) === true
}

export function refundReason(order: Order): string | undefined {
  return refusalReason(refundable(order))
}

export function assertRefundable(order: Order) {
  const allowed = refundable(order)
  if (allowed !== true) throw unavailableError(refund.id, allowed.reason)
}

export function whyNot(error: unknown): string | undefined {
  if (!(error instanceof AppActionRefusedError)) return undefined
  return error.kind === "unavailable" ? error.reason : error.refusal.reason
}

export function toastText(error: unknown): string | undefined {
  return error instanceof AppActionRefusedError ? (error.reason ?? error.text) : undefined
}

export function RefundButton({ order }: { order: Order }) {
  const state = useAction(refund, { kind: ActionTargetKind.row, row: order })
  return (
    <button
      type="button"
      disabled={state.allowed !== true}
      title={refusalReason(state.allowed)}
      onClick={() => void state.submit()}
    >
      Refund
    </button>
  )
}

export function RefundForm({ order }: { order: Order }) {
  const form = useActionForm(refund, { kind: ActionTargetKind.row, row: order }, { onSuccess: () => undefined })
  return (
    <button {...form.props} onClick={() => void form.submit({})}>
      Refund
    </button>
  )
}

export function refundFromScript(order: Order) {
  return refund.execute({ kind: ActionTargetKind.row, row: order }, undefined)
}

export function settleFromScript(service: ResourceService<Order, number>) {
  return service.update(1, { status: "settled" }, { signal: new AbortController().signal })
}
