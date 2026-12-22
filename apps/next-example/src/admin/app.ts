import { defineApp, MoneyUnits } from "@eskais/app-sdk"

import { callJson } from "./http"
import { Permission, user } from "./permissions"
import { purchaseOrders } from "./purchase-orders"
import {
  countries,
  customers,
  orderLines,
  orders,
  products,
  refundOrder,
  remindOrder,
  simulateConcurrentEdit,
} from "./resources"
import { team } from "./team"

// Spec: one app for the server and the browser. The server acts as the signed-in person with `app.as(user)`, and the
// layout hands the same user, with the permissions `GET /api/me` sends, to `<DataLayer app={app} user={user}>`, so both
// decide alike. The backend decides every call again.
export const app = defineApp({
  resources: [countries, customers, products, orderLines, orders, purchaseOrders, team],
  money: { currency: "EUR", units: MoneyUnits.major },
  actions: [refundOrder, remindOrder, simulateConcurrentEdit],
  permissions: Permission,
  me: () => callJson(user, "/api/me", { signal: new AbortController().signal }),
})
