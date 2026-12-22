import { z } from "zod"

import {
  data,
  defineAction,
  defineApp,
  defineLocale,
  defineNav,
  defineResource,
  memoryService,
  msg,
  navItem,
  numberField,
  ResourceAction,
  textField,
} from "../../../../src/index.ts"
import { defineTenant, TenantLocation, type TenantRecord } from "../../../../src/entry/settings.ts"
import en from "./messages/en.json"
import fr from "./messages/fr.json"

const order = z.object({ id: z.number(), number: z.string(), total: z.number() })
const invoice = z.object({ id: z.number(), amount: z.number() })
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows: [] }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: textField(),
    total: numberField({ required: true }),
  },
})

const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: memoryService(invoice, { rows: [] }),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    amount: numberField(),
  },
  can: { get: false, create: false, update: false, remove: false, export: false, import: false },
})

const customers = defineResource<{ id: number }>()("customers", {
  one: "Customer",
  other: "Customers",
  service: memoryService(z.object({ id: z.number() }), { rows: [] }),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
  },
})

const remove = defineAction(orders, { id: "orders.delete", run: async () => {} })
const exportAll = defineAction({ id: "export", run: async () => {} })
const archive = defineAction(orders, { id: "orders.archive", label: "Archive", run: async () => {} })

export const nav = defineNav({
  items: [
    navItem(orders),
    navItem(customers),
    { id: "reports", label: msg("nav.reports"), to: "/reports", can: ResourceAction.list },
  ],
})

export const app = defineApp({
  resources: [orders, invoices],
  actions: [remove, exportAll, archive],
  tenant: defineTenant({ location: { kind: TenantLocation.session }, list: () => Promise.resolve<TenantRecord[]>([]) }),
  shared: [invoices],
  locales: [defineLocale("en", { messages: en }), defineLocale("fr", { messages: fr })],
})
