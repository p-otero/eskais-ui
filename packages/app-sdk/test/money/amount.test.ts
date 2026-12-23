import { describe, expect, it } from "vitest"

import {
  currencyDigits,
  fromMinorUnits,
  minorUnitsText,
  shownAmount,
  storedAmount,
  toMinorUnits,
} from "../../src/entry/blocks.ts"
import { currencyOf } from "../../src/index.ts"
import { maxMinorUnits } from "../../src/money/amount.ts"

describe("minor units", () => {
  it("takes each currency's decimals from ISO 4217", () => {
    expect(
      ["EUR", "USD", "JPY", "KRW", "BHD", "KWD", "IQD", "RSD", "CLF", "eur", undefined].map(currencyDigits),
    ).toEqual([2, 2, 0, 0, 3, 3, 3, 2, 4, 2, 2])
  })

  it.each([
    [12.34, "EUR", 1234],
    [1.005, "BHD", 1005],
    [8.2, "EUR", 820],
    [1.15, "EUR", 115],
    [0.29, "EUR", 29],
    [4.35, "EUR", 435],
    [1.1, "EUR", 110],
    [0.07, "EUR", 7],
    [-19.99, "EUR", -1999],
    [0, "EUR", 0],
    [1234, "JPY", 1234],
    [0.001, "KWD", 1],
    [0.0001, "CLF", 1],
    [1e21, "JPY", 1e21],
    [1e-7, "EUR", 1e-5],
    [9_999_999_999_999.99, "EUR", 999_999_999_999_999],
  ])("moves the point of %d %s exactly", (shown, currency, stored) => {
    expect(toMinorUnits(shown, currency)).toBe(stored)
    expect(fromMinorUnits(stored, currency)).toBe(shown)
  })

  it("keeps the decimals a currency doesn't have, for a check to refuse", () => {
    expect(toMinorUnits(1.005, "EUR")).toBe(100.5)
    expect(toMinorUnits(10.5, "JPY")).toBe(10.5)
    expect(toMinorUnits(12.340_000_000_001, "EUR")).toBe(1234.000_000_000_1)
  })

  it("drops what arithmetic leaves past a number's own digits", () => {
    expect(toMinorUnits(0.1 + 0.2, "EUR")).toBe(30)
    expect(toMinorUnits(1.005 + 1, "BHD")).toBe(2005)
    expect(toMinorUnits(1.1 * 3, "EUR")).toBe(330)
    expect(toMinorUnits(9_007_199_254_740_991, "JPY")).toBe(9_007_199_254_740_991)
  })

  it("reads back every whole amount it stores, for each number of decimals and up to the limit", () => {
    const wrong: string[] = []
    let seed = 7
    const next = () => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed / 2_147_483_647
    }
    for (const currency of ["JPY", "EUR", "BHD", "CLF"]) {
      for (let cents = -2000; cents <= 2000; cents += 1)
        expect(toMinorUnits(fromMinorUnits(cents, currency), currency)).toBe(cents === 0 ? 0 : cents)
      for (let index = 0; index < 20_000; index += 1) {
        const cents = Math.round((next() - 0.5) * 2 * maxMinorUnits * 10 ** -Math.floor(next() * 15))
        const back = toMinorUnits(fromMinorUnits(cents, currency), currency)
        if (back !== cents) wrong.push(`${String(cents)} ${currency} is ${String(back)}`)
      }
      expect(toMinorUnits(fromMinorUnits(maxMinorUnits, currency), currency)).toBe(maxMinorUnits)
    }
    expect(wrong).toEqual([])
  })

  it("stores what's typed to the cent, for every price up to 2 000", () => {
    const wrong: string[] = []
    for (let cents = 0; cents <= 200_000; cents += 1) {
      const typed = `${String(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, "0")}`
      if (toMinorUnits(Number(typed), "EUR") !== cents) wrong.push(typed)
    }
    expect(wrong).toEqual([])
  })

  it("writes text Intl prints without a detour through a number", () => {
    expect(minorUnitsText(1234, "EUR")).toBe("1234e-2")
    const big = new Intl.NumberFormat("en", { minimumFractionDigits: 2 }).format(
      minorUnitsText(9_007_199_254_740_991, "EUR"),
    )
    expect(big).toBe("90,071,992,547,409.91")
  })

  it("leaves what isn't an amount in minor units alone", () => {
    expect(shownAmount({ currency: "EUR" }, 1234)).toBe(1234)
    expect(shownAmount({ currency: "EUR", minorUnits: true }, null)).toBeNull()
    expect(storedAmount({ currency: "EUR", minorUnits: true }, "12.34")).toBe("12.34")
    expect(shownAmount({ minorUnits: true }, Number.NaN)).toBeNaN()
  })

  it("asks a currency function with the row and the record it's in", () => {
    const amount = {
      minorUnits: true,
      currency: (row: unknown, record?: unknown) => (row === record ? "JPY" : "BHD"),
    }
    expect(currencyOf(amount, {})).toBe("JPY")
    expect(shownAmount(amount, 1234, {}, {})).toBe(1.234)
  })
})
