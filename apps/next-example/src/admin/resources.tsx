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
  label: { one: "País", other: "Países" },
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
  label: { one: "Cliente", other: "Clientes" },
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
    { key: "country.name", label: "País", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive },
    },
    { key: "createdAt", label: "Alta", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [{ key: "name" }, { key: "email" }, { key: "country" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.select }, { key: "country" }],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [blockCustomer],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: "Bloquéalo antes de borrarlo." }
      : true,
})

export const products = defineResource<Product>()({
  key: "products",
  label: { one: "Producto", other: "Productos" },
  schema: product,
  service: restService<Product, number>("/api/products", { batch: true }),
  title: (row) => row.name,
  columns: [{ key: "name" }, { key: "price", as: ColumnKind.currency, align: Align.end }],
})

export const orderLines = defineResource<OrderLine>()({
  key: "order-lines",
  label: { one: "Línea", other: "Líneas", create: "Nueva línea" },
  schema: orderLine,
  service: restService<OrderLine, number>("/api/order-lines", { batch: true }),
  title: (row) => `#${String(row.id)}`,
  relations: { product: belongsTo(() => products, { key: "productId" }) },
  columns: [{ key: "product" }, { key: "product.price", label: "Precio" }, { key: "quantity", align: Align.end }],
})

export const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Pedido", other: "Pedidos" },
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
    { key: "customer.country.name", label: "País" },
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
    { key: "placedAt", label: "Fecha", as: ColumnKind.relativeTime, sortable: true },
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
  label: "Bloquear",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: "¿Bloquear al cliente?",
    description: "Bloquea al cliente",
    confirmLabel: "Bloquear",
  },
  can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true),
  run: setStatus(CustomerStatus.blocked),
  optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
  undo: setStatus(CustomerStatus.active),
  invalidates: [orders],
  success: (_, count) => (count === 1 ? "Cliente bloqueado" : `${String(count)} clientes bloqueados`),
})

export const cancelOrder = defineAction<Order>({
  id: "orders.cancel",
  label: "Cancelar pedido",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: "¿Cancelar el pedido?",
    description: "Cancela el pedido",
    confirmLabel: "Cancelar pedido",
  },
  can: (row) =>
    row && row.status !== OrderStatus.pending
      ? { allowed: false, reason: "Solo se cancelan pedidos pendientes." }
      : true,
  run: async (target) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(
      rows.map((row) => orders.service.update(row.id, { status: OrderStatus.cancelled }, { signal: signal() })),
    )
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.cancelled }),
  success: "Pedido cancelado",
})
