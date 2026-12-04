import { describe, expect, test } from "vitest"

import { defineLocale, format, formatMessage, ListJoin } from "../../src/index.ts"

const placed = Date.UTC(2026, 11, 3, 23, 30)

describe("format", () => {
  test("dates and times show in the locale's zone, never the runtime's", () => {
    const madrid = format(defineLocale("es", { timeZone: "Europe/Madrid" }))
    expect(madrid.timeZone).toBe("Europe/Madrid")
    expect(madrid.date(placed)).toBe("4 dic 2026")
    expect(madrid.time(placed)).toBe("0:30")
    expect(format("en").date(placed)).toBe("Dec 3, 2026")
    expect(format("en", { timeZone: "America/New_York" }).dateTime(new Date(placed))).toBe("Dec 3, 2026, 6:30 PM")
  })

  test("relative times pick the largest unit that fits", () => {
    const fmt = format("en")
    const now = placed + 3 * 60_000
    expect(fmt.relative(placed, { now })).toBe("3 minutes ago")
    expect(fmt.relative(placed - 86_400_000, { now: placed })).toBe("yesterday")
    expect(fmt.relative(placed + 2 * 86_400_000, { now: placed, numeric: "always" })).toBe("in 2 days")
    expect(format("es").relative(placed, { now: placed })).toBe("ahora")
  })

  test("numbers, currencies, percents, file sizes and lists", () => {
    const en = format("en", { currency: "EUR" })
    const es = format("es")
    expect(en.number(1234.5)).toBe("1,234.5")
    expect(en.currency(1234.5)).toBe("€1,234.50")
    expect(es.currency(1234.5, "EUR")).toBe("1234,50 €")
    expect(() => es.currency(1)).toThrow(TypeError)
    expect(en.percent(0.425)).toBe("43%")
    expect(en.percent(0.425, 1)).toBe("42.5%")
    expect(en.fileSize(820)).toBe("820 byte")
    expect(en.fileSize(1_500_000)).toBe("1.5 MB")
    expect(en.fileSize(820_000)).toBe("820 kB")
    expect(en.list(["Ana", "Luis", "Eva"])).toBe("Ana, Luis, and Eva")
    expect(es.list(["Ana", "Luis"], ListJoin.or)).toBe("Ana o Luis")
  })

  test("messages format dates in the locale's zone too", () => {
    expect(formatMessage("{d, time, short}", { d: placed }, "en", "Europe/Madrid")).toBe("12:30 AM")
    const locale = defineLocale("en", { timeZone: "Asia/Tokyo", messages: { at: "{d, date, medium}" } })
    expect(locale.t("at", { d: placed })).toBe("Dec 4, 2026")
    expect(defineLocale("en", { base: locale }).timeZone).toBe("Asia/Tokyo")
  })
})
