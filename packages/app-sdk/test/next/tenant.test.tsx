import { QueryClient } from "@tanstack/react-query"
import { act } from "@testing-library/react"
import { isValidElement, type ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  claimTenants,
  defineNav,
  definePermissions,
  defineResource,
  defineTenant,
  HttpMethod,
  memoryService,
  navItem,
  ResourceAction,
  TenantLocation,
  type Session,
  type TenantRecord,
} from "../../src/index.ts"
import { ScreenHydration, type NextScreen } from "../../src/next/index.ts"
import { navPage, requestTenant, resourceHandler, tenantSession } from "../../src/next/server/index.ts"
import { DataLayer, useResourceList } from "../../src/react/index.ts"

const host = vi.hoisted(() => ({ value: "acme.example.com" }))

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
  headers: () => Promise.resolve(new Headers({ host: host.value })),
}))

const order = z.object({ id: z.number(), tenantId: z.string(), title: z.string() })
type Order = z.infer<typeof order>

type Claims = { tenants: { id: string; name: string }[] }

const claims: Claims = {
  tenants: [
    { id: "acme", name: "Acme" },
    { id: "globex", name: "Globex" },
  ],
}

const permissions = definePermissions({
  operations: { read: "read", write: "write" },
  uses: { [ResourceAction.list]: "read", [ResourceAction.create]: "write", [ResourceAction.update]: "write" },
})

const tenants = defineTenant({
  location: { kind: TenantLocation.path },
  ...claimTenants((given: Claims) => given.tenants),
  field: "tenantId",
})

function setup() {
  const service = memoryService(order, {
    rows: [
      { id: 1, tenantId: "acme", title: "Acme 1" },
      { id: 2, tenantId: "acme", title: "Acme 2" },
      { id: 3, tenantId: "globex", title: "Globex 3" },
      { id: 4, tenantId: "initech", title: "Initech 4" },
    ],
  })
  const orders = defineResource<Order>()({
    key: "orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    service,
    title: (row) => row.title,
  })
  const asked: (string | undefined)[] = []
  const handler = resourceHandler(orders, {
    tenant: tenants,
    session: ({ tenant }) => {
      asked.push(tenant)
      return permissions.session({ user: { id: "u1" }, claims, tenant })
    },
  })
  const call = async (
    method: typeof HttpMethod.get | typeof HttpMethod.post | typeof HttpMethod.patch,
    tenant: string,
    id?: string,
    body?: unknown,
  ) => {
    const url = `https://app.example.com/t/${tenant}/api/orders${id === undefined ? "" : `/${id}`}`
    const response = await handler[method](
      new Request(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
      { params: Promise.resolve({ tenant, ...(id === undefined ? {} : { id: [id] }) }) },
    )
    return { status: response.status, body: (await response.json()) as unknown }
  }
  return { orders, service, handler, call, asked }
}

describe("resourceHandler in a tenant", () => {
  test("reads only the route's tenant's rows, and its session is in that tenant", async () => {
    const { call, asked } = setup()
    const list = await call(HttpMethod.get, "acme")
    expect(list.status).toBe(200)
    expect(list.body).toMatchObject({ items: [{ id: 1 }, { id: 2 }] })
    expect(asked).toEqual(["acme"])
    expect((await call(HttpMethod.get, "acme", "2")).status).toBe(200)
    expect((await call(HttpMethod.get, "acme", "3")).status).toBe(404)
  })

  test("a tenant the session isn't in answers 404, before anything reads it", async () => {
    const { call, service } = setup()
    const list = vi.spyOn(service, "list")
    expect((await call(HttpMethod.get, "initech")).status).toBe(404)
    expect((await call(HttpMethod.get, "initech", "4")).status).toBe(404)
    expect(list).not.toHaveBeenCalled()
  })

  test("a create carries the route's tenant and an update can't move a row to another", async () => {
    const { call } = setup()
    const created = await call(HttpMethod.post, "globex", undefined, { title: "New", tenantId: "acme" })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ tenantId: "globex", title: "New" })
    const moved = await call(HttpMethod.patch, "acme", "1", { tenantId: "globex" })
    expect(moved.status).toBe(422)
    expect((await call(HttpMethod.patch, "globex", "1", { title: "Mine now" })).status).toBe(404)
    expect((await call(HttpMethod.patch, "acme", "1", { title: "Renamed" })).body).toMatchObject({ title: "Renamed" })
  })

  test("without a tenant, or with an id that can't be one, it answers 403", async () => {
    const { orders, call } = setup()
    expect((await call(HttpMethod.get, "..")).status).toBe(403)
    const handler = resourceHandler(orders, {
      tenant: defineTenant({
        location: { kind: TenantLocation.session },
        list: () => Promise.resolve<TenantRecord[]>([]),
      }),
      session: () => permissions.session({ user: { id: "u1" }, claims }),
    })
    const response = await handler.GET(new Request("https://app/api/orders"), { params: Promise.resolve({}) })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ detail: "No workspace is active." })
  })
})

describe("the request's tenant on the server", () => {
  test("a path location reads the route's param, a subdomain the request's host", async () => {
    expect(await requestTenant(tenants, { params: { tenant: "acme" } })).toBe("acme")
    expect(await requestTenant(tenants, { params: { tenant: ".." } })).toBeUndefined()
    expect(await requestTenant(tenants, { request: new Request("https://app/t/globex/x") })).toBe("globex")
    const bySubdomain = defineTenant({
      location: { kind: TenantLocation.subdomain, root: "example.com" },
      list: () => Promise.resolve<TenantRecord[]>([]),
    })
    expect(await requestTenant(bySubdomain)).toBe("acme")
    host.value = "www.example.com"
    expect(await requestTenant(bySubdomain)).toBeUndefined()
    host.value = "acme.example.com"
  })

  test("tenantSession views the session in a tenant it belongs to, and is null for another", async () => {
    const session = permissions.session({ user: { id: "u1" }, claims })
    expect((await tenantSession(tenants, session, "globex"))?.tenant).toBe("globex")
    expect(await tenantSession(tenants, session, "initech")).toBeNull()
    expect(await tenantSession(tenants, session, undefined)).toBe(session)
  })
})

function page(client: QueryClient, signIn?: string, base?: string) {
  const { orders } = setup()
  const nav = defineNav({ items: [navItem(orders)] })
  const rendered: NextScreen[] = []
  const built = navPage(nav, {
    tenant: tenants,
    ...(base === undefined ? {} : { base }),
    ...(signIn === undefined ? {} : { signIn }),
    session: ({ tenant }) =>
      signIn === undefined ? permissions.session({ user: { id: "u1" }, claims, tenant }) : undefined,
    render: (screen) => {
      rendered.push(screen)
      return <Rows resource={orders} />
    },
    client: () => client,
  })
  return { built, orders, rendered }
}
const props = (tenant: string, path: string[]) => ({
  params: Promise.resolve({ tenant, path }),
  searchParams: Promise.resolve({}),
})

function Rows({ resource }: { resource: ReturnType<typeof setup>["orders"] }) {
  const list = useResourceList(resource)
  return (
    <ul>
      {list.rows.map((row) => (
        <li key={row.id}>{row.title}</li>
      ))}
    </ul>
  )
}

describe("navPage in a tenant", () => {
  test("another tenant's page is notFound and fetches nothing", async () => {
    const client = new QueryClient()
    await expect(page(client).built.Page(props("initech", ["orders"]))).rejects.toThrow("NEXT_NOT_FOUND")
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  test("the home redirect and the sign-in's next path stay in the tenant", async () => {
    await expect(page(new QueryClient()).built.Page(props("acme", []))).rejects.toThrow("NEXT_REDIRECT /t/acme/orders")
    await expect(page(new QueryClient(), "/sign-in").built.Page(props("acme", ["orders"]))).rejects.toThrow(
      `NEXT_REDIRECT /sign-in?next=${encodeURIComponent("/t/acme/orders")}`,
    )
    await expect(page(new QueryClient(), "/sign-in").built.Page(props("acme", ["reports"]))).rejects.toThrow(
      `NEXT_REDIRECT /sign-in?next=${encodeURIComponent("/t/acme/reports")}`,
    )
    await expect(page(new QueryClient(), undefined, "/app").built.Page(props("acme", []))).rejects.toThrow(
      "NEXT_REDIRECT /app/t/acme/orders",
    )
  })

  test("the server prefetches in the tenant and the browser hydrates from it without a request", async () => {
    const server = new QueryClient()
    const { built, orders } = page(server)
    const node = await built.Page(props("acme", ["orders"]))
    if (!isValidElement<{ state: Parameters<typeof ScreenHydration>[0]["state"]; children: ReactNode }>(node))
      throw new Error("Not an element.")
    const keys = node.props.state.queries.map((query) => JSON.stringify(query.queryKey))
    expect(keys.every((key) => key.includes('["acme","u1"]'))).toBe(true)

    const session: Session = permissions.session({ user: { id: "u1" }, claims, tenant: "acme" })
    const tree = (client: QueryClient) => (
      <DataLayer client={client} session={session}>
        <ScreenHydration state={node.props.state}>
          <Rows resource={orders} />
        </ScreenHydration>
      </DataLayer>
    )
    const html = renderToString(tree(new QueryClient()))
    expect(html).toContain("Acme 1")
    expect(html).not.toContain("Globex")
    const list = vi.spyOn(orders.service, "list")
    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await act(async () => {
      hydrateRoot(container, tree(new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })))
      await Promise.resolve()
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    expect(container.textContent).toBe("Acme 1Acme 2")
    expect(list).not.toHaveBeenCalled()
    container.remove()
  })

  test("a browser in another tenant never reads the rows the server rendered for this one", async () => {
    const server = new QueryClient()
    const { built, orders } = page(server)
    const node = await built.Page(props("acme", ["orders"]))
    if (!isValidElement<{ state: Parameters<typeof ScreenHydration>[0]["state"] }>(node))
      throw new Error("Not an element.")
    const other = permissions.session({ user: { id: "u1" }, claims, tenant: "globex" })
    const html = renderToString(
      <DataLayer client={new QueryClient()} session={other}>
        <ScreenHydration state={node.props.state}>
          <Rows resource={orders} />
        </ScreenHydration>
      </DataLayer>,
    )
    expect(html).not.toContain("Acme")
  })
})
