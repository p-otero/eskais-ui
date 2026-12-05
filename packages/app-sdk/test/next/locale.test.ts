import { beforeEach, describe, expect, test, vi } from "vitest"

const request = vi.hoisted(() => ({
  cookies: new Map<string, { name: string; value: string }>(),
  headers: new Headers(),
}))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(request.cookies),
  headers: () => Promise.resolve(request.headers),
}))

const { nextLocale } = await import("../../src/next/server/index.ts")
type NextRequestScope = import("../../src/next/server/index.ts").NextRequestScope

beforeEach(() => {
  request.cookies = new Map()
  request.headers = new Headers({ "accept-language": "es-ES,es;q=0.9,en;q=0.8" })
})

describe("nextLocale", () => {
  test("before sign-in, the cookie a choice left, then Accept-Language", async () => {
    const locale = nextLocale({ supported: ["en", "es"], fallback: "en", cookie: "lang" })
    expect(await locale()).toBe("es")
    request.cookies.set("lang", { name: "lang", value: "en" })
    expect(await nextLocale({ supported: ["en", "es"], fallback: "en", cookie: "lang" })()).toBe("en")
  })

  test("after sign-in, the profile's language, read with the request's cookies", async () => {
    request.cookies.set("sid", { name: "sid", value: "s1" })
    const profile = vi.fn(({ cookies }: NextRequestScope) => (cookies.get("sid")?.value === "s1" ? "en" : undefined))
    const locale = nextLocale({ supported: ["en", "es"], fallback: "es", profile })
    expect(await locale()).toBe("en")
    expect(profile).toHaveBeenCalledTimes(1)
  })

  test("nothing it supports falls back", async () => {
    request.headers = new Headers({ "accept-language": "de" })
    expect(await nextLocale({ supported: ["en", "es"], fallback: "es" })()).toBe("es")
  })
})
