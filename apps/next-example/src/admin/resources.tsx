import {
  ActionScope,
  ActionTargetKind,
  Align,
  ColumnKind,
  defineAction,
  defineResource,
  FilterKind,
  MobileSlot,
  ResourceAction,
  belongsTo,
  hasMany,
  msg,
  restService,
  RowsMode,
  SortDirection,
  type ActionTarget,
} from "@eskais/app-sdk"
import { GlobeIcon, PackageIcon, UsersIcon } from "lucide-react"

import { Tone } from "@/lib/tone"

import {
  country,
  customer,
  CustomerStatus,
  order,
  orderLine,
  OrderStatus,
  product,
  type Country,
  type Customer,
  type Order,
  type OrderLine,
  type Product,
} from "./schemas"

// Spec: the definitions load on the server (pages, metadata, route handlers) and in the browser. Their services call
// the route handlers in `app/api`; on the server, `navPage` and `resourceHandler` use the backend in `backend.ts`.
export const countries = defineResource<Country>()({
  key: "countries",
  icon: GlobeIcon,
  schema: country,
  service: restService<Country, number>("/api/countries", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get,
  staleTime: 60 * 60_000,
})

export const customers = defineResource<Customer>()({
  key: "customers",
  icon: UsersIcon,
  schema: customer,
  service: restService<Customer, number>("/api/customers", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.email,
  relations: {
    country: belongsTo(() => countries, { key: "countryId" }),
    orders: hasMany("orders", { foreignKey: "customerId" }),
  },
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "country.name", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive },
    },
    { key: "createdAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [{ key: "name" }, { key: "email" }, { key: "country" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.select }, { key: "country" }],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [blockCustomer],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: msg("customers.blockFirst") }
      : true,
})

export const products = defineResource<Product>()({
  key: "products",
  schema: product,
  service: restService<Product, number>("/api/products", { batch: true }),
  title: (row) => row.name,
  columns: [{ key: "name" }, { key: "price", as: ColumnKind.currency, align: Align.end }],
})

export const orderLines = defineResource<OrderLine>()({
  key: "order-lines",
  schema: orderLine,
  service: restService<OrderLine, number>("/api/order-lines", { batch: true }),
  title: (row) => `#${String(row.id)}`,
  relations: { product: belongsTo(() => products, { key: "productId" }) },
  columns: [{ key: "product" }, { key: "product.price" }, { key: "quantity", align: Align.end }],
})

export const orders = defineResource<Order>()({
  key: "orders",
  icon: PackageIcon,
  schema: order,
  service: restService<Order, number>("/api/orders", { batch: true }),
  title: (row) => row.number,
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }),
  },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "customer", mobile: MobileSlot.description },
    { key: "customer.country.name" },
    { key: "total", as: ColumnKind.currency, align: Align.end, sortable: true, mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [OrderStatus.pending]: Tone.warning,
        [OrderStatus.paid]: Tone.info,
        [OrderStatus.shipped]: Tone.success,
        [OrderStatus.cancelled]: Tone.neutral,
      },
    },
    { key: "placedAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  filters: [{ key: "status", as: FilterKind.multiSelect }, { key: "customer" }],
  fields: [
    { key: "number" },
    { key: "customer" },
    { key: "total" },
    { key: "status" },
    { key: "placedAt" },
    { key: "lines" },
  ],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  actions: (): readonly unknown[] => [cancelOrder],
})

const signal = () => new AbortController().signal

function customerIds(target: ActionTarget<Customer>) {
  if (target.kind === ActionTargetKind.row) return [target.row.id]
  if (target.kind === ActionTargetKind.rows) return target.rows.map((row) => row.id)
  return []
}

const setStatus = (status: Customer["status"]) => async (target: ActionTarget<Customer>) => {
  await Promise.all(customerIds(target).map((id) => customers.service.update(id, { status }, { signal: signal() })))
}

export const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: msg("customers.blockTitle"),
    description: msg("customers.blockDescription"),
  },
  can: (row) =>
    row?.status === CustomerStatus.blocked ? { allowed: false, reason: msg("customers.alreadyBlocked") } : true,
  run: setStatus(CustomerStatus.blocked),
  optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
  undo: setStatus(CustomerStatus.active),
  invalidates: [orders],
  success: msg("customers.blocked"),
})

export const cancelOrder = defineAction<Order>({
  id: "orders.cancel",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: msg("orders.cancelTitle"),
    description: msg("orders.cancelDescription"),
  },
  can: (row) =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPending") } : true,
  run: async (target) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(
      rows.map((row) => orders.service.update(row.id, { status: OrderStatus.cancelled }, { signal: signal() })),
    )
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.cancelled }),
  success: msg("orders.cancelled"),
})
