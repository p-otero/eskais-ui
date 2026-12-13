import { describe, expect, test } from "vitest"

import { DateLength, defineLocale, format, plainDate } from "../../src/index.ts"

describe("plainDate", () => {
  test("checks and reads calendar days", () => {
    expect(plainDate.is("2026-12-06")).toBe(true)
    expect(plainDate.is("2026-02-30")).toBe(false)
    expect(plainDate.is("2026-1-6")).toBe(false)
    expect(plainDate.is(20261206)).toBe(false)
    expect(plainDate.parse("2026-12-06")).toBe("2026-12-06")
    expect(plainDate.parse(" 2026-12-06T23:30:00Z ")).toBe("2026-12-06")
    expect(plainDate.parse("2026-12-06 junk")).toBeUndefined()
    expect(plainDate.parse(undefined)).toBeUndefined()
  })

  test("today and the day of an instant follow the zone asked for, never the runtime's", () => {
    const lateInUtc = Date.UTC(2026, 11, 6, 2, 30)
    expect(plainDate.today("UTC", lateInUtc)).toBe("2026-12-06")
    expect(plainDate.today("America/Los_Angeles", lateInUtc)).toBe("2026-12-05")
    expect(plainDate.of(new Date(lateInUtc), "Asia/Tokyo")).toBe("2026-12-06")
    expect(plainDate.of("2026-12-31T23:30:00-05:00", "UTC")).toBe("2027-01-01")
  })

  test("adds days across months, years and daylight saving changes", () => {
    expect(plainDate.add("2026-12-31", 1)).toBe("2027-01-01")
    expect(plainDate.add("2026-03-01", -1)).toBe("2026-02-28")
    expect(plainDate.add("2026-03-28", 2)).toBe("2026-03-30")
    expect(plainDate.daysBetween("2026-12-06", "2027-01-05")).toBe(30)
    expect(plainDate.daysBetween("2026-12-06", "2026-12-01")).toBe(-5)
    expect(plainDate.weekday("2026-12-06")).toBe(0)
    expect(["2026-12-06", "2026-01-31", "2026-07-04"].toSorted(plainDate.compare)).toEqual([
      "2026-01-31",
      "2026-07-04",
      "2026-12-06",
    ])
    expect(() => plainDate.add("06/12/2026", 1)).toThrow(/YYYY-MM-DD/u)
  })
})

describe("fmt.day and fmt.date with a calendar day", () => {
  const west = format(defineLocale("en", { timeZone: "America/Los_Angeles" }))
  const east = format(defineLocale("es", { timeZone: "Pacific/Auckland" }))

  test("a YYYY-MM-DD never prints the day before west of UTC, nor the day after east of it", () => {
    expect(west.date("2026-12-06")).toBe("Dec 6, 2026")
    expect(west.day("2026-12-06")).toBe("Dec 6, 2026")
    expect(east.date("2026-12-06")).toBe("6 dic 2026")
    expect(west.day("2026-12-06", DateLength.full)).toBe("Sunday, December 6, 2026")
  })

  test("an instant prints the day it falls on in the formatter's zone", () => {
    const instant = Date.UTC(2026, 11, 6, 2, 30)
    expect(west.day(instant)).toBe("Dec 5, 2026")
    expect(west.date(instant)).toBe("Dec 5, 2026")
    expect(east.day(new Date(instant))).toBe("6 dic 2026")
  })
})
