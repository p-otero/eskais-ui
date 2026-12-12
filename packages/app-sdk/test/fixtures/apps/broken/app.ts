import { z } from "zod"

import {
  defineAction,
  defineApp,
  defineLocale,
  defineLocales,
  defineNav,
  definePermissions,
  defineResource,
  defineTenant,
  memoryService,
  msg,
  navItem,
  ResourceAction,
  TenantLocation,
  type TenantRecord,
} from "../../../../src/index.ts"
import en from "./messages/en.json"
import fr from "./messages/fr.json"

const order = z.object({ id: z.number(), number: z.string(), total: z.number() })
type Order = z.infer<typeof order>
const invoice = z.object({ id: z.number(), amount: z.number() })
type Invoice = z.infer<typeof invoice>

const orders = defineResource<Order>()({ key: "orders", schema: order, service: memoryService(order, { rows: [] }) })

const invoices = defineResource<Invoice>()({
  key: "invoices",
  schema: invoice,
  service: memoryService(invoice, { rows: [] }),
  can: (action) => action === ResourceAction.list,
})

const customers = defineResource<{ id: number }>()({
  key: "customers",
  service: memoryService(z.object({ id: z.number() }), { rows: [] }),
})

const remove = defineAction<Order>({ id: "orders.delete", resource: orders, run: async () => {} })
const exportAll = defineAction({ id: "export", run: async () => {} })
const archive = defineAction<Order>({ id: "orders.archive", label: "Archive", resource: orders, run: async () => {} })

export const app = defineApp({
  resources: [orders, invoices],
  actions: [remove, exportAll, archive],
  nav: defineNav({
    items: [
      navItem(orders),
      navItem(customers),
      { id: "reports", label: msg("nav.reports"), to: "/reports", can: ResourceAction.list },
    ],
  }),
  permissions: definePermissions({
    operations: { read: "read" },
    uses: { list: "read" },
    rules: { resources: { ghosts: { read: true } } },
  }),
  tenant: defineTenant({ location: { kind: TenantLocation.session }, list: () => Promise.resolve<TenantRecord[]>([]) }),
  shared: [invoices],
  i18n: defineLocales({
    locales: [defineLocale("en", { messages: en }), defineLocale("fr", { messages: fr })],
    default: "en",
  }),
})
