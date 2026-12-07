import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test } from "vitest"

import {
  createSession,
  defineNav,
  defineView,
  memoryRouter,
  navItem,
  ResourceScreen,
  type CallContext,
} from "../../src/index.ts"
import { navScreen, pathOfParams, resourceScreen } from "../../src/next/index.ts"
import { prefetchScreen } from "../../src/next/server/prefetch.ts"
import { resourceDetailKey, resourceTableQuery } from "../../src/react/keys.ts"
import { backoffice } from "../fixtures.ts"

describe("Next.js screens", () => {
  test("a catch-all's segments become the app's path", () => {
    expect(pathOfParams({})).toBe("/")
    expect(pathOfParams({ path: ["customers", "7", "edit"] })).toBe("/customers/7/edit")
    expect(pathOfParams({ slug: ["7"] }, "/customers/")).toBe("/customers/7")
    expect(pathOfParams({ slug: undefined }, "/customers")).toBe("/customers")
    expect(pathOfParams({ path: ["a b", "50%"] })).toBe("/a%20b/50%25")
  })

  test("the manifest finds the resource and screen of a path, with the id parsed", () => {
    const { customers, countries } = backoffice()
    const nav = defineNav({ items: [navItem(customers), navItem(countries)] })
    expect(navScreen(nav, "/customers")).toMatchObject({ resource: customers, screen: ResourceScreen.list })
    expect(navScreen(nav, "/customers/new")?.screen).toBe(ResourceScreen.create)
    expect(navScreen(nav, "/countries/34/edit")).toMatchObject({ resource: countries, screen: "edit", id: 34 })
    expect(navScreen(nav, "/customers/7/edit/more")).toBeUndefined()
    expect(navScreen(nav, "/orders")).toBeUndefined()
    expect(resourceScreen(customers, "/customers/3")).toMatchObject({ screen: ResourceScreen.detail, id: 3 })
  })

  test("a manifest without a router has one in memory, and binds another with withRouter", () => {
    const { customers } = backoffice()
    const nav = defineNav({ items: [navItem(customers)] })
    expect(nav.current()).toBeUndefined()
    const bound = nav.withRouter(memoryRouter("/customers/3"))
    expect(bound.current()?.id).toBe("customers")
    expect(bound.items()).toEqual(nav.items())
    expect(nav.router).not.toBe(bound.router)
  })

  test("a view starts from the URL's query", () => {
    const { customers } = backoffice()
    const view = defineView(customers, { search: "?status=blocked&page=2&sort=name.desc&q=zen" })
    expect(view.getState()).toMatchObject({
      filter: { status: "blocked" },
      page: 2,
      search: "zen",
      sort: [{ field: "name", direction: "desc" }],
    })
    expect(defineView(customers, { search: "?page=2", url: false }).getState().page).toBe(1)
  })
})

describe("prefetchScreen", () => {
  test("a list's first page and its count land under the table's keys", async () => {
    const { customers } = backoffice()
    const client = new QueryClient()
    const screen = resourceScreen(customers, "/customers")!
    await prefetchScreen(client, screen, { search: "?status=blocked" })
    const table = resourceTableQuery(customers, defineView(customers, { search: "?status=blocked" }))
    expect(table.page).toEqual([
      "app-sdk",
      "customers",
      [null, null],
      "page",
      { status: "blocked" },
      customers.defaultSort,
      { page: 1 },
      25,
    ])
    const page = client.getQueryData<{ items: { status: string }[] }>(table.page)
    expect(page?.items.length).toBeGreaterThan(0)
    expect(page?.items.every((row) => row.status === "blocked")).toBe(true)
    expect(client.getQueryData(table.total!)).toBeGreaterThan(0)
  })

  test("a scope and a base filter key the source the way ResourceTable does", () => {
    const { customers } = backoffice()
    const view = defineView(customers, {
      baseFilter: { countryId: 34 },
      scopes: [{ id: "blocked", label: "Blocked", filter: { status: "blocked" } }],
    })
    expect(resourceTableQuery(customers, view).page.slice(0, 4)).toEqual([
      "app-sdk",
      "customers",
      "fixed",
      JSON.stringify({ countryId: 34, status: "blocked" }),
    ])
    expect(resourceTableQuery(customers, view).query.filter).toEqual({ countryId: 34, status: "blocked" })
  })

  test("a record's screen fetches the record; a missing one is notFound", async () => {
    const { customers } = backoffice()
    const client = new QueryClient()
    const found = await prefetchScreen(client, resourceScreen(customers, "/customers/3/edit")!)
    expect(found.notFound).toBe(false)
    expect(client.getQueryData(resourceDetailKey(customers, "3"))).toEqual(found.row)
    const missing = await prefetchScreen(client, resourceScreen(customers, "/customers/9999")!)
    expect(missing).toEqual({ notFound: true })
  })

  test("the server's service answers instead of the resource's, with the session", async () => {
    const { customers, customerService } = backoffice()
    const session = createSession({ user: { name: "Ana" } })
    const seen: unknown[] = []
    const client = new QueryClient()
    await prefetchScreen(client, resourceScreen(customers, "/customers/3")!, {
      session,
      service: {
        ...customerService,
        get: (id: number, context: CallContext) => {
          seen.push(context.session)
          return customerService.get(id, context)
        },
      },
    })
    expect(seen).toEqual([session])
  })

  test("a screen the session may not see fetches nothing", async () => {
    const { customers } = backoffice()
    const client = new QueryClient()
    const session = createSession({ user: null, can: () => ({ allowed: false, reason: "No." }) })
    await prefetchScreen(client, resourceScreen(customers, "/customers")!, { session })
    await prefetchScreen(client, resourceScreen(customers, "/customers/3")!, { session })
    expect(client.getQueryCache().getAll()).toEqual([])
  })
})
