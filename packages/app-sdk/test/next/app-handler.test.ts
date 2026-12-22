import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineLocale,
  defineNav,
  defineResource,
  memoryService,
  navItem,
  textField,
} from "../../src/index.ts"
import { defineTenant, TenantLocation, type TenantRecord } from "../../src/entry/settings.ts"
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
  const notes = defineResource("notes", {
    one: "Note",
    other: "Notes",
    service: memoryService(note, { rows: [{ id: 1, title: "Browser" }] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
    },
  })
  const plans = defineResource("plans", {
    one: "Plan",
    other: "Plans",
    service: memoryService(note, { rows: [{ id: 1, title: "Free" }] }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      title: textField(),
    },
  })
  const server = memoryService(note, { rows: [{ id: 7, title: "Database" }] })
  const nav = defineNav({ items: [navItem(notes)] })
  const shop = defineApp({
    resources: [notes, plans],
    tenant: defineTenant({
      location: { kind: TenantLocation.session },
      list: () => Promise.resolve<TenantRecord[]>([]),
    }),
    shared: [plans],
    services: { plans: server },
    locales: [defineLocale("en")],
  })
  return { shop, nav, notes, plans }
}

const list = async (handler: ReturnType<typeof resourceHandler>) => {
  const response = await handler.GET(new Request("https://app/api/x"), { params: Promise.resolve({}) })
  const body: unknown = await response.json()
  return { status: response.status, body }
}

describe("the Next.js helpers with the app", () => {
  test("navPage reads the nav it's given, and the app's tenant and services", async () => {
    const { shop, nav } = app()
    const page = navPage(nav, { app: shop, render: () => null })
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
