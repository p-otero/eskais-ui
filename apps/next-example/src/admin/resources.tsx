import {
  Align,
  ConflictMode,
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  ErrorFormat,
  Filter,
  hasMany,
  httpServiceError,
  Idempotency,
  MobileSlot,
  msg,
  restService,
  RowsMode,
  ServiceFailure,
  SortDirection,
  TextFormat,
  type Resource,
} from "@eskais/app-sdk"
import { assigneeTokens, defineAssignee, defineWorkflow, unassigned } from "@eskais/app-sdk/features"
import { defineUpload, UploadIssueCode, UploadTransportKind } from "@eskais/app-sdk/files"
import { BoxIcon, PackageIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { choice, datetime, file, money, number, relation, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { Tone } from "@/lib/tone"

import { countries } from "./countries"
import { guardedEditScreen } from "./guarded-edit"
import { callJson } from "./http"
import { exportOrders } from "./jobs"
import { NewCustomerScreen } from "./new-customer"
import { OrderAside } from "./order-aside"
import { Permission, writersOnly, writing } from "./permissions"
import { ProductImage } from "./product-image"
import { RecentOrders } from "./recent-orders"
import {
  customer,
  customerStatus,
  order,
  orderStatus,
  product,
  productImageMaxSize,
  productImageTypes,
  type Customer,
  type Order,
  type Product,
} from "./schemas"
import { customerService, productService } from "./services"
import { team } from "./team"
import { invoicePdf } from "./uploads"

export { countries }

// Spec: the definitions load on the server (pages, metadata, route handlers) and in the browser. Their services call
// the route handlers in `app/api`; on the server, `navPage` and `resourceHandler` use the backend in `backend.ts`.
export const customers = defineResource<Customer>()("customers", {
  one: "Customer",
  other: "Customers",
  icon: UsersIcon,
  schema: customer,
  service: customerService,
  title: (row) => row.name,
  description: (row) => row.email,
  fields: {
    id: number(),
    name: text({
      label: "Name",
      required: true,
      maxLength: 120,
      sortable: true,
      column: { mobile: MobileSlot.title, link: true },
    }),
    email: text({
      label: "Email",
      required: true,
      format: TextFormat.email,
      column: { mobile: MobileSlot.description },
    }),
    countryId: relation(() => countries, {
      label: "Country",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.meta },
    }),
    taxId: text({ label: "Tax id", maxLength: 20, column: false }),
    status: choice(customerStatus, { label: "Status", required: true, filter: true }),
    createdAt: datetime({ label: "Joined", readOnly: true, relative: true, sortable: true }),
    updatedAt: data(z.iso.datetime()),
  },
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
  can: {
    ...writersOnly,
    remove: ({ has, row }) =>
      writing(
        has,
        row?.status !== customerStatus.values.active || { allowed: false, reason: msg("customers.blockFirst") },
      ),
  },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  routes: { create: NewCustomerScreen },
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: () => [blockCustomer, issueInvoice],
  detail: { aside: (row) => <RecentOrders resource={orders} customerId={row.id} /> },
})

export const products = defineResource("products", {
  one: "Product",
  other: "Products",
  icon: BoxIcon,
  service: productService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Product", required: true, sortable: true, column: { mobile: MobileSlot.title } }),
    price: money({
      label: "Price",
      required: true,
      min: 0,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    updatedAt: datetime({ label: "Updated", readOnly: true, relative: true }),
    imageUrl: data(product.shape.imageUrl),
  },
  can: writersOnly,
  detail: { aside: (row) => <ProductImage product={row} upload={productImage} /> },
  audit: { updatedAt: "updatedAt" },
  concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true },
  actions: () => (process.env.NODE_ENV === "production" ? [] : [simulateConcurrentEdit]),
})

export const orderLines = defineResource("order-lines", {
  one: "Line",
  other: "Lines",
  service: restService("/api/order-lines", { batch: true }),
  title: (row) => `#${String(row.id)}`,
  fields: {
    id: number(),
    orderId: number({ label: "Order", required: true, column: false }),
    productId: relation(() => products, { label: "Product", required: true, show: "name", load: true }),
    price: money({ label: "Price", readOnly: true, nullable: true, column: { align: Align.end } }),
    quantity: number({
      label: "Quantity",
      required: true,
      integer: true,
      min: 1,
      max: 99,
      column: { align: Align.end },
    }),
  },
  can: writersOnly,
  scope: { parent: (): Resource<Order, number> => orders, key: "orderId" },
})

export const orderAssignee = defineAssignee<Order>()({
  resource: (): Resource<Order, number> => orders,
  key: "assigneeId",
  parse: Number,
  can: ({ has }) => writing(has),
})

export const orders = defineResource<Order>()("orders", {
  one: "Order",
  other: "Orders",
  icon: PackageIcon,
  schema: order,
  service: restService<Order, number>("/api/orders", { batch: true }),
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({
      label: "Number",
      required: true,
      sortable: true,
      column: { mobile: MobileSlot.title, link: true },
    }),
    customerId: relation(() => customers, {
      label: "Customer",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.description },
    }),
    country: text({ label: "Country", readOnly: true, nullable: true }),
    total: money({
      label: "Total",
      required: true,
      min: 0,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    status: choice(orderStatus, { label: "Status", required: true, filter: Filter.multiple }),
    assigneeId: relation(() => team, {
      label: "Assignee",
      nullable: true,
      show: "name",
      load: true,
      filter: { tokens: assigneeTokens },
      column: { empty: unassigned, link: false },
      form: false,
    }),
    placedAt: datetime({ label: "Placed", required: true, relative: true, sortable: true }),
    invoice: file({ label: "Invoice (PDF)", upload: invoicePdf, column: false }),
    cancelReason: text({ label: "Cancellation reason", readOnly: true, column: false }),
  },
  related: { lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }) },
  can: writersOnly,
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  actions: () => [...orderWorkflow.all(), orderAssignee.assignToMe, exportSelectedOrders],
  detail: {
    aside: (row) => (
      <>
        <OrderAside
          order={row}
          linesPath={orderLines.at(row.id).paths.list()}
          workflow={orderWorkflow}
          assignee={orderAssignee}
          remind={remindOrder}
        />
        <ActionForm action={refundOrder} on={row} defaults={{ reason: "" }} />
      </>
    ),
  },
  routes: { edit: guardedEditScreen((): Resource<Order, number> => orders) },
  refresh: { interval: 20_000, onFocus: true, staleTime: 10_000 },
})

// Spec: an order moves pending → paid → shipped, and is cancelled, with a reason, before it ships. A manager's approval
// of an order over `approvalLimit` waits for an administrator: the backend takes it with a 202 (`app/api/orders`).
export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  states: orderStatus,
  final: [orderStatus.values.shipped, orderStatus.values.cancelled],
  transitions: {
    approve: {
      label: "Approve",
      from: [orderStatus.values.pending],
      to: orderStatus.values.paid,
      bulk: true,
      confirm: { title: msg("orders.approveTitle"), description: msg("orders.approveDescription") },
      can: ({ has }) => has(Permission.ordersApprove),
      success: msg("orders.approved"),
    },
    ship: {
      label: "Mark as shipped",
      from: [orderStatus.values.paid],
      to: orderStatus.values.shipped,
      can: ({ has }) => writing(has),
      success: msg("orders.shipped"),
    },
    cancel: {
      label: "Cancel order",
      from: [orderStatus.values.pending, orderStatus.values.paid],
      to: orderStatus.values.cancelled,
      input: {
        reason: text({ label: "Reason", required: true, minLength: 3, maxLength: 200 }),
      },
      can: ({ has }) => writing(has),
      confirm: {
        tone: Tone.destructive,
        title: msg("orders.cancelTitle"),
        description: msg("orders.cancelDescription"),
      },
      run: (row, input, context) =>
        orders.service.update(row.id, { status: orderStatus.values.cancelled, cancelReason: input.reason }, context),
      success: msg("orders.cancelled"),
    },
  },
})

// Spec: the image is the raw file `PUT` to the product's own URL, and the answer is the updated product, so the
// reference is the record itself and `resource` writes it into every cached copy of the product.
export const productImage = defineUpload<Product>({
  accept: [...productImageTypes],
  maxSize: productImageMaxSize,
  maxFiles: 1,
  resource: () => products,
  issues: { [UploadIssueCode.type]: msg("products.imageType"), [UploadIssueCode.size]: msg("products.imageSize") },
  describe: (row) => ({ name: row.name, ...(row.imageUrl ? { url: row.imageUrl } : {}) }),
  transport: {
    kind: UploadTransportKind.raw,
    url: (_file, id) => `/api/products/${String(id)}/image`,
    read: (body) => product.parse(body),
  },
})

const signal = () => new AbortController().signal

const invoiceSchema = z.object({ number: z.string() })

const setStatus = (status: Customer["status"]) => async (rows: readonly Customer[]) => {
  await Promise.all(rows.map((row) => customers.service.update(row.id, { status }, { signal: signal() })))
}

export const blockCustomer = defineBulkAction(customers, {
  id: "customers.block",
  label: "Block",
  confirm: {
    tone: Tone.destructive,
    title: msg("customers.blockTitle"),
    description: msg("customers.blockDescription"),
  },
  can: ({ has, row }) =>
    writing(
      has,
      row?.status !== customerStatus.values.blocked || { allowed: false, reason: msg("customers.alreadyBlocked") },
    ),
  batch: setStatus(customerStatus.values.blocked),
  optimistic: (row) => ({ ...row, status: customerStatus.values.blocked }),
  undo: setStatus(customerStatus.values.active),
  invalidates: [orders],
  success: msg("customers.blocked"),
})

const unversionedProducts = restService<Product, number>("/api/products", { errorFormat: ErrorFormat.spring })

export const simulateConcurrentEdit = defineAction(products, {
  id: "products.simulateEdit",
  label: "Simulate a concurrent edit",
  description: msg("products.simulateEditDescription"),
  can: ({ has }) => writing(has),
  // Spec: a dev helper. It changes the product on the server without this tab's cache knowing, so the next save here
  // sends an old `updatedAt` and shows the "changed by someone else" alert, as a colleague's save in another tab would.
  run: async (row, _input, context) => {
    await unversionedProducts.update(row.id, { price: row.price + 1 }, context)
  },
  success: msg("products.simulatedEdit"),
})

const refundAnswer = z.object({ amount: z.number(), left: z.number() })

// Spec: the server checks the reason's length and the amount left to refund; its 422 names each field with a code and
// the values to word it with (`resources.orders.errors.amount.exceeds_refundable`, `{max}`).
export const refundOrder = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: money({ label: "Refund amount", required: true, schema: z.number().positive() }),
    reason: text({ label: "Reason" }),
  },
  can: ({ has, row }) =>
    writing(has, row?.status !== orderStatus.values.pending || { allowed: false, reason: msg("orders.refundUnpaid") }),
  run: (row, input, context) =>
    callJson(refundAnswer, `/api/order-refunds/${String(row.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: context.signal,
    }),
  success: (result) => msg("orders.refunded", { amount: result.amount, left: result.left }),
})

const reminderSent = z.object({ sentAt: z.number(), nextAvailableAt: z.number() })

export const remindOrder = defineAction(orders, {
  id: "orders.remind",
  label: "Send invoice reminder",
  can: ({ has, row }) =>
    writing(
      has,
      row?.status === orderStatus.values.pending || { allowed: false, reason: msg("orders.onlyPendingReminder") },
    ),
  run: (row, _input, { signal: aborted }) =>
    callJson(reminderSent, `/api/order-reminders/${String(row.id)}`, { method: "POST", signal: aborted }),
})

export const exportSelectedOrders = defineBulkAction(orders, {
  id: "orders.export",
  label: "Export",
  batch: async (rows, _input, context) => {
    await exportOrders.start({ ids: rows.map((row) => row.id) }, context)
  },
  success: msg("orders.exportStarted"),
})

export const issueInvoice = defineAction(customers, {
  id: "customers.issueInvoice",
  label: "Issue invoice",
  can: ({ has, row }) =>
    writing(has, (row?.taxId ?? "") !== "" || { allowed: false, reason: msg("customers.taxIdMissing") }),
  run: async (row, _input, context) => {
    const response = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: row.id }),
      signal: context.signal,
    })
    const body: unknown = await response.json()
    if (!response.ok) throw new ServiceFailure(httpServiceError(response.status, body))
    return invoiceSchema.parse(body)
  },
  success: msg("customers.invoiceIssued"),
})
