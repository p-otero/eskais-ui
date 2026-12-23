import { z } from "zod"
import { describe, expect, test, vi } from "vitest"

import {
  ActionFailure,
  choiceField,
  createSession,
  data,
  DecisionKind,
  decisionOf,
  defineAction,
  defineApp,
  defineResource,
  defineValues,
  httpServiceError,
  memoryService,
  numberField,
  RefusalKind,
  ServiceFailure,
  ActionRefusedError,
  type AppActor,
} from "../../src/index.ts"

const order = z.object({ id: z.number(), state: z.enum(["open", "paid"]), total: z.number() })
type Order = z.infer<typeof order>
type Me = { id: number; permissions: readonly string[] }

const ana: Me = { id: 1, permissions: ["orders.read", "orders.write", "orders.refund"] }
const bo: Me = { id: 2, permissions: ["orders.read"] }
const paid: Order = { id: 7, state: "paid", total: 90 }
const open: Order = { id: 8, state: "open", total: 40 }

function shop(failure?: () => Error | undefined) {
  const service = memoryService(order, { rows: [paid, open] })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      state: choiceField(defineValues({ open: "Open", paid: "Paid" }), { required: true }),
      total: numberField({ required: true }),
    },
    can: {
      list: ({ has }) => has("orders.read"),
      get: ({ has }) => has("orders.read"),
      update: ({ has }) => has("orders.write"),
    },
  })
  const refunded: number[] = []
  const refund = defineAction(orders, {
    id: "orders.refund",
    can: ({ has }) => has("orders.refund"),
    run: (row) => {
      const thrown = failure?.()
      if (thrown !== undefined) return Promise.reject(thrown)
      refunded.push(row.id)
      return Promise.resolve()
    },
  })
  return { orders, refund, refunded, service }
}

const forbidden = (body?: unknown) => new ServiceFailure(httpServiceError(403, body))

describe("permission names the server sends", () => {
  test("a name the person lacks is refused before the request, with the app's sentence and what answered as the rule", () => {
    const { orders, refund } = shop()
    const app = defineApp<Me>({
      resources: [orders],
      actions: [refund],
      permissions: { ordersRead: "orders.read", ordersWrite: "orders.write", ordersRefund: "orders.refund" },
    })
    expect(app.permissions).toEqual({
      ordersRead: "orders.read",
      ordersWrite: "orders.write",
      ordersRefund: "orders.refund",
    })
    expect(app.as(ana).has("orders.refund")).toBe(true)
    expect(app.as(ana).check(refund, { on: paid })).toEqual({ kind: DecisionKind.allowed })
    expect(app.as(bo).check(refund, { on: paid })).toEqual({
      kind: DecisionKind.denied,
      code: RefusalKind.refused,
      reason: "You don't have permission",
      rule: "orders.refund:can",
    })
    expect(app.as(bo).check(["list", orders])).toEqual({ kind: DecisionKind.allowed })
    expect(app.as(bo).check(["update", orders], { on: open })).toMatchObject({ rule: "orders:can" })
    expect(app.as(null).check(["get", orders])).toMatchObject({ rule: "orders:can" })
  })

  test("a run over an id refuses on a missing permission before its request", async () => {
    const { orders, refund, refunded, service } = shop()
    const update = vi.spyOn(service, "update")
    const app = defineApp<Me>({ resources: [orders], actions: [refund] })
    expect(await app.as(bo).run(refund, { on: paid.id })).toMatchObject({
      ok: false,
      reason: ActionFailure.denied,
      decision: { rule: "orders.refund:can" },
    })
    expect(await app.as(bo).run(["update", orders], { on: open.id, input: { total: 1 } })).toMatchObject({
      ok: false,
      decision: { rule: "orders:can" },
    })
    expect(refunded).toEqual([])
    expect(update).not.toHaveBeenCalled()
    expect(await app.as(ana).run(refund, { on: paid.id })).toMatchObject({ ok: true })
    expect(refunded).toEqual([paid.id])
  })

  test("the person's agent holds no more than the person", () => {
    const { orders, refund } = shop()
    const app = defineApp<Me>({ resources: [orders], actions: [refund] })
    const agent = app.as(bo, { agent: { id: "assistant", name: "Assistant", grant: ["orders.refund"] } })
    expect(agent.check(refund, { on: paid })).toMatchObject({ rule: "orders.refund:can" })
  })

  test("a session given its permissions holds those over the user's own", () => {
    const session = createSession({ user: ana, permissions: ["orders.read"] })
    expect(session.has("orders.read")).toBe(true)
    expect(session.has("orders.refund")).toBe(false)
    expect(createSession({ user: ana }).has("orders.refund")).toBe(true)
    expect(createSession({ user: null }).has("orders.read")).toBe(false)
  })
})

describe("a 403 is the server's decision", () => {
  test("with the server's sentence, rule `server`, for a person and an agent alike", async () => {
    const { orders, refund, refunded } = shop(() => forbidden({ reason: "Refunds are closed on Sundays." }))
    const app = defineApp<Me>({ resources: [orders], actions: [refund] })
    const refusal = (actor: AppActor) => actor.run(refund, { on: paid })
    const person = await refusal(app.as(ana))
    const agent = await refusal(app.as(ana, { agent: { id: "assistant", name: "Assistant" } }))
    for (const result of [person, agent]) {
      expect(result.ok || result.error.cause).toBeInstanceOf(ActionRefusedError)
      expect(result.ok || decisionOf(result.error.cause)).toEqual({
        kind: DecisionKind.denied,
        code: RefusalKind.refused,
        reason: "Refunds are closed on Sundays.",
        rule: "server",
      })
    }
    expect(refunded).toEqual([])
  })

  test("a body that is a decision is taken as it is; a bare 403 has the app's sentence", async () => {
    const limit = { kind: DecisionKind.denied, code: RefusalKind.refused, reason: "Over the limit.", rule: "limit" }
    const bodies: unknown[] = [limit, undefined]
    const { orders, refund } = shop(() => forbidden(bodies.shift()))
    const app = defineApp<Me>({ resources: [orders], actions: [refund] })
    expect(await app.as(ana).run(refund, { on: paid })).toMatchObject({ decision: limit })
    expect(await app.as(ana).run(refund, { on: paid })).toMatchObject({
      decision: { kind: DecisionKind.denied, reason: "You don't have permission", rule: "server" },
    })
  })

  test("a 401 is no decision: the session ended", async () => {
    const { orders, refund } = shop(() => new ServiceFailure(httpServiceError(401, { message: "Signed out." })))
    const app = defineApp<Me>({ resources: [orders], actions: [refund] })
    const result = await app.as(ana).run(refund, { on: paid })
    expect(result).toMatchObject({ ok: false, reason: ActionFailure.unexpected, error: { status: 401 } })
    expect(result.ok || decisionOf(result.error.cause)).toBeUndefined()
  })

  test("a resource's verb run as someone refuses on a 403 the same way", async () => {
    const { orders, service } = shop()
    service.update = () => Promise.reject(forbidden({ message: "Closed for the day." }))
    const app = defineApp<Me>({ resources: [orders] })
    const result = await app.as(ana).run(["update", orders], { on: 8, input: { total: 1 } })
    expect(result).toMatchObject({ ok: false, decision: { reason: "Closed for the day.", rule: "server" } })
    expect(result.ok || result.error.cause).toMatchObject({ action: "orders.update" })
  })
})
