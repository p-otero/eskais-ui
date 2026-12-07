import { dehydrate, QueryClient, QueryClientProvider, useQuery, type DehydratedState } from "@tanstack/react-query"
import { isValidElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, test, vi } from "vitest"

import { createSession, dataLabelsEs, defineNav, navItem, ResourceScreen } from "../../src/index.ts"
import { navPage, nextSession, resourcePage } from "../../src/next/server/index.ts"
import { ScreenHydration, type NextScreen } from "../../src/next/index.ts"
import { resourceDetailKey } from "../../src/react/keys.ts"
import { backoffice } from "../fixtures.ts"

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND")
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  },
}))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(new Map([["role", { name: "role", value: "viewer" }]])),
  headers: () => Promise.resolve(new Headers({ "x-org": "acme" })),
}))

const props = (path?: string[], search: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve(path === undefined ? {} : { path }),
  searchParams: Promise.resolve(search),
})

function setup() {
  const fixtures = backoffice()
  const nav = defineNav({ items: [navItem(fixtures.customers), navItem(fixtures.countries)] })
  const rendered: NextScreen[] = []
  const client = new QueryClient()
  const page = navPage(nav, {
    render: (screen) => {
      rendered.push(screen)
      return null
    },
    labels: dataLabelsEs,
    client: () => client,
  })
  return { ...fixtures, nav, page, rendered, client }
}

function stateOf(node: unknown): DehydratedState {
  if (!isValidElement<{ state: DehydratedState }>(node)) throw new Error("Not an element.")
  return node.props.state
}

describe("navPage", () => {
  test("renders the path's screen with its query dehydrated", async () => {
    const { page, rendered, customers } = setup()
    const node = await page.Page(props(["customers", "3"]))
    expect(rendered.at(-1)).toMatchObject({ resource: customers, screen: ResourceScreen.detail, id: 3 })
    expect(stateOf(node).queries.map((query) => query.queryKey)).toEqual([resourceDetailKey(customers, "3")])
  })

  test("titles each screen from the resource, the labels and the record", async () => {
    const { page, customers, customerService } = setup()
    const row = await customerService.get(3, { signal: new AbortController().signal })
    expect(await page.generateMetadata(props(["customers"]))).toEqual({ title: "Clientes" })
    expect(await page.generateMetadata(props(["customers", "new"]))).toEqual({ title: "Nuevo cliente" })
    expect(await page.generateMetadata(props(["customers", "3"]))).toEqual({ title: customers.title(row) })
    expect(await page.generateMetadata(props(["customers", "3", "edit"]))).toEqual({
      title: `Editar ${customers.title(row)}`,
    })
  })

  test("an unknown path or record is notFound, and the root goes to the first page", async () => {
    const { page } = setup()
    await expect(page.Page(props(["orders"]))).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(page.Page(props(["customers", "9999"]))).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(page.generateMetadata(props(["customers", "9999"]))).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(page.Page(props())).rejects.toThrow("NEXT_REDIRECT /customers")
  })

  test("the page's query string sets the list's first page", async () => {
    const { page } = setup()
    const node = await page.Page(props(["customers"], { status: "blocked", page: "2" }))
    const [query] = stateOf(node).queries
    expect(query?.queryKey).toEqual([
      "app-sdk",
      "customers",
      [null, null],
      "page",
      { status: "blocked" },
      [{ field: "name", direction: "asc" }],
      { page: 2 },
      25,
    ])
  })
})

describe("resourcePage", () => {
  test("reads its own catch-all, or a fixed screen and the id param", async () => {
    const { customers } = backoffice()
    const seen: NextScreen[] = []
    const options = { render: (screen: NextScreen) => (seen.push(screen), null), client: () => new QueryClient() }
    await resourcePage(customers, options).Page({
      params: Promise.resolve({ slug: ["3", "edit"] }),
      searchParams: Promise.resolve({}),
    })
    await resourcePage(customers, { ...options, screen: ResourceScreen.detail }).Page({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    })
    await resourcePage(customers, { ...options, screen: ResourceScreen.create }).Page({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    expect(seen.map((screen) => [screen.screen, screen.id])).toEqual([
      [ResourceScreen.edit, 3],
      [ResourceScreen.detail, 4],
      [ResourceScreen.create, undefined],
    ])
  })
})

describe("nextSession", () => {
  test("reads the request's cookies and headers", async () => {
    const getSession = nextSession(({ cookies, headers }) =>
      createSession({ user: { role: cookies.get("role")?.value }, organization: headers.get("x-org") ?? "" }),
    )
    const session = await getSession()
    expect(session?.user).toEqual({ role: "viewer" })
    expect(session?.organization).toBe("acme")
  })
})

describe("ScreenHydration", () => {
  test("fills a query a layout above created without data, during the render", () => {
    const { customers } = backoffice()
    const key = resourceDetailKey(customers, "3")
    const server = new QueryClient()
    server.setQueryData(key, { name: "Atlas" })
    const state = dehydrate(server)
    function Title() {
      const { data } = useQuery<{ name: string }>({ queryKey: key, queryFn: () => new Promise(() => {}) })
      return <span>{data?.name ?? "…"}</span>
    }
    const html = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <Title />
        <ScreenHydration state={state}>
          <Title />
        </ScreenHydration>
      </QueryClientProvider>,
    )
    expect(html).toBe("<span>…</span><span>Atlas</span>")
  })
})
