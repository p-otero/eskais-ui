import { describe, expect, test } from "vitest"

import {
  defineAction,
  defineApp,
  defineLocale,
  defineWords,
  format,
  formatted,
  MoneyUnits,
  resolveText,
} from "../../src/index.ts"

defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })

const words = defineWords("refund", { sent: "{amount} sent", ask: "Refund {amount}?" })
const amount = (cents: number) => formatted((locale) => format(locale).currency(cents))

describe("an amount a definition words, in an app that keeps cents", () => {
  test("is in the app's currency and units wherever it's said", () => {
    const refund = defineAction({
      id: "refund",
      label: "Refund",
      confirm: { title: words.ask({ amount: amount(1234) }) },
      run: () => Promise.resolve({ cents: 1234 }),
    })
    expect(refund.in(defineLocale("en")).confirm?.title).toBe("Refund €12.34?")
    expect(resolveText(words.sent({ amount: amount(1234) }))).toBe("€12.34 sent")
    expect(resolveText((_t, locale) => format(locale ?? "en").currency(500))).toBe("€5.00")
  })

  test("takes another currency's code and decimals, and units of its own", () => {
    const fmt = format("en")
    expect(fmt.currency(1234, "USD")).toBe("$12.34")
    expect(fmt.currency(1234, "JPY")).toBe("¥1,234")
    expect(fmt.currency(1234, "EUR", { minorUnits: false })).toBe("€1,234.00")
    expect(fmt.currency(1234, { maximumFractionDigits: 0 })).toBe("€12")
  })

  test("never throws, nor takes the app's currency, when the record says it has none", () => {
    const order: { total: number; currency?: string } = { total: 1234 }
    const unknown = "1,234 in minor units, unknown currency"
    expect(format("en").currency(order.total, order.currency)).toBe(unknown)
    expect(format("en", { currency: "USD" }).currency(order.total, order.currency)).toBe(unknown)
    expect(format("en").currency(1234, null)).toBe(unknown)
    expect(format("en").currency(1234, "")).toBe(unknown)
    expect(format("en").currency(1234)).toBe("€12.34")
  })
})
