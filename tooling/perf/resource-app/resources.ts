import {
  Align,
  data,
  defineAction,
  defineBulkAction,
  defineLocale,
  defineNav,
  defineResource,
  defineValues,
  Filter,
  MobileSlot,
  MoneyUnits,
  navItem,
  restService,
  SortDirection,
  TextFormat,
} from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { ShoppingCartIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { choice, date, flag, money, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

const euros = { currency: "EUR", units: MoneyUnits.major } as const

const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.info },
  shipped: { label: "Shipped", tone: Tone.success },
  cancelled: { label: "Cancelled", tone: Tone.neutral },
})

const customer = z.object({ id: z.number(), name: z.string().min(1), email: z.email() })
type Customer = z.infer<typeof customer>

const order = z.object({
  id: z.number(),
  number: z.string().min(1),
  customerId: z.number(),
  status: z.enum(orderStatus.values),
  total: z.number(),
  deliverOn: z.iso.date(),
  notes: z.string(),
  gift: z.boolean(),
})
export type Order = z.infer<typeof order>

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService<Customer, number>("/api/customers"),
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({ label: "Email", required: true, format: TextFormat.email }),
  },
  icon: UsersIcon,
})

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService<Order, number>("/api/orders"),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: text({ label: "Number", required: true, sortable: true, column: { mobile: MobileSlot.title } }),
    customerId: relation(() => customers, {
      label: "Customer",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: { mobile: MobileSlot.description },
    }),
    status: choice(orderStatus, { label: "Status", required: true, filter: Filter.multiple }),
    total: money({
      ...euros,
      label: "Total",
      required: true,
      sortable: true,
      column: { align: Align.end, mobile: MobileSlot.meta },
    }),
    deliverOn: date({ label: "Delivery", required: true, sortable: true }),
    notes: text({ label: "Notes", column: false }),
    gift: flag({ label: "Gift", column: false }),
  },
  defaultSort: [{ field: "number", direction: SortDirection.desc }],
  icon: ShoppingCartIcon,
  shortcuts: { create: "n" },
})

export const markPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  confirm: { title: "Mark as paid?" },
  batch: async (rows, _input, { signal }) => {
    await Promise.all(rows.map((row) => orders.service.update(row.id, { status: orderStatus.values.paid }, { signal })))
  },
})

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: money({ ...euros, label: "Amount", required: true, schema: z.number().positive() }),
    reason: text({ label: "Reason", required: true }),
  },
  run: () => Promise.resolve(),
})

export const nav = defineNav({ items: [navItem(orders), navItem(customers)] })
export const locale = defineLocale("es", { base: es })
