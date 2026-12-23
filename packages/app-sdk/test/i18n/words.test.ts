import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest"

import {
  defineLocale,
  defineValues,
  defineWords,
  formatted,
  msg,
  resolveText,
  std,
  translate,
  type Holes,
} from "../../src/index.ts"
import { defineLocales } from "../../src/i18n/define-locales.ts"

const words = defineWords("orders", {
  title: "Orders",
  refunded: "Refunded {amount}",
  found: "{count, plural, one {# order of {name}} other {# orders of {name}}}",
})
const segment = defineValues({ retail: "Retail", wholesale: "Wholesale" })

const spanishOrders = [
  translate(words, "es", {
    title: "Pedidos",
    refunded: "Reembolsado {amount}",
    found: "{count, plural, one {# pedido de {name}} other {# pedidos de {name}}}",
  }),
  translate(segment, "es", { retail: "Minorista", wholesale: "Mayorista" }),
]

const load = () => vi.fn(() => Promise.resolve({ default: spanishOrders }))

describe("defineWords", () => {
  test("a sentence is a message, or a function of its placeholders", () => {
    expect(resolveText(words.title)).toBe("Orders")
    expect(resolveText(words.refunded({ amount: "€3" }))).toBe("Refunded €3")
    expect(resolveText(words.found({ count: 1, name: "Ana" }))).toBe("1 order of Ana")
    expect(resolveText(words.found({ count: 2, name: "Ana" }))).toBe("2 orders of Ana")
    // @ts-expect-error a misspelled placeholder
    expect(resolveText(words.refunded({ amout: "€3" }))).toBe("Refunded ")
  })

  test("placeholders are read inside plurals and selects, and their branches aren't ones", () => {
    expectTypeOf<Holes<"Orders">>().toEqualTypeOf<never>()
    expectTypeOf<Record<Holes<"{a} and { b }">, 1>>().toEqualTypeOf<{ a: 1; b: 1 }>()
    expectTypeOf<Record<Holes<"{on, date, long} at {place}">, 1>>().toEqualTypeOf<{ on: 1; place: 1 }>()
    expectTypeOf<Record<Holes<"{count, plural, one {order} other {orders}}">, 1>>().toEqualTypeOf<{ count: 1 }>()
    type Nested = Holes<"{n, plural, one {# of {who}} other {{sex, select, f {her} other {it}}}} {end}">
    expectTypeOf<Record<Nested, 1>>().toEqualTypeOf<{ n: 1; who: 1; sex: 1; end: 1 }>()
  })

  test("a value that is a message, or formats itself, words in the message's language", async () => {
    const es = defineLocale("es", { messages: { paid: "Pagado" }, words: { orders: load() } })
    await es.scopes!.load()
    expect(resolveText(words.refunded({ amount: msg("paid") }), es)).toBe("Reembolsado Pagado")
    expect(resolveText(words.refunded({ amount: formatted(({ code }) => code) }), es)).toBe("Reembolsado es")
  })
})

describe("translate", () => {
  test("a scope loads when something of it first shows, once, and shows the source's words meanwhile", async () => {
    const orders = load()
    const other = load()
    const es = defineLocale("es-ES", { words: { orders, other } })
    expect(orders).not.toHaveBeenCalled()
    expect(resolveText(words.title, es)).toBe("Orders")
    expect(resolveText(words.title, es)).toBe("Orders")
    await es.scopes!.load(["orders"])
    expect(orders).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
    expect(resolveText(words.title, es)).toBe("Pedidos")
  })

  test("each load gives a new locale, so what's kept per locale is worded again", async () => {
    const es = defineLocale("es", { words: { orders: load() } })
    expect(segment.in(es).label("retail")).toBe("Retail")
    await es.scopes!.load()
    const latest = es.scopes!.latest()
    expect(latest).not.toBe(es)
    expect(es.scopes!.latest()).toBe(latest)
    expect(segment.in(latest).options()).toEqual([
      { value: "retail", label: "Minorista" },
      { value: "wholesale", label: "Mayorista" },
    ])
  })

  test("`messages` win over a translation, and a language under it brings its scopes", async () => {
    const es = defineLocale("es", { words: { orders: load() } })
    const mexican = defineLocale("es-MX", { base: es, messages: { orders: { title: "Órdenes" } } })
    await mexican.scopes!.load()
    expect(resolveText(words.title, mexican)).toBe("Órdenes")
    expect(resolveText(words.refunded({ amount: 3 }), mexican)).toBe("Reembolsado 3")
  })

  test("words that fail to load, or in another language, leave the source's and load again when asked", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const orders = vi
      .fn<() => Promise<{ default: typeof spanishOrders }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ default: spanishOrders })
    const es = defineLocale("es", { words: { orders } })
    await es.scopes!.load()
    expect(resolveText(words.title, es)).toBe("Orders")
    await es.scopes!.load()
    expect(resolveText(words.title, es)).toBe("Pedidos")
    const french = defineLocale("fr", { words: { orders: load() } })
    await french.scopes!.load()
    expect(resolveText(words.title, french)).toBe("Orders")
    expect(warn.mock.calls.map(([text]) => String(text))).toEqual([
      expect.stringContaining("offline"),
      expect.stringContaining('"orders" for "fr" are translated to "es"'),
    ])
    warn.mockRestore()
  })

  test("a missing word, an extra one or another placeholder fails in the compiler", () => {
    // @ts-expect-error `wholesale` is missing
    expect(translate(segment, "es", { retail: "Minorista" }).words.size).toBe(1)
    // @ts-expect-error `vip` isn't a value
    translate(segment, "es", { retail: "Minorista", wholesale: "Mayorista", vip: "VIP" })
    translate(words, "es", {
      title: "Pedidos",
      // @ts-expect-error the source's placeholder is `amount`
      refunded: "Reembolsado {cantidad}",
      found: "{count} de {name}",
    })
  })
})

describe("a language with no base", () => {
  test("words the package's own keys in English, and leaves an unknown key as it is", () => {
    const locale = defineLocale("en", { timeZone: "UTC" })
    expect(resolveText(msg(std.cancel), locale)).toBe("Cancel")
    expect(locale.t(std.cancel)).toBe("Cancel")
    expect(locale.t("orders.title")).toBe("orders.title")
  })
})

describe("a switch of language", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test("shows once it has the words of what's on the page", async () => {
    vi.stubGlobal("document", { cookie: "", documentElement: { lang: "en" } })
    const onChange = vi.fn()
    const es = defineLocale("es", { words: { orders: load() } })
    const locales = defineLocales({ locales: ["en", es], default: "en", detect: false, onChange })
    expect(resolveText(words.title, locales.current())).toBe("Orders")
    locales.set("es")
    expect(locales.current().code).toBe("en")
    await vi.waitFor(() => {
      expect(locales.current().code).toBe("es")
    })
    expect(resolveText(words.title, locales.current())).toBe("Pedidos")
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})
