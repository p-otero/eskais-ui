import { z } from "zod"

import {
  defineAction,
  defineApp,
  defineLocale,
  defineLocales,
  defineNav,
  definePermissions,
  defineResource,
  memoryService,
  msg,
  navItem,
} from "../../../../src/index.ts"
import en from "./messages/en.json"
import fr from "./messages/fr.json"

const order = z.object({ id: z.number(), number: z.string(), total: z.number() })
type Order = z.infer<typeof order>

const orders = defineResource<Order>()({
  key: "orders",
  schema: order,
  service: memoryService(order, { rows: [{ id: 1, number: "A-1", total: 12 }] }),
})

const cancel = defineAction<Order>({
  id: "orders.cancel",
  resource: orders,
  confirm: { tone: "destructive" },
  can: (row) => (row?.total === 0 ? { allowed: false, reason: msg("orders.nothingToCancel") } : true),
  run: async () => {},
})

const Operation = { read: "orders.read", manage: "orders.manage" } as const

const permissions = definePermissions({
  operations: Operation,
  uses: {
    list: Operation.read,
    get: Operation.read,
    create: Operation.manage,
    update: Operation.manage,
    "orders.cancel": Operation.manage,
  },
  roles: (claims: { roles: string[] }) => claims.roles,
  rules: { roles: { admin: { [Operation.read]: true, [Operation.manage]: true } } },
})

export const app = defineApp({
  resources: [orders],
  actions: [cancel],
  nav: defineNav({ items: [navItem(orders)] }),
  permissions,
  i18n: defineLocales({
    locales: [defineLocale("en", { messages: en }), defineLocale("fr", { messages: fr })],
    default: "en",
  }),
})
