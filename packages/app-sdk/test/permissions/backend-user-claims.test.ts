import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  defineAction,
  defineLocale,
  definePermissions,
  defineResource,
  memoryService,
  msg,
  ResourceAction,
} from "../../src/index.ts"

const Role = { manager: "manager", clerk: "clerk" } as const
type Role = (typeof Role)[keyof typeof Role]
type User = { id: number; name: string; role: Role }

const Op = { read: "read", manage: "manage", receive: "receive", order: "order" } as const

const managersOnly = { allowed: false, reason: msg("inventory.managersOnly") } as const

const permissions = definePermissions({
  operations: Op,
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.get]: Op.read,
    [ResourceAction.create]: Op.manage,
    [ResourceAction.update]: Op.manage,
    [ResourceAction.remove]: Op.manage,
    [ResourceAction.import]: Op.manage,
    "orders.submit": Op.order,
    "orders.receive": Op.receive,
  },
  roles: (user: User) => user.role,
  rules: {
    roles: {
      [Role.manager]: { read: true, manage: true, receive: true, order: true },
      [Role.clerk]: { read: true, order: true, manage: () => managersOnly, receive: () => managersOnly },
    },
  },
})

const locale = defineLocale("en", { messages: { inventory: { managersOnly: "Only managers can do that." } } })

const order = z.object({ id: z.number(), status: z.string() })
const orders = defineResource<z.infer<typeof order>>()({ key: "orders", schema: order, service: memoryService(order) })
const receive = defineAction<z.infer<typeof order>>({
  id: "orders.receive",
  resource: orders,
  run: () => Promise.resolve(),
})

describe("definePermissions over the user a backend session reads", () => {
  const sessionOf = (user: User) => permissions.session({ user, claims: user, locale })
  const lumi: User = { id: 1, name: "Lumi", role: Role.manager }
  const nils: User = { id: 2, name: "Nils", role: Role.clerk }

  test("the user is the claims: a clerk reads and orders, and is refused product writes with the reason", () => {
    const clerk = sessionOf(nils)
    expect(clerk.can(ResourceAction.list, { resource: "products" })).toBe(true)
    expect(clerk.can("orders.submit", { resource: "orders" })).toBe(true)
    for (const use of [ResourceAction.create, ResourceAction.update, ResourceAction.remove, ResourceAction.import])
      expect(clerk.can(use, { resource: "products" })).toEqual({
        allowed: false,
        reason: "Only managers can do that.",
      })
    expect(sessionOf(lumi).can(ResourceAction.import, { resource: "products" })).toBe(true)
  })

  test("an action asks the same rule: Receive is off for a clerk with why", () => {
    const row = { kind: ActionTargetKind.row, row: { id: 7, status: "submitted" } } as const
    expect(receive.in(locale).check(row, { session: sessionOf(lumi) })).toBe(true)
    expect(receive.in(locale).check(row, { session: sessionOf(nils) })).toEqual({
      allowed: false,
      reason: "Only managers can do that.",
    })
  })
})
