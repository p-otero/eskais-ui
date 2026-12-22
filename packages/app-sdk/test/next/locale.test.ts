import { beforeEach, describe, expect, test, vi } from "vitest"

const request = vi.hoisted(() => ({
  cookies: new Map<string, { name: string; value: string }>(),
  headers: new Headers(),
}))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(request.cookies),
  headers: () => Promise.resolve(request.headers),
}))

const { nextLocale, withLocale } = await import("../../src/next/server/index.ts")
const { defineErrors, defineLocale, defineWords, resolveText, ServiceErrorKind, serviceError, translate } =
  await import("../../src/index.ts")
const { defineLocales } = await import("../../src/i18n/define-locales.ts")
const en = (await import("../../locales/en.json")).default
const es = (await import("../../locales/es.json")).default
type NextRequestScope = import("../../src/next/server/index.ts").NextRequestScope

beforeEach(() => {
  request.cookies = new Map()
  request.headers = new Headers({ "accept-language": "es-ES,es;q=0.9,en;q=0.8" })
})

describe("nextLocale", () => {
  const locales = defineLocales({
    locales: [defineLocale("en", { base: en }), defineLocale("es", { base: es })],
    default: "en",
    persist: { cookie: "lang" },
  })

  test("after sign-in, the profile's language, read with the request's cookies", async () => {
    request.cookies.set("sid", { name: "sid", value: "s1" })
    const profile = vi.fn(({ cookies }: NextRequestScope) => (cookies.get("sid")?.value === "s1" ? "en" : undefined))
    const locale = nextLocale({ locales, profile })
    expect(await locale()).toBe("en")
    expect(profile).toHaveBeenCalledTimes(1)
  })

  test("nothing it supports falls back to the default", async () => {
    request.headers = new Headers({ "accept-language": "de" })
    expect(await nextLocale({ locales })()).toBe("en")
  })

  test("before sign-in, the cookie a choice left, then Accept-Language", async () => {
    expect(await nextLocale({ locales })()).toBe("es")
    request.cookies.set("lang", { name: "lang", value: "en" })
    expect(await nextLocale({ locales })()).toBe("en")
    expect(await nextLocale({ locales, profile: () => "es" })()).toBe("es")
  })

  test("a language that loads its words by scope has them before the request words anything", async () => {
    const words = defineWords("next-locale", { title: "Orders" })
    const spanish = defineLocale("es", {
      base: es,
      words: { "next-locale": () => Promise.resolve({ default: [translate(words, "es", { title: "Pedidos" })] }) },
    })
    const scoped = defineLocales({ locales: ["en", spanish], default: "en" })
    const code = await nextLocale({ locales: scoped })()
    expect(resolveText(words.title, scoped.get(code))).toBe("Pedidos")
  })
})

describe("withLocale", () => {
  test("each call words text in its own language, whatever runs at the same time", async () => {
    const errors = defineErrors()
    const offline = errors.classify(serviceError(ServiceErrorKind.network, "fetch failed"))
    const english = defineLocale("en", { base: en })
    const spanish = defineLocale("es", { base: es })
    const text = (locale: typeof english, wait: number) =>
      withLocale(locale, async () => {
        await new Promise((resolve) => setTimeout(resolve, wait))
        return errors.text(offline)
      })
    expect(await Promise.all([text(spanish, 20), text(english, 5), text(spanish, 1)])).toEqual([
      es.errors.network,
      en.errors.network,
      es.errors.network,
    ])
    expect(errors.text(offline)).toBe(en.errors.network)
  })
})
