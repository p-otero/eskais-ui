import { afterEach, describe, expect, test, vi } from "vitest"

import { dataLabelsOf } from "../../src/index.ts"
import { defineLocale, type OverrideIssue, type TenantCatalog } from "../../src/index.ts"
import { defineTenant, TenantLocation } from "../../src/entry/settings.ts"
import { OverrideError, OverrideIssueCode, tenantMessages } from "../../src/i18n/tenant-messages.ts"

const en = (await import("../../locales/en.json")).default
const es = (await import("../../locales/es.json")).default

const english = defineLocale("en", {
  base: en,
  messages: { resources: { orders: { one: "order", other: "orders" } } },
})
const spanish = defineLocale("es", { base: es })

const catalogs: Record<string, Record<string, TenantCatalog>> = {
  acme: {
    en: {
      save: "Store",
      resources: { orders: { one: "ticket", other: "tickets" } },
    },
    es: { save: "Archivar" },
  },
  globex: { en: { save: "Keep" } },
}

function loader() {
  return vi.fn((tenant: string, locale: string) => Promise.resolve(catalogs[tenant]?.[locale]))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("tenantMessages", () => {
  test("merges a tenant's overrides over the shipped catalog and the app's messages", async () => {
    const messages = tenantMessages({ load: loader() })
    const acme = await messages.locale("acme", english)
    expect(acme.t("save")).toBe("Store")
    expect(acme.t("cancel")).toBe(english.t("cancel"))
    expect(acme.t("resources.orders.one")).toBe("ticket")
    expect(acme.code).toBe("en")
    expect(acme.tenant).toBe("acme")
    expect(acme.overrides).toEqual({
      save: "Store",
      "resources.orders.one": "ticket",
      "resources.orders.other": "tickets",
    })
    expect(acme.issues).toEqual([])
    expect(dataLabelsOf(acme).save).toBe("Store")
  })

  test("caches per tenant and locale, and concurrent calls share one load", async () => {
    const load = loader()
    const messages = tenantMessages({ load })
    const [first, second] = await Promise.all([messages.locale("acme", english), messages.locale("acme", english)])
    expect(first).toBe(second)
    expect(await messages.locale("acme", english)).toBe(first)
    expect(load).toHaveBeenCalledTimes(1)
    const inSpanish = await messages.locale("acme", spanish)
    expect(inSpanish.t("save")).toBe("Archivar")
    expect(load).toHaveBeenCalledTimes(2)
    expect(load).toHaveBeenLastCalledWith("acme", "es")
  })

  test("two tenants never see each other's words", async () => {
    const messages = tenantMessages({ load: loader() })
    const [acme, globex, initech] = await Promise.all([
      messages.locale("acme", english),
      messages.locale("globex", english),
      messages.locale("initech", english),
    ])
    expect(acme.t("save")).toBe("Store")
    expect(globex.t("save")).toBe("Keep")
    expect(globex.t("resources.orders.one")).toBe("order")
    expect(initech.t("save")).toBe(english.t("save"))
  })

  test("invalidate forgets a tenant's catalog, in one locale or all", async () => {
    const load = loader()
    const messages = tenantMessages({ load })
    await messages.locale("acme", english)
    await messages.locale("acme", spanish)
    await messages.locale("globex", english)
    const listener = vi.fn()
    messages.subscribe(listener)
    messages.invalidate("acme", "es")
    expect(messages.peek("acme", spanish)).toBeUndefined()
    expect(messages.peek("acme", english)?.t("save")).toBe("Store")
    messages.invalidate("acme")
    expect(messages.peek("acme", english)).toBeUndefined()
    expect(messages.peek("globex", english)?.t("save")).toBe("Keep")
    messages.invalidate()
    expect(messages.peek("globex", english)).toBeUndefined()
    expect(listener).toHaveBeenCalledTimes(3)
    await messages.locale("acme", english)
    expect(load).toHaveBeenCalledTimes(4)
  })

  test("a ttl loads the catalog again once it's old", async () => {
    let time = 0
    const load = loader()
    const messages = tenantMessages({ load, ttl: 1000, now: () => time })
    await messages.locale("acme", english)
    time = 999
    await messages.locale("acme", english)
    expect(load).toHaveBeenCalledTimes(1)
    time = 1000
    await messages.locale("acme", english)
    expect(load).toHaveBeenCalledTimes(2)
  })

  test("an override that drops or adds a placeholder is left out with why, and the base message shows", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const rejected: OverrideIssue[] = []
    const messages = tenantMessages({
      load: () => ({
        notFound: "Missing record.",
        confirmRemove: "Delete {target} from {place}?",
        save: "Store",
      }),
      onReject: (issue) => rejected.push(issue),
    })
    const acme = await messages.locale("acme", english)
    expect(acme.t("notFound", { one: "order" })).toBe(english.t("notFound", { one: "order" }))
    expect(acme.t("confirmRemove", { target: "A" })).toBe("Delete A?")
    expect(acme.t("save")).toBe("Store")
    expect(acme.issues).toEqual([
      expect.objectContaining({
        tenant: "acme",
        locale: "en",
        key: "notFound",
        code: OverrideIssueCode.placeholders,
        expected: ["one"],
        found: [],
      }),
      expect.objectContaining({
        key: "confirmRemove",
        code: OverrideIssueCode.placeholders,
        expected: ["target"],
        found: ["place", "target"],
      }),
    ])
    expect(rejected).toEqual(acme.issues)
    expect(acme.issues[0]!.message).toContain("drops {one}")
    expect(acme.issues[1]!.message).toContain("adds {place}")
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]![0])).toContain('Tenant "acme" override of "notFound" in en')
  })

  test("a key the base lacks, a value that isn't text and invalid ICU are left out", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const messages = tenantMessages({
      load: () => ({
        notAKey: "Hello",
        save: 3,
        cancel: "Stop {",
        remove: "{count, plural, one {# row} other {# rows}",
      }),
    })
    const acme = await messages.locale("acme", english)
    expect(acme.issues.map((issue) => [issue.key, issue.code])).toEqual([
      ["notAKey", OverrideIssueCode.unknownKey],
      ["save", OverrideIssueCode.notText],
      ["cancel", OverrideIssueCode.syntax],
      ["remove", OverrideIssueCode.syntax],
    ])
    expect(acme.has("notAKey")).toBe(false)
    expect(acme.t("cancel")).toBe(english.t("cancel"))
    expect(acme.overrides).toEqual({})
  })

  test("production builds stay silent", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    vi.stubEnv("NODE_ENV", "production")
    try {
      const messages = tenantMessages({ load: () => ({ notFound: "Gone." }) })
      expect((await messages.locale("acme", english)).issues).toHaveLength(1)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  test("strict mode throws an OverrideError instead", async () => {
    const messages = tenantMessages({
      load: () => ({ notFound: "Gone." }),
      strict: true,
    })
    await expect(messages.locale("acme", english)).rejects.toBeInstanceOf(OverrideError)
  })

  test("a loader that throws serves the base and is asked again next time", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    let fail = true
    const load = vi.fn(() => (fail ? Promise.reject(new Error("db down")) : Promise.resolve({ save: "Store" })))
    const messages = tenantMessages({ load })
    const first = await messages.locale("acme", english)
    expect(first.t("save")).toBe(english.t("save"))
    expect(first.issues).toEqual([expect.objectContaining({ code: OverrideIssueCode.loadFailed, key: "" })])
    expect(first.issues[0]!.message).toContain("db down")
    expect(messages.peek("acme", english)).toBeUndefined()
    fail = false
    expect((await messages.locale("acme", english)).t("save")).toBe("Store")
    expect(load).toHaveBeenCalledTimes(2)
  })

  test("prime serves a server render's overrides until it's invalidated", () => {
    const messages = tenantMessages({ load: loader() })
    messages.prime("acme", "en", { save: "Primed" })
    expect(messages.peek("acme", english)?.t("save")).toBe("Primed")
    messages.prime("acme", "en", { save: "Ignored" })
    expect(messages.peek("acme", english)?.t("save")).toBe("Primed")
  })

  test("a resource-scoped key is checked against what the resource's own message takes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const base = defineLocale("en", {
      base: english,
      messages: { resources: { orders: { notFound: "No order {code}." } } },
    })
    const messages = tenantMessages({
      load: () => ({
        resources: { orders: { notFound: "Order {code} is gone." } },
        notFound: "No {one} here.",
      }),
    })
    const acme = await messages.locale("acme", base)
    expect(acme.issues).toEqual([])
    expect(acme.t("resources.orders.notFound", { code: "A1" })).toBe("Order A1 is gone.")
  })
})

describe("defineTenant's messages", () => {
  test("a loader makes the tenant's locale; without one the base is used", async () => {
    const withWords = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([{ id: "acme", name: "Acme" }]),
      messages: loader(),
    })
    expect(withWords.messages).toBeDefined()
    expect((await withWords.locale("acme", english)).t("save")).toBe("Store")
    const without = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([]),
    })
    expect(without.messages).toBeUndefined()
    expect(await without.locale("acme", english)).toBe(english)
  })

  test("it takes a tenantMessages with its own options", () => {
    const messages = tenantMessages({ load: loader(), ttl: 60_000 })
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([]),
      messages,
    })
    expect(tenant.messages).toBe(messages)
  })
})
