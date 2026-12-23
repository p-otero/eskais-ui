import { describe, expect, test } from "vitest"

import { AppProblemCode, ProblemSeverity } from "../../src/app/check-app-problem.ts"
import { checkApp } from "../../src/app/check-app.ts"
import { defineApp, defineLocale, defineResource, numberField, restService, translate } from "../../src/index.ts"

const base = {
  service: restService("/api/orders"),
  title: ({ id }: { id: number }) => String(id),
  fields: { id: numberField() },
}
const unnamed = defineResource("purchase-orders", base)
const named = defineResource("orders", { ...base, one: "Pedido", other: "Pedidos" })

const english = defineLocale("en-GB", {})
const spanish = defineLocale("es", {})
const translated = defineLocale("es", {
  messages: { resources: { "purchase-orders": { one: "Pedido", other: "Pedidos" } } },
})

const namesMissing = (app: Parameters<typeof checkApp>[0]) =>
  checkApp(app)
    .filter(({ code }) => code === AppProblemCode.resourceName)
    .map(({ severity, message, suggestion }) => ({ severity, message, suggestion }))

describe("a resource without `one` and `other`", () => {
  test("takes its names from its key, and a language's own go before them", () => {
    expect([unnamed.label(1), unnamed.label(2)]).toEqual(["Purchase order", "Purchase orders"])
    const inSpanish = unnamed.in(translated)
    expect([inSpanish.label(1), inSpanish.label(2)]).toEqual(["Pedido", "Pedidos"])
    expect(named.label(1)).toBe("Pedido")
  })

  test("is worded by `translate` as one that says them", () => {
    const words = translate(unnamed, "es", { one: "Pedido", other: "Pedidos" })
    expect([...words.words.values()]).toEqual(["Pedido", "Pedidos"])
  })

  test("leaves out both or neither", () => {
    // @ts-expect-error -- the plural is missing: Property 'other' is missing in type …
    expect(defineResource("orders", { ...base, one: "Order" }).label(2)).toBe("Orders")
    // @ts-expect-error -- the singular is missing: Property 'one' is missing in type …
    expect(defineResource("orders", { ...base, other: "Orders" }).label(1)).toBe("Order")
  })
})

describe("checkApp names a resource that shows its key in another language", () => {
  test("in the app's second language", () => {
    expect(namesMissing(defineApp({ resources: [unnamed, named], locales: [english, spanish] }))).toEqual([
      {
        severity: ProblemSeverity.warning,
        message: 'purchase-orders has no name in es: it shows "Purchase orders"',
        suggestion: "give es its `one` and `other` with translate(…)",
      },
    ])
  })

  test("in an app of one language that isn't English, with no catalog", () => {
    const [problem, ...rest] = namesMissing(defineApp({ resources: [unnamed, named], locales: ["es"] }))
    expect(rest).toEqual([])
    expect(problem).toEqual({
      severity: ProblemSeverity.warning,
      message: 'purchase-orders has no name in es: it shows "Purchase orders"',
      suggestion: "write its `one` and `other` in defineResource",
    })
  })

  test("not in English, nor where the language has both", () => {
    expect(namesMissing(defineApp({ resources: [unnamed], locales: ["en-US"] }))).toEqual([])
    expect(namesMissing(defineApp({ resources: [unnamed], locales: [english, translated] }))).toEqual([])
    const half = defineLocale("es", { messages: { resources: { "purchase-orders": { other: "Pedidos" } } } })
    expect(namesMissing(defineApp({ resources: [unnamed], locales: [english, half] }))).toHaveLength(1)
  })
})
