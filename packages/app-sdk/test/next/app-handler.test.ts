import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  defineApp,
  defineLocale,
  defineLocales,
  defineNav,
  definePermissions,
  defineResource,
  defineTenant,
  memoryService,
  navItem,
  ResourceAction,
  TenantLocation,
  type TenantRecord,
} from "../../src/index.ts"
import { navPage, resourceHandler } from "../../src/next/server/index.ts"

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  },
}))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(new Map()),
  headers: () => Promise.resolve(new Headers()),
}))

const note = z.object({ id: z.number(), title: z.string() })

function app() {
  const notes = defineResource<z.infer<typeof note>>()({
    key: "notes",
    schema: note,
    service: memoryService(note, { rows: [{ id: 1, title: "Browser" }] }),
  })
  const plans = defineResource<z.infer<typeof note>>()({
    key: "plans",
    schema: note,
    service: memoryService(note, { rows: [{ id: 1, title: "Free" }] }),
  })
  const server = memoryService(note, { rows: [{ id: 7, title: "Database" }] })
  const permissions = definePermissions({ operations: { read: "read" }, uses: { [ResourceAction.list]: "read" } })
  const shop = defineApp({
    resources: [notes, plans],
    nav: defineNav({ items: [navItem(notes)] }),
    permissions,
    tenant: defineTenant({
      location: { kind: TenantLocation.session },
      list: () => Promise.resolve<TenantRecord[]>([]),
    }),
    shared: [plans],
    services: { plans: server },
    i18n: defineLocales({ locales: [defineLocale("en")], default: "en" }),
  })
  return { shop, notes, plans }
}

const list = async (handler: ReturnType<typeof resourceHandler>) => {
  const response = await handler.GET(new Request("https://app/api/x"), { params: Promise.resolve({}) })
  const body: unknown = await response.json()
  return { status: response.status, body }
}

describe("the Next.js helpers with the app", () => {
  test("navPage reads the app's nav", async () => {
    const { shop } = app()
    const page = navPage(shop, { render: () => null })
    await expect(page.Page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) })).rejects.toThrow(
      "NEXT_REDIRECT /notes",
    )
  })

  test("takes the app's tenant for its resources, and its server service for a shared one", async () => {
    const { shop, notes, plans } = app()
    expect((await list(resourceHandler(notes, { app: shop }))).status).toBe(403)
    const shared = await list(resourceHandler(plans, { app: shop }))
    expect(shared.status).toBe(200)
    expect(shared.body).toMatchObject({ items: [{ id: 7, title: "Database" }] })
    const own = await list(resourceHandler(plans, { app: shop, service: plans.service }))
    expect(own.body).toMatchObject({ items: [{ id: 1, title: "Free" }] })
  })
})
