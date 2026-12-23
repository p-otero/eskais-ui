import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  appTools,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  textField,
  Oversight,
} from "../../src/index.ts"
import { AgentPolicy } from "../../src/core/constants.ts"

const order = z.object({ id: z.number(), state: z.string(), total: z.number() })
type Order = z.infer<typeof order>
const OrderState = { paid: "paid", open: "open" } as const

function setup() {
  const service = memoryService<Order, number>(order, {
    rows: [
      { id: 1, state: OrderState.paid, total: 30 },
      { id: 2, state: OrderState.open, total: 10 },
    ],
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.state,
    fields: {
      id: data(z.number()),
      state: textField(),
      total: numberField({ required: true }),
    },
  })
  const sent = vi.fn((rows: readonly Order[]) => Promise.resolve(rows.map((row) => row.id)))
  const refund = defineAction(orders, {
    id: "orders.refund",
    can: ({ row }) => row?.state === OrderState.paid || { allowed: false, reason: "Only paid orders refund." },
    run: (row) => sent([row]),
    agent: AgentPolicy.ask,
  })
  const archive = defineAction(orders, {
    id: "orders.archive",
    run: () => Promise.resolve("archived"),
  })
  const app = defineApp({ resources: [orders], actions: [refund, archive] })
  const me = app.as({ id: "ana" }, { agent: { id: "helper", name: "Helper" } })
  return { app, me, sent }
}

const tool = (tools: ReturnType<typeof appTools>, name: string) => {
  const found = tools.tools.find((each) => each.name === name)
  if (!found) throw new Error(`no ${name}`)
  return found
}

describe("appTools", () => {
  test("app_describe lists what exists, and with on each operation's decision for this agent", async () => {
    const { me } = setup()
    const described = await tool(appTools(me), "app_describe").execute({ resource: "orders", on: 2 })
    const own = await me.describe({ resource: "orders", on: 2 })
    expect(described).toEqual(own)
    expect(own.total).toBe(6)
    const refund = own.operations.find((operation) => operation.id === "orders.refund")
    expect(refund?.decision).toMatchObject({ kind: DecisionKind.denied, reason: "Only paid orders refund." })
    expect(await me.describe({ text: "archive" })).toMatchObject({ total: 1, operations: [{ id: "orders.archive" }] })
  })

  test("app_run reads rows by id, asks allow for what confirms, and answers the decision that stopped it", async () => {
    const { me, sent } = setup()
    const asked = vi.fn(() => true)
    const tools = appTools(me, { allow: asked })
    expect(await tool(tools, "app_run").execute({ id: "orders.archive", on: 2 })).toEqual({
      ok: true,
      result: "archived",
    })
    expect(asked).not.toHaveBeenCalled()
    expect(await tool(tools, "app_run").execute({ id: "orders.refund", on: 1 })).toEqual({ ok: true, result: [1] })
    expect(asked).toHaveBeenCalledWith(
      expect.objectContaining({ ref: "orders.refund", confirm: expect.any(String) as unknown }),
      expect.anything(),
    )
    const refused = await tool(tools, "app_run").execute({ id: "orders.refund", on: 2 })
    expect(refused).toMatchObject({
      ok: false,
      decision: { kind: DecisionKind.denied, reason: "Only paid orders refund." },
    })
    const unasked = await tool(appTools(me), "app_run").execute({ id: "orders.refund", on: 1 })
    expect(unasked).toMatchObject({
      ok: false,
      decision: { kind: DecisionKind.needsApproval, requirements: [{ kind: Oversight.confirm }] },
    })
    expect(sent).toHaveBeenCalledTimes(1)
    expect(await tool(tools, "app_run").execute({ id: "orders.nothing" })).toMatchObject({ ok: false })
  })

  test("register hands the tools to document.modelContext, and its return takes them back", () => {
    const { me } = setup()
    const tools = appTools(me)
    const registered: string[] = []
    let signal: AbortSignal | undefined
    vi.stubGlobal("document", {
      modelContext: {
        registerTool: (each: { name: string }, options: { signal: AbortSignal }) => {
          registered.push(each.name)
          signal = options.signal
          return Promise.resolve()
        },
      },
    })
    const unregister = tools.register()
    expect(registered).toEqual(["app_describe", "app_run"])
    unregister()
    expect(signal?.aborted).toBe(true)
    vi.unstubAllGlobals()
  })
})
