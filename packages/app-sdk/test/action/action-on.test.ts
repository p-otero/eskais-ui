import { describe, expect, test } from "vitest"

import { actionTargetOf } from "../../src/entry/blocks.ts"
import { TargetKind } from "../../src/index.ts"

describe("actionTargetOf", () => {
  test("reads a row, rows, a list's selection and nothing as what an action runs on", () => {
    const row = { id: 1 }
    expect(actionTargetOf(row)).toEqual({ kind: TargetKind.row, row })
    expect(actionTargetOf([row])).toEqual({ kind: TargetKind.rows, rows: [row] })
    expect(actionTargetOf(undefined)).toEqual({ kind: TargetKind.none })
    const all = { kind: TargetKind.query, filter: {}, except: [], count: 3 }
    expect(actionTargetOf(all)).toBe(all)
  })

  test("refuses 0.12's target, which would otherwise run on the wrapper as if it were the row", () => {
    expect(() => actionTargetOf({ kind: TargetKind.row, row: { id: 1 } })).toThrow(/on: order/u)
    expect(() => actionTargetOf({ kind: TargetKind.none })).toThrow(TypeError)
  })
})
