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
  textField,
} from "../../../../src/index.ts"
import en from "./messages/en.json"
import fr from "./messages/fr.json"

const order = z.object({ id: z.number(), number: z.string(), total: z.number() })
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows: [{ id: 1, number: "A-1", total: 12 }] }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: textField(),
    total: numberField({ required: true }),
  },
})

const cancel = defineAction(orders, {
  id: "orders.cancel",
  confirm: { tone: "destructive" },
  can: ({ row }) => (row?.total === 0 ? { allowed: false, reason: msg("orders.nothingToCancel") } : true),
  run: async () => {},
})

export const nav = defineNav({ items: [navItem(orders)] })

export const app = defineApp({
  resources: [orders],
  actions: [cancel],
  locales: [defineLocale("en", { messages: en }), defineLocale("fr", { messages: fr })],
})
