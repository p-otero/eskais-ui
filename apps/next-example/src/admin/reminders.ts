import { ActionTargetKind, appError, defineAction, ErrorReason, msg, ServiceFailure } from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"
import { Op } from "./permissions"
import { OrderStatus, type Order } from "./schemas"

const sent = z.object({ sentAt: z.number(), nextAvailableAt: z.number() })
export type Reminder = z.infer<typeof sent>

/**
 * Emails the customer a reminder of an unpaid invoice. The server allows one a minute per order and answers sooner
 * calls with `429` and `Retry-After`, which the error's `retryAt` carries to the button's cooldown.
 */
export const remindOrder = defineAction<Order, void, Reminder>({
  id: "orders.remind",
  label: msg("orders.remind"),
  requires: Op.write,
  can: (row) =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPendingReminder") } : true,
  run: (target, _input, { signal }) => {
    if (target.kind !== ActionTargetKind.row) throw new ServiceFailure(appError(ErrorReason.validation))
    return callJson(sent, `/api/order-reminders/${String(target.row.id)}`, { method: "POST", signal })
  },
})

export const reminderDelivery = (id: number, signal: AbortSignal) =>
  callJson(z.object({ delivered: z.boolean() }), `/api/order-reminders/${String(id)}`, { signal })
