import { describe, expect, test } from "vitest"

import { negotiateLocale, pickLocale } from "../../src/i18n/negotiate.ts"

describe("negotiateLocale", () => {
  test("picks by quality, then order, matching a region to its language", () => {
    expect(negotiateLocale("fr-CH, fr;q=0.9, es;q=0.8, en;q=0.7", ["en", "es"])).toBe("es")
    expect(negotiateLocale("es-MX,en;q=0.5", ["en", "es"])).toBe("es")
    expect(negotiateLocale("en;q=0.2, es;q=0.9", ["en", "es"])).toBe("es")
    expect(negotiateLocale("pt-BR", ["en", "pt-BR"])).toBe("pt-BR")
  })

  test("nothing usable is undefined", () => {
    expect(negotiateLocale(undefined, ["en"])).toBeUndefined()
    expect(negotiateLocale("*, de;q=0", ["en"])).toBeUndefined()
    expect(negotiateLocale("de", ["en", "es"])).toBeUndefined()
  })
})

describe("pickLocale", () => {
  const supported = ["en", "es"]

  test("after sign-in, the profile's language wins over the browser's", () => {
    expect(pickLocale({ supported, fallback: "en", profile: "es", acceptLanguage: "en-US" })).toBe("es")
  })

  test("before sign-in, a choice this browser made, then Accept-Language, then the fallback", () => {
    expect(pickLocale({ supported, fallback: "en", chosen: "es", acceptLanguage: "en" })).toBe("es")
    expect(pickLocale({ supported, fallback: "en", profile: null, acceptLanguage: "es-ES,es;q=0.9" })).toBe("es")
    expect(pickLocale({ supported, fallback: "es", profile: "fr", acceptLanguage: "de" })).toBe("es")
  })
})
