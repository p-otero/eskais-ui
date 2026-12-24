export const ordersCode = `import { defineResource, restService } from "@eskais/app-sdk"

import {
  choice, money, number, relation, text,
} from "@/components/ui/fields"
import { customers } from "./customers"
import { orderStatus, Permission } from "./values"

export const orders = defineResource("orders", {
  service: restService("/api/orders"),
  title: (order) => order.number,
  fields: {
    id: number(),
    number: text({ label: "Number", required: true }),
    customer: relation(() => customers, {
      label: "Customer", show: "name", input: "customerId",
      filter: true,
    }),
    status: choice(orderStatus, { label: "Status" }),
    total: money({ label: "Total", sortable: true }),
  },
  can: {
    update: ({ has }) => has(Permission.sell),
    remove: ({ has }) => has(Permission.sell),
  },
})`

export const valuesCode = `import { defineValues } from "@eskais/app-sdk"

// The names your backend sends in GET /me
export const Permission = { sell: "orders.write" } as const

export const orderStatus = defineValues({
  open: { label: "Open", tone: "info" },
  paid: { label: "Paid", tone: "success" },
})`

export const actionsCode = `import { defineBulkAction } from "@eskais/app-sdk"

import { orders } from "./orders"
import { orderStatus, Permission } from "./values"

export const markPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  can: ({ has, row }) =>
    has(Permission.sell) &&
    (row?.status !== orderStatus.values.paid || {
      allowed: false,
      reason: "It's paid already.",
    }),
  batch: (rows, _input, context) =>
    api.markPaid(rows.map((order) => order.id), context),
  // Shows at once, and goes back if the server refuses
  optimistic: (order) => ({
    ...order,
    status: orderStatus.values.paid,
  }),
  success: "Marked as paid",
})`

export const appCode = `import {
  defineApp, defineNav, MoneyUnits, navItem,
} from "@eskais/app-sdk"

import { RelatedList } from "@/components/ui/resource-related-list"
import { ResourcePage } from "@/components/ui/resource-page"
import { markPaid } from "./actions"
import { customers } from "./customers"
import { orders } from "./orders"
import { Permission } from "./values"

export const app = defineApp({
  resources: [customers, orders],
  permissions: Permission,
  me: () => api.me(),
  money: { currency: "EUR", units: MoneyUnits.minor },
})

export const nav = defineNav({
  items: [navItem(orders), navItem(customers)],
})

export const OrdersPage = () => (
  <ResourcePage resource={orders} bulkActions={[markPaid]} />
)

// On a customer's page: their latest orders, each a link
export const LatestOrders = ({ id }: { id: number }) => (
  <RelatedList
    resource={orders}
    title="Latest orders"
    filter={{ customerId: id }}
    size={5}
  />
)`
