import { act, renderHook } from "@testing-library/react"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionFailure,
  choiceField,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineResource,
  defineValues,
  memoryService,
  numberField,
} from "../../src/index.ts"
import { useActionForm } from "../../src/react/index.ts"
import { useSelection } from "../../src/react/hooks/use-selection.ts"

const order = z.object({ id: z.number(), status: z.enum(["pending", "paid"]), total: z.number() })
type Order = z.infer<typeof order>
type User = { id: number }

const pending: Order = { id: 1, status: "pending", total: 40 }
const paid: Order = { id: 2, status: "paid", total: 90 }
const rows: Order[] = [pending, paid, { id: 3, status: "pending", total: 10 }]

function shop() {
  const orders = defineResource("loose-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ pending: "Pending", paid: "Paid" }), { required: true }),
      total: numberField({ required: true }),
    },
  })
  const done: number[] = []
  const markPaid = defineAction(orders, {
    id: "looseOrders.markPaid",
    can: ({ row }) => row?.status !== "paid" || { allowed: false, reason: "Already paid." },
    run: (row) => {
      done.push(row.id)
      return Promise.resolve()
    },
  })
  const app = defineApp({ resources: [orders], actions: [markPaid] })
  return { app, markPaid, done }
}

const clerk: User = { id: 2 }

describe("useActionForm with no DataLayer", () => {
  test("decides and runs as the actor it's given, on its own QueryClient", async () => {
    const { app, markPaid, done } = shop()
    const { result, rerender } = renderHook(
      ({ on }: { on: Order }) => useActionForm(markPaid, { on, as: app.as(clerk) }),
      {
        initialProps: { on: paid },
      },
    )
    expect(result.current.decision).toMatchObject({ kind: DecisionKind.denied, reason: "Already paid." })
    expect(result.current.props.disabled).toBe(true)
    rerender({ on: pending })
    expect(result.current.decision.kind).toBe(DecisionKind.allowed)
    let outcome: Awaited<ReturnType<typeof result.current.submit>> | undefined
    await act(async () => {
      outcome = await result.current.submit(undefined)
    })
    expect(outcome?.ok).toBe(true)
    expect(done).toEqual([1])
  })

  test("an agent runs only what its grant allows, as app.as(user).run does", async () => {
    const { app, markPaid, done } = shop()
    const agent = app.as(clerk, { agent: { id: "assistant", name: "Assistant", grant: ["looseOrders.export"] } })
    const { result } = renderHook(() => useActionForm(markPaid, { on: pending, as: agent }))
    let outcome: Awaited<ReturnType<typeof result.current.submit>> | undefined
    await act(async () => {
      outcome = await result.current.submit(undefined)
    })
    const direct = await agent.run(markPaid, { on: pending })
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.denied, decision: { kind: DecisionKind.denied } })
    expect(direct).toMatchObject({
      ok: false,
      reason: ActionFailure.denied,
      message: outcome?.ok === false ? outcome.message : "",
    })
    expect(done).toEqual([])
  })
})

describe("useSelection", () => {
  test("toggles rows, all of them, and keeps the ids of rows no longer given", () => {
    const { result, rerender } = renderHook(({ shown }: { shown: Order[] }) => useSelection(shown), {
      initialProps: { shown: rows },
    })
    expect(result.current).toMatchObject({ ids: [], rows: [], all: false, some: false })
    act(() => {
      result.current.toggle(paid)
    })
    expect(result.current).toMatchObject({ ids: ["2"], rows: [paid], all: false, some: true })
    expect(result.current.has(paid)).toBe(true)
    act(() => {
      result.current.toggleAll()
    })
    expect(result.current).toMatchObject({ rows, all: true, some: false })
    rerender({ shown: [pending] })
    expect(result.current).toMatchObject({ ids: ["2", "1", "3"], rows: [pending], all: true })
    act(() => {
      result.current.toggleAll()
    })
    expect(result.current.ids).toEqual(["2", "3"])
    act(() => {
      result.current.clear()
    })
    expect(result.current.ids).toEqual([])
  })

  test("its select is a bulk action's selection, and `id` reads rows without one", () => {
    const named = [{ code: "a" }, { code: "b" }]
    const { result } = renderHook(() => useSelection(named, { id: (row) => row.code }))
    act(() => {
      result.current.select(["b"])
    })
    expect(result.current.rows).toEqual([{ code: "b" }])
  })
})
