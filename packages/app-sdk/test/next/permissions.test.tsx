import { QueryClient, type DehydratedState } from "@tanstack/react-query"
import { renderHook } from "@testing-library/react"
import { isValidElement } from "react"
import { describe, expect, test, vi } from "vitest"

import { dataLabelsEs, defineNav, definePermissions, navItem, ResourceAction } from "../../src/index.ts"
import { navPage, nextPermissionSession } from "../../src/next/server/index.ts"
import { usePermissionSession } from "../../src/react/index.ts"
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
  cookies: () => Promise.resolve(new Map([["role", { name: "role", value: "auditor" }]])),
  headers: () => Promise.resolve(new Headers()),
}))

const Op = { read: "read", write: "write" } as const
type Claims = { role: string; grants: Readonly<Record<string, readonly (typeof Op)[keyof typeof Op][]>> }

const permissions = definePermissions({
  operations: Op,
  uses: { list: Op.read, create: Op.write, update: Op.write, remove: Op.write },
  roles: (claims: Claims) => claims.role,
  grants: (claims) => claims.grants,
  rules: { roles: { admin: { read: true, write: true } } },
})

const server = nextPermissionSession(permissions, ({ cookies }) => {
  const role = cookies.get("role")?.value ?? "guest"
  const grants: Claims["grants"] = role === "auditor" ? { countries: [Op.read] } : {}
  return { user: { name: "Ana" }, claims: { role, grants } }
})

const props = (path: string[]) => ({ params: Promise.resolve({ path }), searchParams: Promise.resolve({}) })

function stateOf(node: unknown): DehydratedState {
  if (!isValidElement<{ state: DehydratedState }>(node)) throw new Error("Not an element.")
  return node.props.state
}

describe("permissions on Next.js", () => {
  test("the server's session comes from the request, and its payload hydrates the browser's", async () => {
    const session = await server.getSession()
    expect(session?.claims).toEqual({ role: "auditor", grants: { countries: [Op.read] } })
    expect(session?.can(ResourceAction.list, { resource: "countries" })).toBe(true)
    expect(session?.can(ResourceAction.list, { resource: "customers" })).toBe(false)
    const sent = await server.payload()
    expect(JSON.parse(JSON.stringify(sent))).toEqual(sent)
    const payload = structuredClone(sent)
    const { result } = renderHook(() => usePermissionSession(permissions, payload))
    expect(result.current?.user).toEqual({ name: "Ana" })
    expect(result.current?.can(ResourceAction.list, { resource: "countries" })).toBe(true)
    expect(result.current?.can(ResourceAction.list, { resource: "customers" })).toBe(false)
    expect(renderHook(() => usePermissionSession(permissions, null)).result.current).toBeUndefined()
  })

  test("navPage doesn't read a screen the session may not open, and renders it for the route guard", async () => {
    const { customers, countries } = backoffice()
    const nav = defineNav({ items: [navItem(customers), navItem(countries)] })
    const client = new QueryClient()
    const rendered: string[] = []
    const page = navPage(nav, {
      render: (screen) => {
        rendered.push(screen.resource.key)
        return null
      },
      session: server.getSession,
      labels: dataLabelsEs,
      client: () => client,
    })
    expect(stateOf(await page.Page(props(["customers"]))).queries).toEqual([])
    expect(rendered).toEqual(["customers"])
    expect(stateOf(await page.Page(props(["countries"]))).queries.length).toBeGreaterThan(0)
  })
})
