import {
  Align,
  data,
  defineBulkAction,
  defineResource,
  Filter,
  hasMany,
  Hidden,
  MobileSlot,
  msg,
  RowsMode,
  SortDirection,
  TextFormat,
} from "@eskais/app-sdk"
import { defineBoard } from "@eskais/app-sdk/features"
import { defineImport, ImportMode } from "@eskais/app-sdk/files"
import { GlobeIcon, PackageIcon, ShoppingCartIcon, TagIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { choice, date, datetime, group, money, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { customerStatus, orderStatus } from "./schemas"
import {
  countryService,
  customerCountry,
  customerService,
  orderLineService,
  orderService,
  productPrice,
  productService,
  tagService,
} from "./services"

export const countries = defineResource("countries", {
  one: "País",
  other: "Países",
  icon: GlobeIcon,
  service: countryService,
  title: (row) => row.name,
  description: (row) => row.code,
  fields: {
    id: number(),
    code: text({ label: "Código" }),
    name: text({ label: "Nombre" }),
  },
  can: { create: Hidden, update: Hidden, remove: Hidden },
})

export const tags = defineResource("tags", {
  one: "Etiqueta",
  other: "Etiquetas",
  icon: TagIcon,
  service: tagService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Nombre", required: true, minLength: 2, maxLength: 30 }),
  },
})

export const products = defineResource("products", {
  one: "Producto",
  other: "Productos",
  icon: PackageIcon,
  service: productService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Producto", required: true, sortable: true }),
    price: money({ label: "Precio", required: true, min: 0, column: { align: Align.end } }),
  },
})

export const customers = defineResource("customers", {
  one: "Cliente",
  other: "Clientes",
  icon: UsersIcon,
  service: customerService,
  title: (row) => row.name,
  description: (row) => row.email,
  fields: {
    id: number(),
    name: text({
      label: "Nombre",
      required: true,
      maxLength: 120,
      sortable: true,
      column: { mobile: MobileSlot.title },
    }),
    email: text({
      label: "Email",
      required: true,
      format: TextFormat.email,
      column: { mobile: MobileSlot.description },
    }),
    countryId: relation(() => countries, {
      label: "País",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.meta },
    }),
    status: choice(customerStatus, { label: "Estado", required: true, filter: true }),
    createdAt: data(z.iso.datetime()),
  },
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
  can: {
    remove: ({ row }) =>
      row?.status === customerStatus.values.active ? { allowed: false, reason: msg("customers.blockFirst") } : true,
  },
  audit: { createdAt: "createdAt" },
  shortcuts: { list: "g c", create: "n" },
})

export const orderLines = defineResource("order-lines", {
  one: "Línea",
  other: "Líneas",
  service: orderLineService,
  title: (row) => `#${String(row.id)}`,
  fields: {
    id: number(),
    orderId: number({ label: "Pedido", required: true, column: false }),
    productId: relation(() => products, { label: "Producto", required: true, show: "name", load: true }),
    quantity: number({
      label: "Cantidad",
      required: true,
      integer: true,
      min: 1,
      max: 99,
      column: { align: Align.end },
    }),
    price: money({ label: "Precio", nullable: true, column: { align: Align.end }, computed: true }),
  },
  computed: { price: ({ productId }) => productPrice(productId) },
})

export const orders = defineResource("orders", {
  one: "Pedido",
  other: "Pedidos",
  icon: ShoppingCartIcon,
  service: orderService,
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Número", required: true, sortable: true, column: { mobile: MobileSlot.title } }),
    customerId: relation(() => customers, {
      label: "Cliente",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.description, editable: true },
    }),
    tagIds: relation(() => tags, { label: "Etiquetas", show: "name", load: true, multiple: true }),
    status: choice(orderStatus, {
      label: "Estado",
      required: true,
      filter: Filter.multiple,
      column: { editable: true },
    }),
    total: money({
      label: "Total",
      readOnly: true,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    deliverOn: date({ label: "Entrega", column: { editable: true } }),
    placedAt: datetime({ label: "Fecha", readOnly: true, relative: true, sortable: true }),
    country: text({ label: "País", nullable: true, computed: true }),
    shipping: group(
      {
        street: text({ label: "Calle", required: true }),
        city: text({ label: "Ciudad", required: true }),
        postcode: text({ label: "Código postal", required: true }),
      },
      { label: "Envío", required: true, column: false },
    ),
  },
  computed: { country: ({ customerId }) => customerCountry(customerId) },
  related: { lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }) },
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  shortcuts: { list: "g o", create: "n" },
})

export const orderBoard = defineBoard(orders, {
  groupBy: "status",
  card: ["customerId", "total"],
  limit: 60,
  wipLimits: { paid: 40 },
  move: { allowed: { pending: ["paid", "cancelled"], paid: ["shipped", "pending"], shipped: [], cancelled: [] } },
})

export const cancelOrder = defineBulkAction(orders, {
  id: "orders.cancel",
  label: "Cancelar pedido",
  shortcut: "x",
  confirm: { tone: Tone.destructive, title: msg("orders.cancelTitle"), description: msg("orders.cancelDescription") },
  can: ({ row }) => row?.status === orderStatus.values.pending || { allowed: false, reason: msg("orders.onlyPending") },
  batch: async (rows, _input, { signal }) => {
    await Promise.all(rows.map((o) => orderService.update(o.id, { status: orderStatus.values.cancelled }, { signal })))
  },
  success: msg("orders.cancelled"),
})

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})

export const user = { name: "Ana Ruiz", permissions: [] }
