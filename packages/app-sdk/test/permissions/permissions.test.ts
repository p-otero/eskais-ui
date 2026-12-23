import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { describe, expect, test } from "vitest"

import {
  ActionFailure,
  ActionScope,
  createSession,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineNav,
  defineResource,
  Hidden,
  memoryRouter,
  memoryService,
  navItem,
  numberField,
  RefusalKind,
  ResourceAction,
  restService,
  TargetKind,
  textField,
  type CanContext,
  type Has,
} from "../../src/index.ts"
import { allowed, denied } from "../decisions.ts"

const Permission = {
  ordersWrite: "orders.write",
  ordersApprove: "orders.approve",
  ordersAudit: "orders.audit",
  settingsRead: "settings.read",
} as const

type User = { id: string; permissions: readonly unknown[] }

const OrderStatus = { pending: "pending", closed: "closed" } as const
const order = z.object({ id: z.number(), ownerId: z.string(), total: z.number(), status: z.string() })
type Order = z.infer<typeof order>

const own: Order = { id: 1, ownerId: "u1", total: 120, status: OrderStatus.pending }
const theirs: Order = { id: 2, ownerId: "u9", total: 120, status: OrderStatus.pending }

const writes = ({ has }: { has: Has }) => has(Permission.ordersWrite)
const reads = ({ has }: { has: Has }) => has(Permission.settingsRead)

function shop() {
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows: [own, theirs] }),
    title: (row) => row.ownerId,
    fields: {
      id: data(z.number()),
      ownerId: textField(),
      total: numberField({ required: true }),
      status: textField(),
    },
    can: { create: writes, update: writes, remove: writes, export: writes, import: writes },
  })
  const setting = z.object({ id: z.number() })
  const settings = defineResource("settings", {
    one: "Setting",
    other: "Settings",
    service: memoryService(setting),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
    },
    can: { list: reads, get: reads, create: reads, update: reads, remove: reads, export: reads, import: reads },
  })
  const approve = defineAction<Order>(orders, {
    id: "orders.approve",
    can: ({ has, row }) =>
      !has(Permission.ordersApprove)
        ? false
        : (row?.total ?? 0) < 10_000 || { allowed: false, reason: "Orders over 10,000 need the board." },
    run: () => Promise.resolve(),
  })
  const close = defineAction<Order>(orders, {
    id: "orders.close",
    can: ({ row }) => (row?.status === OrderStatus.closed ? Hidden : true),
    run: () => Promise.resolve(),
  })
  const app = defineApp({ resources: [orders, settings], actions: [approve, close], permissions: Permission })
  return { app, orders, settings, approve, close }
}

const clerk: User = { id: "u1", permissions: [] }
const manager: User = { id: "u3", permissions: [Permission.ordersWrite, Permission.ordersApprove] }
const admin: User = { id: "a", permissions: Object.values(Permission) }

const one = (row: Order) => ({ kind: TargetKind.row, row }) as const

describe("has: the permissions the backend sent with the user", () => {
  test("reads the user's permissions; createSession's own list wins over them", () => {
    const { app } = shop()
    expect(app.as(manager).has(Permission.ordersApprove)).toBe(true)
    expect(app.as(manager).has(Permission.ordersAudit)).toBe(false)
    expect(app.as(clerk).has(Permission.ordersApprove)).toBe(false)
    expect(app.as(null).has(Permission.ordersApprove)).toBe(false)
    const given = createSession({ user: manager, permissions: [Permission.ordersAudit] })
    expect([given.has(Permission.ordersAudit), given.has(Permission.ordersApprove)]).toEqual([true, false])
  })

  test("a name the app doesn't declare, or one that isn't a string, grants nothing and breaks nothing", () => {
    const { app, approve } = shop()
    const user: User = { id: "u5", permissions: ["orders.approve.all", 42, null, Permission.ordersWrite] }
    const actor = app.as(user)
    expect(Object.values(Permission).filter((name) => actor.has(name))).toEqual([Permission.ordersWrite])
    expect(actor.check(approve, { on: own })).toMatchObject({ kind: DecisionKind.denied })
    expect(app.as({ id: "u6", permissions: "orders.write" }).has(Permission.ordersWrite)).toBe(false)
  })
})

describe("can: what the screen offers, decided on the person's permissions and the row", () => {
  test("true allows, false refuses with the catalog's sentence, a capability with its own reason", () => {
    const { app, approve } = shop()
    expect(checkAction(approve, one(own), { session: app.as(manager) })).toEqual(allowed)
    expect(checkAction(approve, one(own), { session: app.as(clerk) })).toEqual(denied("You don't have permission"))
    expect(checkAction(approve, one(own), { session: app.as(clerk), notAllowed: "No permitido" })).toEqual(
      denied("No permitido", { rule: "orders.approve:can" }),
    )
    expect(app.as(manager).check(approve, { on: [own, { ...own, total: 50_000 }] })).toEqual(
      denied("Orders over 10,000 need the board."),
    )
  })

  test("Hidden leaves the control out, and check refuses the row it hides from", () => {
    const { app, close } = shop()
    const closed = { ...own, status: OrderStatus.closed }
    expect(close.visibleFor(one(own), { session: app.as(clerk) })).toBe(true)
    expect(close.visibleFor(one(closed), { session: app.as(clerk) })).toBe(false)
    expect(close.visibleFor({ kind: TargetKind.rows, rows: [closed, own] })).toBe(true)
    expect(checkAction(close, one(closed), { session: app.as(clerk) })).toEqual(
      denied("This action doesn't apply to this record", { code: RefusalKind.unavailable }),
    )
  })

  test("a row action checked with no row (a header button) is what can answers without one", () => {
    const { app, approve } = shop()
    expect(checkAction(approve, { kind: TargetKind.none }, { session: app.as(clerk) })).toEqual(
      denied("You don't have permission", { rule: "orders.approve:can" }),
    )
    expect(checkAction(approve, { kind: TargetKind.none }, { session: app.as(manager) })).toEqual(allowed)
  })

  test("a global action's can gets the permissions and the person, and no row or input", () => {
    const asked: CanContext[] = []
    const exportAll = defineAction<{ format: string }>({
      id: "orders.exportAll",
      can: (context) => {
        asked.push(context)
        return context.has(Permission.ordersAudit)
      },
      run: () => Promise.resolve(),
    })
    expect(exportAll.scope).toBe(ActionScope.global)
    const session = createSession({ user: admin })
    expect(checkAction(exportAll, { kind: TargetKind.none }, { session })).toEqual(allowed)
    expect(checkAction(exportAll, { kind: TargetKind.none }, { session: createSession({ user: clerk }) })).toEqual(
      denied(),
    )
    expect(asked[0]).toMatchObject({ user: admin })
    expect(asked.map((context) => "row" in context || "input" in context)).toEqual([false, false])
  })

  test("a resource's can decides its verbs, and the nav shows and opens what it allows", () => {
    const { app, orders, settings } = shop()
    expect(orders.check(ResourceAction.update, own, { session: app.as(manager) })).toEqual(allowed)
    expect(orders.check(ResourceAction.update, own, { session: app.as(clerk), notAllowed: "No" })).toEqual(
      denied("No", { rule: "orders:can" }),
    )
    const nav = defineNav({ router: memoryRouter("/orders"), items: [navItem(orders), navItem(settings)] })
    nav.attach({ session: app.as(clerk) })
    expect(nav.visibleItems().map((item) => item.id)).toEqual(["orders"])
    expect(nav.checkPath("/orders")).toEqual(allowed)
    expect(nav.checkPath("/orders/new", { session: app.as(clerk), notAllowed: "No" })).toEqual(denied("No"))
    expect(nav.checkPath("/orders/new", { session: app.as(manager) })).toEqual(allowed)
    expect(nav.checkPath("/settings", { session: app.as(clerk), notAllowed: "No permitido" })).toEqual(
      denied("No permitido"),
    )
    expect(nav.checkPath("/settings", { session: app.as(admin) })).toEqual(allowed)
  })
})

describe("the server decides again", () => {
  test("a 202 from a REST service is pending, with the server's reason as its message", async () => {
    const sent: string[] = []
    const service = restService<Order, number>("/api/orders", {
      fetch: (input, init) => {
        sent.push(`${init?.method ?? "GET"} ${String(input)}`)
        return Promise.resolve(Response.json({ reason: "A manager approves refunds over 100." }, { status: 202 }))
      },
    })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => row.ownerId,
      fields: {
        id: data(z.number()),
        ownerId: textField(),
        total: numberField({ required: true }),
        status: textField(),
      },
    })
    const refund = defineAction<Order>(orders, { id: "orders.refund", request: { path: "{id}/refund" } })
    const app = defineApp({ resources: [orders], actions: [refund] })
    const result = await app.as(manager).run(refund, { on: own })
    expect(result).toMatchObject({
      ok: false,
      reason: ActionFailure.pending,
      message: "A manager approves refunds over 100.",
    })
    expect(sent).toEqual(["POST /api/orders/1/refund"])
  })
})
