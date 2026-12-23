import { checkAction } from "../src/entry/blocks.ts"
import { afterEach, describe, expect, test, vi } from "vitest"

import {
  TargetKind,
  DecisionKind,
  Hidden,
  RefusalKind,
  defineAction,
  defineApp,
  type Capability,
} from "../src/index.ts"

type Order = { id: number; can?: { refund?: Capability } }
const Permission = { ordersRefund: "orders.refund", ordersExport: "orders.export" } as const

const refund = defineAction<Order>()({
  id: "unknown.refund",
  can: ({ has, row }) => has(Permission.ordersRefund) && (row?.can?.refund ?? true),
  run: (order) => Promise.resolve(order.id),
})
const block = defineAction<Order>()({
  id: "unknown.block",
  can: ({ has }) => has(Permission.ordersRefund) || Hidden,
  run: () => Promise.resolve(),
})
const app = defineApp({ actions: [refund, block], permissions: Permission })
const clerk = app.as({ id: 1, permissions: [Permission.ordersRefund] })
const nobody = app.as({ id: 2, permissions: [] })
const none = { kind: TargetKind.none } as const
const everyOrder = { kind: TargetKind.query, filter: {}, except: [] } as const

afterEach(() => {
  vi.restoreAllMocks()
})

describe("a row action checked with no row (a header's button, ⌘K, an agent's list)", () => {
  test("asks `can` with `row: undefined` and keeps its answer", () => {
    const seen: unknown[] = []
    const strict = defineAction<Order>()({
      id: "unknown.strictRow",
      can: ({ has, row }) => {
        seen.push(row)
        return has(Permission.ordersRefund) && row?.can?.refund?.allowed === true
      },
      run: () => Promise.resolve(),
    })
    expect(nobody.check(refund)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.refused })
    expect(clerk.check(refund).kind).toBe(DecisionKind.allowed)
    expect(clerk.check(strict)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.refused })
    expect(seen).toEqual([undefined])
  })

  test("one that answers Hidden without reading the row isn't visible", () => {
    expect(block.visibleFor(none, { session: nobody })).toBe(false)
    expect(block.visibleFor(none, { session: clerk })).toBe(true)
  })
})

describe("a select-all (a query target)", () => {
  test("asks `can` once with no row, and sends nothing it refuses", () => {
    expect(checkAction(refund, everyOrder, { session: nobody })).toMatchObject({ kind: DecisionKind.denied })
    expect(checkAction(refund, everyOrder, { session: clerk }).kind).toBe(DecisionKind.allowed)
    expect(block.visibleFor(everyOrder, { session: nobody })).toBe(false)
  })
})

describe("a permission the app didn't declare", () => {
  test("is never held, whatever the backend sends, and asking for it warns once", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const typo = defineAction({
      id: "unknown.typo",
      can: ({ has }) => has("orders.exprt"),
      run: () => Promise.resolve(1),
    })
    const typed = defineApp({ actions: [typo], permissions: Permission })
    const all = typed.as({ id: 3, permissions: ["orders.exprt", Permission.ordersExport] })
    expect(all.check(typo).kind).toBe(DecisionKind.denied)
    all.check(typo)
    expect(warned.mock.calls.filter(([text]) => String(text).includes('"orders.exprt"'))).toHaveLength(1)
  })
})

describe("a row without its `can`", () => {
  test("is what the author's `can` makes of it, and a `can` that throws is unknown, never a crash", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    expect(clerk.check(refund, { on: { id: 9 } }).kind).toBe(DecisionKind.allowed)
    const strict = defineAction<Order>()({
      id: "unknown.strict",
      can: ({ row }) => row!.can!.refund!,
      run: () => Promise.resolve(),
    })
    expect(app.as(null).check(strict, { on: { id: 9 } })).toMatchObject({
      code: RefusalKind.unknown,
      reason: "This couldn't be checked",
    })
  })
})
