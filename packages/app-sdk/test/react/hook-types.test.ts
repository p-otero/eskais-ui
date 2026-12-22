import { describe, expectTypeOf, test } from "vitest"

import type { Action } from "../../src/action/action.ts"
import type { ActionResult } from "../../src/action/action-result.ts"
import type { BulkResult } from "../../src/action/bulk.ts"
import type { ActionOn } from "../../src/action/action-on.ts"
import type { TenantRecord } from "../../src/tenant/tenant.ts"
import type { Refused } from "../../src/core/decision.ts"
import type { ActionFailure } from "../../src/action/action-result.ts"
import type { runAction } from "../../src/react/entry/blocks.ts"
import type { useActionDialog, useActionForm, useBulkAction } from "../../src/react/index.ts"
import type { useTenant } from "../../src/react/entry/settings.ts"

type Order = { id: number; total: number }
type Discount = { percent: number }

describe("a hook's run takes the action's input", () => {
  test("useActionDialog", () => {
    type Dialog = ReturnType<typeof useActionDialog<Order, Discount, Order, "quota">>
    expectTypeOf<Parameters<Dialog["run"]>>().toEqualTypeOf<[input: Discount]>()
    expectTypeOf<ReturnType<Dialog["run"]>>().toEqualTypeOf<Promise<ActionResult<Order, "quota">>>()
    type Plain = ReturnType<typeof useActionDialog<Order, void, Order>>
    expectTypeOf<Parameters<Plain["run"]>>().toEqualTypeOf<[input?: void]>()
  })

  test("useBulkAction", () => {
    type Bulk = ReturnType<typeof useBulkAction<Order, Discount>>
    expectTypeOf<Parameters<Bulk["retryFailed"]>>().toEqualTypeOf<[input: Discount]>()
    expectTypeOf<Parameters<Bulk["run"]>[0]>().toEqualTypeOf<ActionOn<Order>>()
    expectTypeOf<Parameters<Bulk["run"]>[1]>().toEqualTypeOf<Discount>()
    expectTypeOf<ReturnType<Bulk["run"]>>().toEqualTypeOf<Promise<ActionResult<BulkResult<Order>>>>()
  })

  test("runAction", () => {
    type Options = Parameters<typeof runAction<Order, Discount, Order>>[2]
    expectTypeOf<Options["input"]>().toEqualTypeOf<Discount>()
    expectTypeOf<Options["on"]>().toEqualTypeOf<ActionOn<Order> | undefined>()
    expectTypeOf<Parameters<typeof runAction<Order, Discount, Order>>[1]>().toEqualTypeOf<
      Action<Order, Discount, Order>
    >()
  })
  test("useActionForm's submit resolves run's result with the form's words", () => {
    type Form = ReturnType<typeof useActionForm<Order, Discount, Order, "quota">>
    type Sent = Awaited<ReturnType<Form["submit"]>>
    expectTypeOf<Extract<Sent, { ok: true }>["value"]>().toEqualTypeOf<Order>()
    expectTypeOf<Exclude<Sent, { ok: true }>["reason"]>().toEqualTypeOf<ActionFailure | "quota">()
    expectTypeOf<Extract<Sent, { reason: typeof ActionFailure.denied }>["decision"]>().toEqualTypeOf<Refused>()
    expectTypeOf<Extract<Sent, { reason: typeof ActionFailure.pending }>["message"]>().toEqualTypeOf<string>()
    expectTypeOf<Exclude<Sent, { ok: true }>["root"]>().toEqualTypeOf<string | undefined>()
  })

  test("useTenant switches by the tenant's id", () => {
    type Team = TenantRecord & { plan: string }
    type State = ReturnType<typeof useTenant<Team, unknown>>
    expectTypeOf<Parameters<State["checkSwitch"]>>().toEqualTypeOf<[id: string]>()
  })
})
