import { expect, test } from "vitest"

import { keepsAsTyped, readNumberText } from "@/lib/number-text"

const ambiguous = "ambiguous"
const invalid = "invalid"

const nbsp = " "
const narrow = " "

// iOS keypads type the locale's decimal separator; hardware keyboards and pastes type either.
const table: [locale: string, text: string, read: number | typeof ambiguous | typeof invalid][] = [
  ["es-ES", "6,2", 6.2],
  ["es-ES", "6.2", 6.2],
  ["es-ES", "6.25", 6.25],
  ["es-ES", "6.2500", 6.25],
  ["es-ES", "0.234", 0.234],
  ["es-ES", "1.234", 1234],
  ["es-ES", "1,234", 1.234],
  ["es-ES", "1.234,5", 1234.5],
  ["es-ES", "1.234.567", 1234567],
  ["es-ES", "1,234.5", 1234.5],
  ["es-ES", "6.", 6],
  ["es-ES", "6,", 6],
  ["es-ES", ",5", 0.5],
  ["es-ES", "-6.2", -6.2],
  ["es-ES", "６．２", 6.2],
  ["es-ES", "12.34.5", invalid],
  ["es-ES", "1.5,3", invalid],
  ["es-ES", "1,2,3", invalid],
  ["es-ES", "1..2", invalid],
  ["en-US", "6.2", 6.2],
  ["en-US", "6,2", 6.2],
  ["en-US", "1,234", 1234],
  ["en-US", "1.234", 1.234],
  ["en-US", "1,234.5", 1234.5],
  ["en-US", "1.234,5", 1234.5],
  ["en-US", "1,234,567.25", 1234567.25],
  ["en-US", "12,34", 12.34],
  ["en-US", "1,23,4", invalid],
  ["de-DE", "6,2", 6.2],
  ["de-DE", "6.2", 6.2],
  ["de-DE", "1.234", 1234],
  ["de-DE", "1.234,5", 1234.5],
  ["fr-FR", "6,2", 6.2],
  ["fr-FR", "6.2", 6.2],
  ["fr-FR", `1${narrow}234,5`, 1234.5],
  ["fr-FR", `1${nbsp}234,5`, 1234.5],
  ["fr-FR", "1 234,5", 1234.5],
  ["fr-FR", "1 234.5", 1234.5],
  ["fr-FR", "1.234,5", 1234.5],
  ["fr-FR", "1.234", ambiguous],
  ["fr-FR", "1 23,5", invalid],
  ["de-CH", "6.2", 6.2],
  ["de-CH", "6,2", 6.2],
  ["de-CH", "1’234.5", 1234.5],
  ["de-CH", "1'234.5", 1234.5],
  ["de-CH", "1.234", 1.234],
  ["de-CH", "1,234", ambiguous],
  ["de-CH", "1,234.5", 1234.5],
  ["en-IN", "12,34,567.5", 1234567.5],
  ["en-IN", "1,234,567", 1234567],
  ["en-IN", "12,345", 12345],
  ["en-IN", "123,45", 123.45],
  ["en-IN", "6,2", 6.2],
  ["pt-BR", "6,2", 6.2],
  ["pt-BR", "6.2", 6.2],
  ["pt-BR", "1.234", 1234],
  ["pt-BR", "1.234,56", 1234.56],
]

const expected = (read: number | string) =>
  typeof read === "number" ? { status: "number", value: read } : { status: read }

test.each(table)("in %s, %j reads as %s", (locale, text, read) => {
  expect(readNumberText(text, locale)).toMatchObject(expected(read))
})

test("the text it gives back is in the locale's format, without grouping, so UI SDK reads the same number", () => {
  expect(readNumberText("1.234,5", "es-ES")).toEqual({ status: "number", value: 1234.5, text: "1234,5" })
  expect(readNumberText("6.2", "es-ES")).toEqual({ status: "number", value: 6.2, text: "6,2" })
  expect(readNumberText("6,2", "en-US")).toEqual({ status: "number", value: 6.2, text: "6.2" })
})

test.each([
  ["es-ES", "12.5 %", { style: "percent" }, 0.125],
  ["es-ES", "-6.2 €", { style: "currency", currency: "EUR" }, -6.2],
  ["es-ES", `1.234,56${nbsp}€`, { style: "currency", currency: "EUR" }, 1234.56],
  ["en-US", "$1,234.5", { style: "currency", currency: "USD" }, 1234.5],
  ["en-US", "$6,25", { style: "currency", currency: "USD" }, 6.25],
  ["de-DE", "2.5 kg", { style: "unit", unit: "kilogram" }, 2.5],
  ["fr-FR", "6.2 %", { style: "percent" }, 0.062],
  ["pt-BR", "R$ 6.25", { style: "currency", currency: "BRL" }, 6.25],
] satisfies [string, string, Intl.NumberFormatOptions, number][])(
  "in %s, %j with a format reads as %d",
  (locale, text, format, value) => {
    expect(readNumberText(text, locale, format)).toMatchObject({ status: "number", value })
  },
)

test("empty text is empty, and text with no number is invalid", () => {
  expect(readNumberText("  ", "es-ES")).toEqual({ status: "empty" })
  expect(readNumberText("-", "es-ES")).toEqual({ status: "invalid" })
  expect(readNumberText("abc", "en-US")).toEqual({ status: "invalid" })
})

const keeps = (text: string, locale: string) => keepsAsTyped(readNumberText(text, locale), text, locale)

test("text stays as typed when it's ambiguous or a looser parser would read a number from it, and goes back otherwise", () => {
  expect(keeps("1.234", "fr-FR")).toBe(true)
  expect(keeps("12.34.5", "es-ES")).toBe(true)
  expect(keeps("abc", "es-ES")).toBe(false)
  expect(keeps("6.2", "es-ES")).toBe(false)
})
