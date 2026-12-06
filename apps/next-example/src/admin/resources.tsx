import {
  ActionScope,
  ActionTargetKind,
  Align,
  ColumnKind,
  ConflictMode,
  defineAction,
  defineBulkAction,
  defineCapability,
  defineResource,
  ErrorFormat,
  FilterKind,
  Idempotency,
  MobileSlot,
  ResourceAction,
  belongsTo,
  embeds,
  hasMany,
  HttpMethod,
  msg,
  quantityTimes,
  restService,
  RowsMode,
  SortDirection,
  httpServiceError,
  ServiceFailure,
  defineUpload,
  UploadTransportKind,
  type ActionTarget,
  type Resource,
} from "@eskais/app-sdk"
import { BoxIcon, ClipboardListIcon, GlobeIcon, PackageIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ActionForm } from "@/components/ui/resource-action-form"

import { Tone } from "@/lib/tone"

import { guardedEditScreen } from "./guarded-edit"
import { callJson } from "./http"
import { exportOrders } from "./jobs"
import { NewCustomerScreen } from "./new-customer"
import { OrderAside } from "./order-aside"
import { ProductImage } from "./product-image"
import { Op } from "./permissions"
import { RecentOrders } from "./recent-orders"
import { customerService, productService } from "./services"

import {
  country,
  customer,
  CustomerStatus,
  order,
  orderLine,
  OrderStatus,
  product,
  productImageMaxSize,
  productImageTypes,
  purchaseOrder,
  purchaseOrderInput,
  purchaseOrderLine,
  PurchaseOrderStatus,
  type Country,
  type Customer,
  type Order,
  type OrderLine,
  type Product,
  type PurchaseOrder,
  type PurchaseOrderInput,
} from "./schemas"
import { invoicePdf } from "./uploads"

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
  service: customerService,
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
  fields: [{ key: "name" }, { key: "email" }, { key: "country" }, { key: "taxId" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.select }, { key: "country" }],
  routes: { create: NewCustomerScreen },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [blockCustomer, issueInvoice],
  detail: { aside: (row) => <RecentOrders resource={orders} customerId={row.id} /> },
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: msg("customers.blockFirst") }
      : true,
})

export const products = defineResource<Product>()({
  key: "products",
  icon: BoxIcon,
  schema: product,
  service: productService,
  title: (row) => row.name,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "price", as: ColumnKind.currency, align: Align.end, sortable: true, mobile: MobileSlot.meta },
    { key: "updatedAt", as: ColumnKind.relativeTime },
  ],
  fields: [{ key: "name" }, { key: "price" }],
  detail: { aside: (row) => <ProductImage product={row} upload={productImage} /> },
  audit: { updatedAt: "updatedAt" },
  concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true },
  actions: (): readonly unknown[] => (process.env.NODE_ENV === "production" ? [] : [simulateConcurrentEdit]),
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
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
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
    { key: "invoice", upload: invoicePdf },
    { key: "lines" },
  ],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  actions: (): readonly unknown[] => [markOrderPaid, approveOrder, cancelOrder, exportSelectedOrders],
  detail: {
    aside: (row) => (
      <>
        <OrderAside order={row} />
        <ResourceActionButton action={markOrderPaid} target={{ kind: ActionTargetKind.row, row }} />
        <ActionForm action={refundOrder} target={{ kind: ActionTargetKind.row, row }} defaults={{ reason: "" }} />
      </>
    ),
  },
  routes: { edit: guardedEditScreen((): Resource<Order, number> => orders) },
  refresh: { interval: 20_000, onFocus: true, staleTime: 10_000 },
})

// Spec: the image is the raw file `PUT` to the product's own URL, and the answer is the updated product, so the
// reference is the record itself and `resource` writes it into every cached copy of the product.
export const productImage = defineUpload<Product>({
  accept: [...productImageTypes],
  maxSize: productImageMaxSize,
  maxFiles: 1,
  resource: () => products,
  describe: (row) => ({ name: row.name, ...(row.imageUrl ? { url: row.imageUrl } : {}) }),
  transport: {
    kind: UploadTransportKind.raw,
    url: (_file, id) => `/api/products/${String(id)}/image`,
    read: (body) => product.parse(body),
  },
})

// Spec: an order is created with its lines in one body, `{ supplier, lines: [{ productId, quantity, unitCost }] }`,
// so the service's create and update take `PurchaseOrderInput`, not a partial row.
export const purchaseOrders = defineResource<PurchaseOrder>()({
  key: "purchase-orders",
  icon: ClipboardListIcon,
  schema: purchaseOrder,
  createSchema: purchaseOrderInput,
  updateSchema: purchaseOrderInput,
  service: restService<PurchaseOrder, number, Record<string, unknown>, PurchaseOrderInput, PurchaseOrderInput>(
    "/api/purchase-orders",
    { updateMethod: HttpMethod.put },
  ),
  title: (row) => row.number,
  description: (row) => row.supplier,
  relations: { lines: embeds(z.array(purchaseOrderLine)) },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "supplier", mobile: MobileSlot.description },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [PurchaseOrderStatus.draft]: Tone.neutral,
        [PurchaseOrderStatus.submitted]: Tone.info,
        [PurchaseOrderStatus.received]: Tone.success,
      },
    },
    { key: "expectedDate", as: ColumnKind.date },
    { key: "total", as: ColumnKind.currency, align: Align.end, mobile: MobileSlot.meta },
  ],
  fields: [
    { key: "supplier" },
    { key: "expectedDate" },
    {
      key: "lines",
      fields: [{ key: "productId", resource: () => products }],
      total: { amount: quantityTimes("unitCost"), currency: "EUR" },
    },
  ],
  can: (action, row) =>
    action === ResourceAction.update && row !== undefined && row.status !== PurchaseOrderStatus.draft
      ? { allowed: false, reason: msg("purchaseOrders.onlyDrafts") }
      : true,
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
})

const signal = () => new AbortController().signal

const invoiceSchema = z.object({ number: z.string() })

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

export const approveOrder = defineAction<Order>({
  id: "orders.approve",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: Op.approve,
  confirm: { title: msg("orders.approveTitle"), description: msg("orders.approveDescription") },
  can: (row) =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPendingApproval") } : true,
  run: async (target) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(
      rows.map((row) => orders.service.update(row.id, { status: OrderStatus.paid }, { signal: signal() })),
    )
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  success: msg("orders.approved"),
})

export const cancelOrder = defineBulkAction<Order>({
  id: "orders.cancel",
  resource: orders,
  idempotency: Idempotency.idempotent,
  confirm: {
    tone: Tone.destructive,
    title: msg("orders.cancelTitle"),
    description: msg("orders.cancelDescription"),
  },
  can: (row) =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPending") } : true,
  each: (row, _input, context) => orders.service.update(row.id, { status: OrderStatus.cancelled }, context),
  optimistic: (row) => ({ ...row, status: OrderStatus.cancelled }),
  success: msg("orders.cancelled"),
})

export const markOrderPaid = defineAction<Order>({
  id: "orders.markPaid",
  resource: orders,
  requires: Op.write,
  scope: [ActionScope.row, ActionScope.bulk],
  can: (row) =>
    row && row.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPendingPayment") } : true,
  run: async (target, _input, context) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(rows.map((row) => orders.service.update(row.id, { status: OrderStatus.paid }, context)))
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  success: msg("orders.markedPaid"),
})

const unversionedProducts = restService<Product, number>("/api/products", { errorFormat: ErrorFormat.spring })

export const simulateConcurrentEdit = defineAction<Product>({
  id: "products.simulateEdit",
  scope: ActionScope.row,
  requires: Op.write,
  description: msg("products.simulateEditDescription"),
  label: msg("resources.products.actions.simulateEdit"),
  // Spec: a dev helper. It changes the product on the server without this tab's cache knowing, so the next save here
  // sends an old `updatedAt` and shows the "changed by someone else" alert, as a colleague's save in another tab would.
  run: async (target, _input, context) => {
    if (target.kind !== ActionTargetKind.row) return
    await unversionedProducts.update(target.row.id, { price: target.row.price + 1 }, context)
  },
  success: msg("products.simulatedEdit"),
})

const refundInput = z.object({ amount: z.number().positive(), reason: z.string() })
const refundAnswer = z.object({ amount: z.number(), left: z.number() })

// Spec: the server checks the reason's length and the amount left to refund; its 422 names each field with a code and
// the values to word it with (`resources.orders.errors.amount.exceeds_refundable`, `{max}`).
export const refundOrder = defineAction<Order, z.infer<typeof refundInput>, z.infer<typeof refundAnswer>>({
  id: "orders.refund",
  resource: orders,
  requires: Op.write,
  input: refundInput,
  can: (row) => (row?.status === OrderStatus.pending ? { allowed: false, reason: msg("orders.refundUnpaid") } : true),
  run: (target, input, context) =>
    callJson(refundAnswer, `/api/order-refunds/${String(orderIds(target)[0])}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: context.signal,
    }),
  success: (result) => msg("orders.refunded", { amount: result.amount, left: result.left }),
})

function orderIds(target: ActionTarget<Order>) {
  if (target.kind === ActionTargetKind.row) return [target.row.id]
  if (target.kind === ActionTargetKind.rows) return target.rows.map((row) => row.id)
  return []
}

export const exportSelectedOrders = defineAction<Order>({
  id: "orders.export",
  resource: orders,
  scope: ActionScope.bulk,
  requires: Op.read,
  run: (target, _input, context) => exportOrders.start({ ids: orderIds(target) }, context),
  success: msg("orders.exportStarted"),
})

export const invoiceable = defineCapability<Customer>({
  id: "customers.invoiceable",
  requires: (row) => (row.taxId ?? "") !== "",
  reason: msg("customers.taxIdMissing"),
  permission: Op.write,
})

export const issueInvoice = defineAction<Customer, void, { number: string }>({
  id: "customers.issueInvoice",
  resource: customers,
  capabilities: [invoiceable],
  run: async (target, _input, context) => {
    const response = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: customerIds(target)[0] }),
      signal: context.signal,
    })
    const body: unknown = await response.json()
    if (!response.ok) throw new ServiceFailure(httpServiceError(response.status, body))
    return invoiceSchema.parse(body)
  },
  success: msg("customers.invoiceIssued"),
})
