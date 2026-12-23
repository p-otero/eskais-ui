import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { afterAll, describe, expect, test } from "vitest"

import { isRecord } from "../../src/core/guards.ts"
import { FieldsMigration } from "../../src/cli/migrate-fields.ts"
// Perf: what the converted file imports is loaded here, not inside a test's own time.
import { MoneyUnits } from "../../src/index.ts"

const folder = mkdtempSync(join(resolve(import.meta.dirname, "..", "fixtures"), ".migrate-"))
afterAll(() => {
  rmSync(folder, { recursive: true, force: true })
})

const given = {
  whole: "format(en).currency(12.34)",
  divided: "format(en).currency(order.cents / 100)",
  rounded: "format(en).currency(order.cents / 100, undefined, { maximumFractionDigits: 0 })",
  dollarsDivided: "format(en).currency(order.cents / 100, order.currency)",
  unsaidDivided: "format(en).currency(order.cents / 100, unsaid.currency)",
}

const saysUnits = {
  wholeSaid: "format(en).currency(12.34, undefined, { minorUnits: false })",
  cents: "format(en).currency(order.cents, undefined, { minorUnits: true })",
  dollars: "format(en).currency(order.cents, order.currency, { minorUnits: true })",
  unsaid: "format(en).currency(order.cents, unsaid.currency, { minorUnits: true })",
}

async function converted(name: string, calls: Record<string, string>) {
  const file = join(folder, `${name}.ts`)
  const before = `import { defineApp, defineLocale, format } from "@eskais/app-sdk"

const en = defineLocale("en", { currency: "EUR" })
export const app = defineApp({ locales: [en] })
const order = { cents: 1234, currency: "USD" }
const unsaid: { currency?: string } = {}
export const said = {
${Object.entries(calls)
  .map(([key, call]) => `  ${key}: ${call},`)
  .join("\n")}
}
`
  const text = new FieldsMigration(folder, [file], new Map([[file, before]])).rewrite(file, before).source
  writeFileSync(file, text)
  const ran: unknown = await import(/* @vite-ignore */ pathToFileURL(file).href)
  return { text, said: isRecord(ran) ? ran.said : undefined }
}

const said012 = {
  whole: "€12.34",
  divided: "€12.34",
  rounded: "€12",
  dollarsDivided: "$12.34",
}

describe("a converted amount, run", () => {
  test("says what 0.12 said in an app that keeps cents, and that a currency the record doesn't say is unknown", async () => {
    const { text, said } = await converted("cents", { ...given, ...saysUnits })
    expect(text).toContain(`MoneyUnits.${MoneyUnits.minor}`)
    expect(text).not.toMatch(/currency\([^\n]*undefined/u)
    expect(said).toEqual({
      ...said012,
      wholeSaid: "€12.34",
      cents: "€12.34",
      dollars: "$12.34",
      unsaid: "1,234 in minor units, unknown currency",
      unsaidDivided: "1,234 in minor units, unknown currency",
    })
  })

  test("says the same in an app that keeps whole units", async () => {
    const { text, said } = await converted("whole", given)
    expect(text).toContain(`MoneyUnits.${MoneyUnits.major}`)
    expect(text).not.toMatch(/currency\([^\n]*undefined/u)
    expect(said).toEqual({ ...said012, unsaidDivided: "12.34, unknown currency" })
  })
})
