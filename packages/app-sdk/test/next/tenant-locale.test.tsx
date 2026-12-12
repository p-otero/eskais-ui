import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(new Map()),
  headers: () => Promise.resolve(new Headers({ "accept-language": "en" })),
}))

const {
  claimTenants,
  defineLocale,
  defineLocales,
  defineResource,
  defineTenant,
  memoryService,
  tenantMessages,
  TenantLocation,
} = await import("../../src/index.ts")
const { nextTenantLocale, resourceHandler } = await import("../../src/next/server/index.ts")
const { useTenantLocale } = await import("../../src/react/index.ts")
const { isRecord } = await import("../../src/core/guards.ts")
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

const sessionIn = (tenant: string | undefined) => ({
  user: { id: "u1" },
  tenant,
  claims: {
    tenants: [
      { id: "acme", name: "Acme" },
      { id: "globex", name: "Globex" },
    ],
  },
  can: () => true,
})

describe("resourceHandler in a tenant with messages", () => {
  test("words its answers with the request's tenant's overrides", async () => {
    const order = z.object({
      id: z.number(),
      tenantId: z.string(),
      title: z.string(),
    })
    const orders = defineResource<z.infer<typeof order>>()({
      key: "orders",
      label: { one: "Order", other: "Orders" },
      schema: order,
      service: memoryService(order, { rows: [] }),
      title: (row) => row.title,
    })
    const handler = resourceHandler(orders, {
      tenant: tenants,
      locales,
      session: ({ tenant }) => sessionIn(tenant),
    })
    const post = async (tenant: string) => {
      const response = await handler.POST(
        new Request(`https://app.example.com/t/${tenant}/api/orders`, {
          method: "POST",
          body: "{",
        }),
        { params: Promise.resolve({ tenant }) },
      )
      const body: unknown = await response.json()
      return isRecord(body) ? body.detail : undefined
    }
    expect(await post("acme")).toBe("Send JSON, please.")
    expect(await post("globex")).toBe(english.t("handler.notJson"))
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
