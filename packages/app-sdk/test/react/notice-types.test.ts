import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import {
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  memoryService,
  numberField,
  type ActionResult,
} from "../../src/index.ts"
import type {
  ActionDone,
  useBulkActions,
  useNoticedAction,
  useRowActions,
  useToolbarActions,
} from "../../src/react/index.ts"
import type { runActionNow } from "../../src/react/index.ts"
import { doneOf } from "../../src/action/action-done.ts"

const OrderError = { archived: "archived" } as const

const order = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof order>

const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => String(row.id),
  fields: {
    id: data(z.number()),
    total: numberField({ required: true }),
  },
})
const markPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  batch: () => Promise.resolve(),
})
const archive = defineAction(orders, {
  id: "orders.archive",
  error: { archived: "Already archived." },
  run: () => Promise.resolve(3),
})

type Listed = typeof markPaid | typeof archive

describe("the notice path keeps the action's result", () => {
  test("one action: useNoticedAction and runActionNow give its result to run and onSuccess", () => {
    type Options = Parameters<typeof useNoticedAction<Order, void, number, typeof OrderError.archived>>[1]
    expectTypeOf<Parameters<NonNullable<Options["onSuccess"]>>[0]["result"]>().toEqualTypeOf<number>()
    type State = ReturnType<typeof useNoticedAction<Order, void, number, typeof OrderError.archived>>
    expectTypeOf<ReturnType<State["run"]>>().toEqualTypeOf<Promise<number>>()
    type Now = typeof runActionNow<Order, void, number, typeof OrderError.archived>
    expectTypeOf<Parameters<NonNullable<Parameters<Now>[1]["onSuccess"]>>[0]["result"]>().toEqualTypeOf<number>()
    expectTypeOf<ReturnType<Now>>().toEqualTypeOf<Promise<ActionResult<number, typeof OrderError.archived>>>()
  })

  test("a list: onSuccess gets which action ran, and is(action) narrows the result", () => {
    const onSuccess = (done: ActionDone<Listed>) => {
      expectTypeOf(done.id).toEqualTypeOf<string>()
      if (done.is(markPaid)) expectTypeOf(done.result.succeeded).toExtend<readonly Order[]>()
      if (done.is(archive)) expectTypeOf(done.result).toEqualTypeOf<number>()
    }
    expectTypeOf(onSuccess).parameter(0).toEqualTypeOf<ActionDone<Listed>>()
  })

  test("a list of actions with explicit type arguments: is(action) narrows the result", () => {
    const refund = defineAction<Order, undefined, { refunded: number }>(orders, {
      id: "orders.refund",
      run: () => Promise.resolve({ refunded: 1 }),
    })
    const remind = defineAction<Order, undefined, Date>(orders, {
      id: "orders.remind",
      run: () => Promise.resolve(new Date()),
    })
    const onSuccess = (done: ActionDone<typeof refund | typeof remind>) => {
      expectTypeOf(done.id).toEqualTypeOf<string>()
      if (done.is(refund)) expectTypeOf(done.result).toEqualTypeOf<{ refunded: number }>()
      if (done.is(remind)) expectTypeOf(done.result).toEqualTypeOf<Date>()
    }
    expectTypeOf(onSuccess).parameter(0).toEqualTypeOf<ActionDone<typeof refund | typeof remind>>()
  })

  test("useRowActions, useToolbarActions and useBulkActions type onSuccess from the actions they're given", () => {
    type Row = NonNullable<Parameters<typeof useRowActions<Order, number, unknown, Listed>>[3]>["onSuccess"]
    expectTypeOf<NonNullable<Row>>().toEqualTypeOf<(done: ActionDone<Listed>) => void>()
    type Toolbar = NonNullable<Parameters<typeof useToolbarActions<Order, number, unknown, Listed>>[2]>["onSuccess"]
    expectTypeOf<NonNullable<Toolbar>>().toEqualTypeOf<(done: ActionDone<Listed>) => void>()
    type Bulk = NonNullable<Parameters<typeof useBulkActions<Order, number, unknown, Listed>>[4]>["onSuccess"]
    expectTypeOf<NonNullable<Bulk>>().toEqualTypeOf<(done: ActionDone<Listed>) => void>()
  })

  test("is(action) says which action ran", () => {
    const done = doneOf<Listed>(markPaid, { paidAt: "2026-12-17" })
    expect(done).toMatchObject({ action: markPaid, id: markPaid.id, result: { paidAt: "2026-12-17" } })
    expect(done.is(markPaid)).toBe(true)
    expect(done.is(archive)).toBe(false)
  })
})
