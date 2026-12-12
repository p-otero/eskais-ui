import {
  ActionScope,
  ActionTargetKind,
  Align,
  belongsTo,
  ColumnKind,
  createSession,
  defineAction,
  defineBoard,
  defineImport,
  defineResource,
  embeds,
  FilterKind,
  hasMany,
  ImportMode,
  manyToMany,
  memoryService,
  MobileSlot,
  msg,
  ResourceAction,
  RowsMode,
  SortDirection,
} from "@eskais/app-sdk"
import { GlobeIcon, PackageIcon, ShoppingCartIcon, TagIcon, UsersIcon } from "lucide-react"

import { Tone } from "@/lib/tone"

import { locale } from "./locale"
import * as s from "./schemas"
import { cities, seedCountries, seedProducts, seedTags } from "./seed"

const readOnly = (action: ResourceAction) => action === ResourceAction.list || action === ResourceAction.get

export const countries = defineResource<s.Country>()({
  key: "countries",
  icon: GlobeIcon,
  schema: s.country,
  service: memoryService(s.country, { rows: seedCountries }),
  title: (c) => c.name,
  description: (c) => c.code,
  can: readOnly,
})

export const tags = defineResource<s.Tag>()({
  key: "tags",
  icon: TagIcon,
  schema: s.tag,
  service: memoryService(s.tag, { rows: seedTags }),
  title: (t) => t.name,
})

export const products = defineResource<s.Product>()({
  key: "products",
  icon: PackageIcon,
  schema: s.product,
  service: memoryService(s.product, { rows: seedProducts }),
  title: (p) => p.name,
  columns: [
    { key: "name", sortable: true },
    { key: "price", as: ColumnKind.currency, align: Align.end },
  ],
})

export const customers = defineResource<s.Customer>()({
  key: "customers",
  icon: UsersIcon,
  schema: s.customer,
  service: memoryService(s.customer, {
    seed: 7,
    count: 120,
    latency: [80, 300],
    generate: { countryId: (rng) => rng.pick(seedCountries).id },
  }),
  title: (c) => c.name,
  description: (c) => c.email,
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
      tones: { active: Tone.success, blocked: Tone.destructive },
    },
  ],
  filters: [{ key: "status" }, { key: "country" }],
  audit: { createdAt: "createdAt" },
  shortcuts: { list: "g c", create: "n" },
  can: (action, c) =>
    action === ResourceAction.remove && c?.status === s.CustomerStatus.active
      ? { allowed: false, reason: msg("customers.blockFirst") }
      : true,
})

export const orderLines = defineResource<s.OrderLine>()({
  key: "order-lines",
  schema: s.orderLine,
  service: memoryService(s.orderLine, {
    seed: 7,
    count: 900,
    generate: {
      orderId: (rng) => rng.int(1, 300),
      productId: (rng) => rng.pick(seedProducts).id,
      quantity: (rng) => rng.int(1, 6),
    },
  }),
  title: (l) => `#${String(l.id)}`,
  relations: { product: belongsTo(() => products, { key: "productId" }) },
  columns: [{ key: "product" }, { key: "product.price" }, { key: "quantity", align: Align.end }],
})

export const orders = defineResource<s.Order>()({
  key: "orders",
  icon: ShoppingCartIcon,
  schema: s.order,
  service: memoryService(s.order, {
    seed: 7,
    count: 300,
    latency: [80, 300],
    generate: {
      number: (_rng, index) => `PO-${String(1001 + index)}`,
      customerId: (_rng, index) => (index % 120) + 1,
      tagIds: (rng) => rng.pick([[], [1], [2], [1, 3], [4]]),
      shipping: (rng) => ({
        street: `Calle Mayor ${String(rng.int(1, 90))}`,
        city: rng.pick(cities),
        postcode: "28013",
      }),
    },
  }),
  title: (o) => o.number,
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    tags: manyToMany(() => tags, { key: "tagIds" }),
    lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }),
    shipping: embeds(s.address),
  },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "customer", mobile: MobileSlot.description, editable: true },
    { key: "customer.country.name" },
    { key: "tags" },
    {
      key: "status",
      as: ColumnKind.status,
      editable: true,
      tones: { pending: Tone.warning, paid: Tone.info, shipped: Tone.success, cancelled: Tone.neutral },
    },
    { key: "total", as: ColumnKind.currency, align: Align.end, sortable: true, mobile: MobileSlot.meta },
    { key: "deliverOn", as: ColumnKind.date, editable: true },
    { key: "placedAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [
    { key: "number" },
    { key: "customer" },
    { key: "status" },
    { key: "deliverOn" },
    { key: "tags" },
    { key: "lines" },
    { key: "shipping" },
  ],
  filters: [{ key: "status", as: FilterKind.multiSelect }, { key: "customer" }],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  shortcuts: { list: "g o", create: "n" },
})

export const orderBoard = defineBoard(orders, {
  groupBy: "status",
  card: ["customer", "total"],
  limit: 60,
  wipLimits: { paid: 40 },
  move: { allowed: { pending: ["paid", "cancelled"], paid: ["shipped", "pending"], shipped: [], cancelled: [] } },
})

export const cancelOrder = defineAction<s.Order>({
  id: "orders.cancel",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  shortcut: "x",
  confirm: { tone: Tone.destructive, title: msg("orders.cancelTitle"), description: msg("orders.cancelDescription") },
  can: (o) => (o && o.status !== s.OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPending") } : true),
  run: async (target, _input, { signal }) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(rows.map((o) => orders.service.update(o.id, { status: s.OrderStatus.cancelled }, { signal })))
  },
  success: msg("orders.cancelled"),
})

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})

export const session = createSession({
  user: { name: "Ana Ruiz" },
  can: (action) => (action === "settings.read" ? { allowed: false, reason: locale.t("app.adminOnly") } : true),
})
