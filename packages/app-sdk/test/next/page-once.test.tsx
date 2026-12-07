import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test, vi } from "vitest"

import { dataLabelsEs, defineNav, navItem } from "../../src/index.ts"
import { navPage } from "../../src/next/server/index.ts"
import { backoffice } from "../fixtures.ts"

const request = { current: {} }

// Workaround: React's `cache` memoizes only under a server render's request; this one keeps a value per `request`.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    cache: <Value,>(make: () => Value) => {
      const made = new WeakMap<object, Value>()
      return () => {
        if (!made.has(request.current)) made.set(request.current, make())
        return made.get(request.current)
      }
    },
  }
})

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  },
}))

const props = (path: string[]) => ({ params: Promise.resolve({ path }), searchParams: Promise.resolve({}) })

describe("navPage with a client of its own", () => {
  test("the page and its metadata share one fetch per request", async () => {
    const { customers, customerService } = backoffice()
    const get = vi.spyOn(customerService, "get")
    const nav = defineNav({ items: [navItem(customers)] })
    const page = navPage(nav, {
      render: () => null,
      labels: dataLabelsEs,
      client: () => new QueryClient({ defaultOptions: { queries: { staleTime: 0 } } }),
    })
    await page.generateMetadata(props(["customers", "3"]))
    await page.Page(props(["customers", "3"]))
    expect(get).toHaveBeenCalledTimes(1)
    request.current = {}
    await page.Page(props(["customers", "3"]))
    expect(get).toHaveBeenCalledTimes(2)
  })
})
