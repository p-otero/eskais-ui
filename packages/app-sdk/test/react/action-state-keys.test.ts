import { describe, expectTypeOf, test } from "vitest"

import type { ActionControllerActions, ActionState } from "../../src/react/index.ts"

describe("an action's public state", () => {
  test("has no key an app can't name", () => {
    expectTypeOf<Extract<keyof ActionState<number>, symbol>>().toEqualTypeOf<never>()
    expectTypeOf<Extract<keyof ActionControllerActions<number>, symbol>>().toEqualTypeOf<never>()
  })
})
