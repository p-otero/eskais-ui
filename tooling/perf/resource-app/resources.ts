import {
  ActionScope,
  ActionTargetKind,
  Align,
  belongsTo,
  ColumnKind,
  defineAction,
  defineLocale,
  defineNav,
  defineResource,
  FilterKind,
  MobileSlot,
  navItem,
  restService,
  SortDirection,
} from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { ShoppingCartIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { Tone } from "@/lib/tone"

const customer = z.object({ id: z.number(), name: z.string().min(1), email: z.email() })
type Customer = z.infer<typeof customer>

const order = z.object({
  id: z.number(),
  number: z.string().min(1),
  customerId: z.number(),
  status: z.enum(["pending", "paid", "shipped", "cancelled"]),
  total: z.number(),
  deliverOn: z.iso.date(),
  notes: z.string(),
  gift: z.boolean(),
})
export type Order = z.infer<typeof order>

export const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  icon: UsersIcon,
  schema: customer,
  service: restService<Customer, number>("/api/customers"),
  title: (row) => row.name,
  columns: [{ key: "name", sortable: true }, { key: "email" }],
})

export const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Order", other: "Orders" },
  icon: ShoppingCartIcon,
  schema: order,
  service: restService<Order, number>("/api/orders"),
  title: (row) => row.number,
  relations: { customer: belongsTo(() => customers, { key: "customerId" }) },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "customer", mobile: MobileSlot.description },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { pending: Tone.warning, paid: Tone.info, shipped: Tone.success, cancelled: Tone.neutral },
    },
    { key: "total", as: ColumnKind.currency, align: Align.end, sortable: true, mobile: MobileSlot.meta },
    { key: "deliverOn", as: ColumnKind.date, sortable: true },
  ],
  filters: [{ key: "status", as: FilterKind.multiSelect }, { key: "customer" }],
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
  shortcuts: { create: "n" },
})

export const markPaid = defineAction<Order>({
  id: "orders.markPaid",
  label: "Mark as paid",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: { title: "Mark as paid?" },
  run: async (target, _input, { signal }) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(rows.map((row) => orders.service.update(row.id, { status: "paid" }, { signal })))
  },
})

export const refund = defineAction({
  id: "orders.refund",
  label: "Refund",
  resource: orders,
  scope: [ActionScope.row],
  input: z.object({ amount: z.number().positive(), reason: z.string().min(1) }),
  run: () => Promise.resolve(),
})

export const nav = defineNav({ items: [navItem(orders), navItem(customers)] })
export const locale = defineLocale("es", { base: es, currency: "EUR" })
