import { describe, expect, test } from "vitest"

import { checkMessage, formatMessage } from "../../src/i18n/format.ts"

describe("formatMessage", () => {
  test("puts arguments in, formatting numbers for the language", () => {
    expect(formatMessage("Hola, {name}", { name: "Ana" })).toBe("Hola, Ana")
    expect(formatMessage("{count} filas", { count: 12_345 }, "es")).toBe("12.345 filas")
    expect(formatMessage("{count} rows", { count: 12_345 }, "en")).toBe("12,345 rows")
    expect(formatMessage("{ratio, number, percent}", { ratio: 0.25 }, "en")).toBe("25%")
    expect(formatMessage("{n, number, integer}", { n: 2.7 }, "en")).toBe("3")
  })

  test("picks plural branches with the language's rules, exact ones first, and # as the number", () => {
    const message = "{count, plural, =0 {nada} one {# fila} other {# filas}}"
    expect(formatMessage(message, { count: 0 }, "es")).toBe("nada")
    expect(formatMessage(message, { count: 1 }, "es")).toBe("1 fila")
    expect(formatMessage(message, { count: 1200 }, "es")).toBe("1200 filas")
    expect(formatMessage("{n, plural, offset:1 one {you and # other} other {you and # others}}", { n: 3 })).toBe(
      "you and 2 others",
    )
    expect(formatMessage("{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}", { n: 22 })).toBe("22nd")
  })

  test("selects by gender, nested in a plural", () => {
    const message = "{gender, select, f {{n, plural, one {# eliminada} other {# eliminadas}}} other {# eliminados}}"
    expect(formatMessage(message, { gender: "f", n: 1 }, "es")).toBe("1 eliminada")
    expect(formatMessage(message, { gender: "m", n: 2 }, "es")).toBe("# eliminados")
    expect(formatMessage("{n, plural, other {{g, select, f {# chicas} other {# chicos}}}}", { n: 3, g: "f" })).toBe(
      "3 chicas",
    )
  })

  test("formats dates and times through Intl", () => {
    const date = new Date(2026, 0, 5, 10, 30)
    expect(formatMessage("{d, date, short}", { d: date }, "en")).toBe(
      new Intl.DateTimeFormat("en", { dateStyle: "short" }).format(date),
    )
    expect(formatMessage("{d, time, short}", { d: date }, "es")).toBe(
      new Intl.DateTimeFormat("es", { timeStyle: "short" }).format(date),
    )
  })

  test("escapes with quotes as ICU does", () => {
    expect(formatMessage("It''s {name}", { name: "Ana" })).toBe("It's Ana")
    expect(formatMessage("Don't '{change}' this")).toBe("Don't {change} this")
  })

  test("fails on a broken message, saying where", () => {
    expect(() => checkMessage("{count, plural, one {x}}")).toThrow(/other branch/)
    expect(() => checkMessage("{name")).toThrow(SyntaxError)
    expect(() => checkMessage("{n, money}")).toThrow(/Unknown format "money"/)
  })
})
