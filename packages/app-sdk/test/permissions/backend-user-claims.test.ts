import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { describe, expect, test } from "vitest"

import {
  data,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  memoryService,
  msg,
  ResourceAction,
  TargetKind,
  textField,
  type Has,
} from "../../src/index.ts"
import { allowed, denied } from "../decisions.ts"

const Permission = { productsWrite: "products.write", ordersReceive: "orders.receive" } as const
type User = { id: number; name: string; permissions: readonly string[] }

const locale = defineLocale("en", { messages: { inventory: { managersOnly: "Only managers can do that." } } })
const managersOnly = msg("inventory.managersOnly")

const product = z.object({ id: z.number(), name: z.string() })
const managers = ({ has }: { has: Has }) =>
  has(Permission.productsWrite) || { allowed: false as const, reason: managersOnly }
const products = defineResource("products", {
  one: "Product",
  other: "Products",
  service: memoryService(product),
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: textField(),
  },
  can: { create: managers, update: managers, remove: managers, export: managers, import: managers },
})
const order = z.object({ id: z.number(), status: z.string() })
type Order = z.infer<typeof order>
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => row.status,
  fields: {
    id: data(z.number()),
    status: textField(),
  },
})
const submit = defineAction<Order>(orders, { id: "orders.submit", run: () => Promise.resolve() })
const receive = defineAction<Order>(orders, {
  id: "orders.receive",
  can: ({ has }) => has(Permission.ordersReceive) || { allowed: false, reason: managersOnly },
  run: () => Promise.resolve(),
})

const app = defineApp({
  resources: [products, orders],
  actions: [submit, receive],
  locales: [locale],
  permissions: Permission,
})

describe("the permissions a backend sends with the user", () => {
  const lumi: User = { id: 1, name: "Lumi", permissions: [Permission.productsWrite, Permission.ordersReceive] }
  const nils: User = { id: 2, name: "Nils", permissions: [] }

  test("a clerk reads and orders, and is refused product writes with the reason", () => {
    const clerk = app.as(nils)
    expect(clerk.check([ResourceAction.list, products])).toEqual(allowed)
    expect(clerk.check(submit, { on: { id: 7, status: "draft" } })).toEqual(allowed)
    for (const use of [ResourceAction.create, ResourceAction.update, ResourceAction.remove, ResourceAction.import])
      expect(clerk.check([use, products])).toEqual(denied("Only managers can do that."))
    expect(app.as(lumi).check([ResourceAction.import, products])).toEqual(allowed)
  })

  test("an action asks the same permissions: Receive is off for a clerk with why", () => {
    const row = { kind: TargetKind.row, row: { id: 7, status: "submitted" } } as const
    expect(checkAction(receive.in(locale), row, { session: app.as(lumi) })).toEqual(allowed)
    expect(checkAction(receive.in(locale), row, { session: app.as(nils) })).toEqual(
      denied("Only managers can do that."),
    )
  })
})
