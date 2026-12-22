import { expect, test } from "vitest"

import { withHeadroom } from "../tooling/perf/headroom.mjs"

test("perf:ci --update writes a size budget at the measure plus 1%, the rule a raised budget follows", () => {
  expect(withHeadroom(100)).toBe(101)
  expect(withHeadroom(205.4)).toBe(207.5)
  expect(withHeadroom(66.9)).toBe(67.6)
})
