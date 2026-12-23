import { z } from "zod"
import { describe, expect, test } from "vitest"

import {
  ActionFailure,
  ActorKind,
  choiceField,
  data,
  DecisionKind,
  defineApp,
  defineBulkAction,
  defineResource,
  defineValues,
  memoryService,
  numberField,
  ResourceAction,
  ActionRefusedError,
} from "../../src/index.ts"

const order = z.object({ id: z.number(), status: z.enum(["pending", "paid"]), total: z.number() })
type Order = z.infer<typeof order>

type User = { id: number; permissions: string[] }

function shop() {
  const seed: Order[] = [
    { id: 1, status: "pending", total: 40 },
    { id: 2, status: "paid", total: 90 },
  ]
  const service = memoryService(order, { rows: seed })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ pending: "Pending", paid: "Paid" }), { required: true }),
      total: numberField({ required: true }),
    },
    can: { remove: ({ has }) => has("orders.remove") || { allowed: false, reason: "Managers only." } },
  })
  const paid: number[] = []
  const markPaid = defineBulkAction(orders, {
    id: "orders.markPaid",
    can: ({ row }) => row?.status !== "paid" || { allowed: false, reason: "Already paid." },
    batch: (rows) => {
      paid.push(...rows.map((row) => row.id))
      return Promise.resolve()
    },
  })
  const app = defineApp<User>({ resources: [orders], actions: [markPaid] })
  return { app, orders, markPaid, paid, service }
}

const manager: User = { id: 1, permissions: ["orders.remove"] }
const clerk: User = { id: 2, permissions: [] }

describe("app.as", () => {
  test("the same user object gives the same actor; another tenant or an agent gives another", () => {
    const { app } = shop()
    expect(app.as(manager)).toBe(app.as(manager))
    expect(app.as(null)).toBe(app.as(null))
    expect(app.as(manager, { tenant: "acme" })).not.toBe(app.as(manager))
    expect(app.as(manager, { tenant: "acme" }).tenant).toBe("acme")
    const agent = app.as(manager, { agent: { id: "assistant", name: "Assistant" } })
    expect(agent.kind).toBe(ActorKind.agent)
    expect(app.as(manager).kind).toBe(ActorKind.person)
    expect(agent).not.toBe(app.as(manager, { agent: { id: "assistant", name: "Assistant" } }))
  })

  test("a copy of the user gives the same actor; a change to the user gives a new one", () => {
    const { app } = shop()
    const actor = app.as(manager)
    expect(app.as({ ...manager })).toBe(actor)
    const promoted = app.as({ ...clerk, permissions: ["orders.remove"] })
    expect(promoted).not.toBe(app.as(clerk))
    expect(promoted.user).toEqual({ id: 2, permissions: ["orders.remove"] })
    expect(promoted.has("orders.remove")).toBe(true)
    expect(app.as(clerk).has("orders.remove")).toBe(false)
  })

  test("check answers a Decision for an action or a resource's verbs, on a row, rows or nothing", () => {
    const { app, orders, markPaid } = shop()
    const pending: Order = { id: 1, status: "pending", total: 40 }
    const paid: Order = { id: 2, status: "paid", total: 90 }
    expect(app.as(clerk).check(markPaid, { on: pending })).toEqual({ kind: DecisionKind.allowed })
    expect(app.as(clerk).check(markPaid, { on: paid })).toMatchObject({
      kind: DecisionKind.denied,
      reason: "Already paid.",
    })
    expect(app.as(clerk).check(markPaid, { on: [pending, paid] })).toMatchObject({ kind: DecisionKind.denied })
    expect(app.as(clerk).check([ResourceAction.remove, orders], { on: pending })).toMatchObject({
      kind: DecisionKind.denied,
      reason: "Managers only.",
    })
    expect(app.as(manager).check([[ResourceAction.update, ResourceAction.remove], orders]).kind).toBe(
      DecisionKind.allowed,
    )
  })

  test("run reads ids through the resource, runs the action, and refuses with the decision", async () => {
    const { app, orders, markPaid, paid, service } = shop()
    await app.as(clerk).run(markPaid, { on: 1 })
    expect(paid).toEqual([1])
    const refused = await app.as(clerk).run(markPaid, { on: 2 })
    expect(refused).toMatchObject({
      ok: false,
      reason: ActionFailure.denied,
      message: "Already paid.",
      decision: { kind: DecisionKind.denied, reason: "Already paid." },
    })
    expect(refused.ok || refused.error.cause).toBeInstanceOf(ActionRefusedError)

    expect(await app.as(clerk).run([ResourceAction.remove, orders], { on: 1 })).toMatchObject({
      ok: false,
      message: "Managers only.",
    })
    await app.as(manager).run([ResourceAction.update, orders], { on: 1, input: { status: "paid" } })
    expect(service.rows().find((row) => row.id === 1)?.status).toBe("paid")
  })

  test("an agent acts with its person's permissions, narrowed by its grant", () => {
    const { app, markPaid } = shop()
    const pending: Order = { id: 1, status: "pending", total: 40 }
    const paid: Order = { id: 2, status: "paid", total: 90 }
    const assistant = { id: "assistant", name: "Assistant" }
    expect(app.as(manager, { agent: assistant }).check(markPaid, { on: pending }).kind).toBe(DecisionKind.allowed)
    expect(app.as(manager, { agent: assistant }).check(markPaid, { on: paid })).toMatchObject({
      reason: "Already paid.",
    })
    const granted = app.as(clerk, { agent: { ...assistant, grant: ["orders.markPaid"] } })
    expect(granted.check(markPaid, { on: pending }).kind).toBe(DecisionKind.allowed)
    const readOnly = app.as(manager, { agent: { ...assistant, grant: { readOnly: true } } })
    expect(readOnly.check(markPaid, { on: pending }).kind).toBe(DecisionKind.denied)
  })
})
