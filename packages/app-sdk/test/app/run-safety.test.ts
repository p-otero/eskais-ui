import { QueryClient } from "@tanstack/react-query"
import { z } from "zod"
import { describe, expect, test } from "vitest"

import {
  ActionFailure,
  ActionScope,
  appTools,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  ResourceAction,
  textField,
} from "../../src/index.ts"
import { Concurrency } from "../../src/core/constants.ts"
import { createActionDialog } from "../../src/react/action-dialog-controller.ts"

const order = z.object({ id: z.number(), status: z.string(), total: z.number() })
type Order = z.infer<typeof order>
type User = { id: number; permissions: string[] }
const clerk: User = { id: 2, permissions: [] }
const other: User = { id: 3, permissions: [] }

function ordersOf() {
  const service = memoryService(order, {
    rows: [
      { id: 1, status: "pending", total: 40 },
      { id: 2, status: "locked", total: 90 },
    ],
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.status,
    fields: {
      id: data(z.number()),
      status: textField(),
      total: numberField({ required: true }),
    },
    can: { update: ({ row }) => row?.status !== "locked" || { allowed: false, reason: "The order is locked." } },
  })
  return { service, orders }
}

const locked = (service: { rows(): readonly Order[] }) => service.rows().find((row) => row.id === 2)

describe("a run decides on every row it touches", () => {
  test("ids in an array are read and decided on, as one id is", async () => {
    const { service, orders } = ordersOf()
    const app = defineApp({ resources: [orders] })
    const one = await app.as(clerk).run([ResourceAction.update, orders], { on: 2, input: { total: 1 } })
    const many = await app.as(clerk).run([ResourceAction.update, orders], { on: [1, 2], input: { total: 1 } })
    expect(one).toMatchObject({ ok: false, message: "The order is locked." })
    expect(many).toMatchObject({ ok: false, reason: ActionFailure.denied })
    expect(locked(service)?.total).toBe(90)
    expect(service.rows().find((row) => row.id === 1)?.total).toBe(40)
  })

  test("check decides on the rows it's given, as the run over their ids does", async () => {
    const { service, orders } = ordersOf()
    const app = defineApp({ resources: [orders] })
    const me = app.as(clerk)
    const [pending, held] = service.rows()
    expect(me.check([ResourceAction.update, orders], { on: held! })).toMatchObject({ kind: DecisionKind.denied })
    expect(me.check([ResourceAction.update, orders], { on: [pending!, held!] })).toMatchObject({
      kind: DecisionKind.denied,
    })
    expect(me.check([ResourceAction.update, orders], { on: pending! })).toEqual({ kind: DecisionKind.allowed })
    const ran = await me.run([ResourceAction.update, orders], { on: 2, input: { total: 7 } })
    expect(ran).toMatchObject({ ok: false, reason: ActionFailure.denied })
  })

  test("an action's run keeps the denial's own sentence", async () => {
    const { orders } = ordersOf()
    const refund = defineAction(orders, {
      id: "orders.refund",
      can: ({ has }) => has("orders.refund"),
      run: () => Promise.resolve("refunded"),
    })
    const app = defineApp({ resources: [orders], actions: [refund] })
    const checked = app.as(clerk).check(refund, { on: { id: 1, status: "pending", total: 40 } })
    const ran = await app.as(clerk).run(refund, { on: 1 })
    expect(ran).toMatchObject({ ok: false, reason: ActionFailure.denied })
    expect(checked.kind === DecisionKind.denied && checked.reason).toBeTruthy()
    expect(!ran.ok && ran.reason === ActionFailure.denied && ran.decision.reason).toBe(
      checked.kind === DecisionKind.denied && checked.reason,
    )
  })
})

const slow =
  (seen: string[]) =>
  (_row: Order, _input: void, { signal }: { signal: AbortSignal }) =>
    new Promise<string>((done, fail) => {
      const timer = setTimeout(() => {
        seen.push("done")
        done("ok")
      }, 20)
      signal.addEventListener("abort", () => {
        clearTimeout(timer)
        seen.push("aborted")
        fail(new Error("aborted"))
      })
    })

describe("concurrency is each caller's own", () => {
  test("block: two people run at once, and one person's identical calls join", async () => {
    const { orders } = ordersOf()
    const seen: string[] = []
    const mark = defineAction(orders, { id: "orders.mark", scope: ActionScope.row, run: slow(seen) })
    const app = defineApp({ resources: [orders], actions: [mark] })
    const [a, b] = await Promise.all([app.as(clerk).run(mark, { on: 1 }), app.as(other).run(mark, { on: 2 })])
    expect([a.ok, b.ok]).toEqual([true, true])
    const [c, d] = await Promise.all([app.as(clerk).run(mark, { on: 1 }), app.as(clerk).run(mark, { on: 1 })])
    expect([c.ok, d.ok]).toEqual([true, true])
    expect(seen).toEqual(["done", "done", "done"])
  })

  test("switch: another person's run isn't aborted", async () => {
    const { orders } = ordersOf()
    const seen: string[] = []
    const act = defineAction(orders, {
      id: "orders.sw",
      concurrency: Concurrency.switch,
      run: slow(seen),
    })
    const app = defineApp({ resources: [orders], actions: [act] })
    const [a, b] = await Promise.all([app.as(clerk).run(act, { on: 1 }), app.as(other).run(act, { on: 1 })])
    expect([a.ok, b.ok]).toEqual([true, true])
    expect(seen).toEqual(["done", "done"])
  })
})

describe("appTools takes ids only", () => {
  test("a row an agent writes out is refused, and can reads the stored one", async () => {
    const { service, orders } = ordersOf()
    const refund = defineAction(orders, {
      id: "orders.refund",
      can: ({ row }) => row?.status !== "locked",
      run: () => Promise.resolve("refunded"),
    })
    const app = defineApp({ resources: [orders], actions: [refund] })
    const { tools } = appTools(app.as(clerk, { agent: { id: "bot" } }))
    const run = tools.find((tool) => tool.name === "app_run")
    const forged = await run?.execute({ id: "orders.refund", on: { id: 2, status: "pending", total: 90 } })
    expect(forged).toMatchObject({ ok: false, decision: { kind: "denied" } })
    expect(await run?.execute({ id: "orders.refund", on: 2 })).toMatchObject({ ok: false })
    expect(await run?.execute({ id: "orders.update", on: [2], input: { total: 0 } })).toMatchObject({ ok: false })
    expect(locked(service)?.total).toBe(90)
  })
})

describe("a run that went through resolves ok whatever the app's own callback does", () => {
  test("an onSuccess that throws is reported, and the dialog's run still resolves", async () => {
    const reported: unknown[] = []
    const original: unknown = Reflect.get(globalThis, "reportError")
    Reflect.set(globalThis, "reportError", (error: unknown) => reported.push(error))
    try {
      const action = defineAction<void, string>({ id: "dialog.thrower", run: () => Promise.resolve("done") })
      const dialog = createActionDialog(action, {
        client: new QueryClient(),
        onSuccess: () => {
          throw new Error("the app's bug")
        },
      })
      await expect(dialog.run()).resolves.toMatchObject({ ok: true, value: "done" })
      expect(reported).toHaveLength(1)
    } finally {
      Reflect.set(globalThis, "reportError", original)
    }
  })
})
