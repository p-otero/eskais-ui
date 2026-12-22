import { dehydrate, QueryClient, QueryClientProvider, useQuery, type DehydratedState } from "@tanstack/react-query"
import { isValidElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, test, vi } from "vitest"

import { createSession, defineNav, navItem, ScreenKind, type NavPlace } from "../../src/index.ts"
import { isRecord, valueAt } from "../../src/entry/blocks.ts"
import { navPage, nextSession, resourcePage } from "../../src/next/server/index.ts"
import { ScreenHydration, type NextScreen } from "../../src/next/index.ts"
import { resourceDetailKey, resourceDetailWithKey } from "../../src/react/keys.ts"
import { spanish } from "../fixtures/locales.ts"
import { backoffice, type Customer } from "../fixtures.ts"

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
  const rendered: NavPlace[] = []
  const client = new QueryClient()
  const page = navPage(nav, {
    render: (screen) => {
      rendered.push(screen)
      return null
    },
    locale: spanish,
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
    const { page, rendered, customers, countries, customerService } = setup()
    const row = await customerService.get(3, { signal: new AbortController().signal })
    const node = await page.Page(props(["customers", "3"]))
    expect(rendered.at(-1)).toMatchObject({ resource: customers, screen: ScreenKind.detail, id: 3 })
    expect(stateOf(node).queries.map((query) => query.queryKey)).toEqual([
      resourceDetailKey(customers, "3"),
      resourceDetailWithKey(customers, "3", ["country"]),
      resourceDetailKey(countries, String(row.countryId)),
    ])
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

  test("a page of the manifest's own renders with its item's title, and nothing read", async () => {
    const { customers } = backoffice()
    const rendered: NavPlace[] = []
    const nav = defineNav({
      items: [{ id: "today", label: "Hoy", to: "/", screen: () => null }, navItem(customers)],
    })
    const page = navPage(nav, { render: (place) => (rendered.push(place), null), client: () => new QueryClient() })
    expect(stateOf(await page.Page(props())).queries).toEqual([])
    expect(rendered).toMatchObject([{ item: { id: "today" }, pathname: "/" }])
    expect(await page.generateMetadata(props())).toEqual({ title: "Hoy" })
    const guardedPage = navPage(nav, { render: () => null, signIn: "/sign-in" })
    await expect(guardedPage.Page(props())).rejects.toThrow("NEXT_REDIRECT /sign-in")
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

function signInPages(user: { id: string } | null) {
  const { nav, customers } = setup()
  const options = {
    render: () => null,
    client: () => new QueryClient(),
    session: () => createSession({ user }),
    signIn: "/sign-in",
  }
  return {
    nav: navPage(nav, options),
    admin: navPage(nav, { ...options, base: "/admin" }),
    empty: navPage(defineNav({ items: [] }), options),
    resource: resourcePage(customers, options),
    detail: resourcePage(customers, { ...options, screen: ScreenKind.detail }),
  }
}

const toSignIn = (next: string) => `NEXT_REDIRECT /sign-in?next=${encodeURIComponent(next)}`

describe("signIn", () => {
  test("a signed-out person goes to sign in from every path, with a screen or without", async () => {
    const pages = signInPages(null)
    await expect(pages.nav.Page(props(["customers", "3"], { tab: "orders" }))).rejects.toThrow(
      toSignIn("/customers/3?tab=orders"),
    )
    await expect(pages.nav.Page(props(["reports", "q 1"], { year: "2026" }))).rejects.toThrow(
      toSignIn("/reports/q%201?year=2026"),
    )
    await expect(pages.nav.generateMetadata(props(["reports"]))).rejects.toThrow(toSignIn("/reports"))
    await expect(pages.admin.Page(props(["reports"]))).rejects.toThrow(toSignIn("/admin/reports"))
    await expect(pages.resource.Page(props(["3", "nothing", "here"]))).rejects.toThrow(
      toSignIn("/customers/3/nothing/here"),
    )
    await expect(
      pages.detail.Page({ params: Promise.resolve({ id: "4" }), searchParams: Promise.resolve({}) }),
    ).rejects.toThrow(toSignIn("/customers/4"))
  })

  test("the root asks to sign in without a next, also when the nav has no page to go to", async () => {
    const pages = signInPages(null)
    await expect(pages.nav.Page(props())).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/u)
    await expect(pages.empty.Page(props())).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/u)
  })

  test("next never leaves the app's origin", async () => {
    await expect(signInPages(null).nav.Page(props(["", "evil.example"]))).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/u)
  })

  test("a signed-in person still gets notFound, and the root's first page", async () => {
    const pages = signInPages({ id: "u1" })
    await expect(pages.nav.Page(props(["reports"]))).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(pages.resource.Page(props(["3", "nothing", "here"]))).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(pages.nav.Page(props())).rejects.toThrow("NEXT_REDIRECT /customers")
  })
})

const exceptTheThird = ({ row }: { row: Customer | undefined }) => row?.id !== 3

function guarded() {
  const { customers: hidden } = backoffice({
    can: { get: exceptTheThird, create: exceptTheThird, update: exceptTheThird, remove: exceptTheThird },
  })
  const page = resourcePage(hidden, { render: () => null, client: () => new QueryClient() })
  return { hidden, page }
}

describe("a row rule in can", () => {
  test("keeps a refused record out of the HTML and the title, as resourceHandler answers 403", async () => {
    const { hidden, page } = guarded()
    const record = { params: Promise.resolve({ slug: ["3"] }), searchParams: Promise.resolve({}) }
    expect(stateOf(await page.Page(record)).queries).toEqual([])
    expect(await page.generateMetadata(record)).toEqual({ title: hidden.label(1) })
    const listed = stateOf(await page.Page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }))
    const ids = listed.queries.flatMap((query) => {
      const data = query.state.data
      return isRecord(data) && Array.isArray(data.items) ? data.items.map((row) => valueAt(row, "id")) : []
    })
    expect(ids.length).toBeGreaterThan(0)
    expect(ids).not.toContain(3)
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
    await resourcePage(customers, { ...options, screen: ScreenKind.detail }).Page({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    })
    await resourcePage(customers, { ...options, screen: ScreenKind.create }).Page({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    })
    expect(seen.map((screen) => [screen.screen, screen.id])).toEqual([
      [ScreenKind.edit, 3],
      [ScreenKind.detail, 4],
      [ScreenKind.create, undefined],
    ])
  })
})

describe("nextSession", () => {
  test("reads the request's cookies and headers", async () => {
    const getSession = nextSession(({ cookies, headers }) =>
      createSession({ user: { role: cookies.get("role")?.value }, tenant: headers.get("x-org") ?? "" }),
    )
    const session = await getSession()
    expect(session?.user).toEqual({ role: "viewer" })
    expect(session?.tenant).toBe("acme")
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
