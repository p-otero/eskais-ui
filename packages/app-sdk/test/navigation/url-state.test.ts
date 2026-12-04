import { describe, expect, test } from "vitest"
import { z } from "zod"

import { defineUrlState } from "../../src/index.ts"

const Period = { week: "week", month: "month", year: "year" } as const

const dashboard = z.object({
  period: z.enum(Period).default(Period.month),
  status: z.array(z.enum(["pending", "paid"])).default([]),
  minTotal: z.number().optional(),
  archived: z.boolean().default(false),
  q: z.string().optional(),
})

describe("defineUrlState", () => {
  test("reads each param by the schema's type, with defaults for what's missing", () => {
    const state = defineUrlState(dashboard)
    expect(state.parse("?period=week&status=pending&status=paid&minTotal=100&archived=true")).toEqual({
      period: Period.week,
      status: ["pending", "paid"],
      minTotal: 100,
      archived: true,
    })
    expect(state.parse("")).toEqual({ period: Period.month, status: [], archived: false })
  })

  test("drops a param the schema rejects, keeping the others", () => {
    const state = defineUrlState(dashboard)
    expect(state.parse("?period=decade&minTotal=lots&q=acme")).toEqual({
      period: Period.month,
      status: [],
      archived: false,
      q: "acme",
    })
  })

  test("reads a Next.js page's searchParams the same as the query string", () => {
    const state = defineUrlState(dashboard)
    const next = { period: "year", status: ["paid"], other: undefined }
    expect(state.parse(next)).toEqual(state.parse("?period=year&status=paid"))
  })

  test("writes only what differs from the defaults and keeps other params", () => {
    const state = defineUrlState(dashboard)
    const values = state.parse("?period=week")
    expect(state.write({ ...values, status: ["paid"] }, "?tab=2&period=week")).toBe("?tab=2&period=week&status=paid")
    expect(state.write(state.defaults(), "?period=week")).toBe("")
  })

  test("a key prefixes its params, so two states share a page", () => {
    const orders = defineUrlState(dashboard, { key: "orders" })
    expect(orders.parse("?orders.period=year&period=week").period).toBe(Period.year)
    expect(orders.write({ ...orders.defaults(), period: Period.week }, "?period=year")).toBe(
      "?period=year&orders.period=week",
    )
  })

  test("a field with neither a default nor optional can't come from an empty URL", () => {
    expect(() => defineUrlState(z.object({ tab: z.string() })).parse("")).toThrow(/tab/)
  })
})
