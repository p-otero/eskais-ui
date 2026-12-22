import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, test, vi } from "vitest"

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(new Map()),
  headers: () => Promise.resolve(new Headers({ "accept-language": "en" })),
}))

const { defineLocale } = await import("../../src/index.ts")
const { claimTenants, defineTenant, TenantLocation } = await import("../../src/entry/settings.ts")
const { tenantMessages } = await import("../../src/i18n/tenant-messages.ts")
const { defineLocales } = await import("../../src/i18n/define-locales.ts")
const { nextTenantLocale } = await import("../../src/next/server/index.ts")
const { useTenantLocale } = await import("../../src/react/entry/settings.ts")
const en = (await import("../../locales/en.json")).default

const english = defineLocale("en", { base: en })
const locales = defineLocales({ locales: [english], default: "en" })

const overrides: Record<string, Record<string, unknown>> = {
  acme: { save: "Store", handler: { notJson: "Send JSON, please." } },
  globex: { save: "Keep" },
}

const tenants = defineTenant({
  location: { kind: TenantLocation.path },
  ...claimTenants((claims: { tenants: { id: string; name: string }[] }) => claims.tenants),
  messages: (tenant) => overrides[tenant],
})

describe("nextTenantLocale", () => {
  test("the request's language with its tenant's overrides, for what the server words without a locale", async () => {
    const locale = await nextTenantLocale({
      locales,
      locale: () => "en",
      messages: tenants,
      tenant: "acme",
    })
    expect(locale.t("save")).toBe("Store")
    expect("overrides" in locale ? locale.overrides : undefined).toEqual({
      save: "Store",
      "handler.notJson": "Send JSON, please.",
    })
    expect(
      await nextTenantLocale({
        locales,
        locale: "en",
        messages: tenants,
        tenant: undefined,
      }),
    ).toBe(english)
  })
})

describe("useTenantLocale", () => {
  test("starts from the server's overrides, then follows a load and an invalidation", async () => {
    let words: Record<string, string> = { save: "Store" }
    const messages = tenantMessages({ load: () => words })
    const { result } = renderHook(() =>
      useTenantLocale(messages, "acme", english, {
        initial: { save: "Primed" },
      }),
    )
    expect(result.current.t("save")).toBe("Primed")
    words = { save: "Loaded" }
    act(() => {
      messages.invalidate("acme")
    })
    await waitFor(() => {
      expect(result.current.t("save")).toBe("Loaded")
    })
  })

  test("without a tenant or overrides it's the base", () => {
    const { result } = renderHook(() => useTenantLocale(undefined, "acme", english))
    expect(result.current).toBe(english)
    const other = renderHook(() => useTenantLocale(tenants, undefined, english))
    expect(other.result.current).toBe(english)
  })
})
