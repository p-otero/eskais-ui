import { describe, expect, test } from "vitest"

import { defineLocale, DurationStyle, DurationUnit, format } from "../../src/index.ts"
import { formatMessage } from "../../src/i18n/format.ts"
import { ListJoin } from "../../src/i18n/fmt.ts"

const placed = Date.UTC(2026, 11, 3, 23, 30)

describe("format", () => {
  test("durations show the two largest units, dropping what's below and the sign", () => {
    const en = format("en")
    const left = 89 * 60_000 + 59_000
    expect(en.duration(left, { smallestUnit: DurationUnit.minute })).toBe("1h 29m")
    expect(en.duration(-left, { smallestUnit: DurationUnit.minute })).toBe("1h 29m")
    expect(en.duration(28 * 60_000)).toBe("28m")
    expect(en.duration(45_500)).toBe("45s")
    expect(en.duration(26 * 3_600_000 + 5 * 60_000, { maxUnits: 3 })).toBe("1d 2h 5m")
    expect(en.duration(49 * 3_600_000 + 30 * 60_000, { largestUnit: DurationUnit.hour })).toBe("49h 30m")
    expect(en.duration(3_600_000 + 30_000)).toBe("1h")
    expect(en.duration(30_000, { smallestUnit: DurationUnit.minute })).toBe("0m")
    expect(en.duration(left, { style: DurationStyle.long, smallestUnit: DurationUnit.minute })).toBe(
      "1 hour, 29 minutes",
    )
    expect(format("es").duration(left, { style: DurationStyle.long, smallestUnit: DurationUnit.minute })).toBe(
      "1 hora y 29 minutos",
    )
  })

  test("without Intl.DurationFormat, durations read the same from CLDR units", () => {
    const left = 89 * 60_000
    const withIt = [DurationStyle.long, DurationStyle.short, DurationStyle.narrow].map((style) =>
      ["en", "es"].map((code) => format(code).duration(left, { style })),
    )
    const native: unknown = Reflect.get(Intl, "DurationFormat")
    Reflect.deleteProperty(Intl, "DurationFormat")
    try {
      const without = [DurationStyle.long, DurationStyle.short, DurationStyle.narrow].map((style) =>
        ["en", "es"].map((code) => format(code).duration(left, { style })),
      )
      expect(without).toEqual(withIt)
      expect(without[2]).toEqual(["1h 29m", "1h 29min"])
    } finally {
      Reflect.defineProperty(Intl, "DurationFormat", { value: native, configurable: true, writable: true })
    }
  })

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
    expect(es.currency(1234.5)).toBe("1234,5, unknown currency")
    expect(en.currency(3, null)).toBe("3, unknown currency")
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
