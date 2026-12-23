import { ActionTargetKind, defineAction, defineApp } from "@eskais/app-sdk"

import { exportOrders, refundOrder, type Me, type Order } from "../shared/api"

export const refund = defineAction<Order, undefined, Order>({
  id: "orders.refund",
  label: "Refund",
  confirm: { tone: "destructive", title: "Refund this order?" },
  can: (order) =>
    order === undefined || order.can.refund.allowed || { allowed: false, reason: order.can.refund.reason ?? "" },
  run: (target) =>
    target.kind === ActionTargetKind.row ? refundOrder(target.row.id) : Promise.reject(new Error("one order")),
})

export const exportAll = defineAction<undefined, undefined, Blob>({
  id: "orders.export",
  label: "Export",
  requires: "orders.export",
  run: () => exportOrders(),
})

export const app = defineApp({ actions: [refund, exportAll], permissions: (user: Me) => user.permissions })
