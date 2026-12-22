import { QueryClient, type DehydratedState } from "@tanstack/react-query"
import { renderHook } from "@testing-library/react"
import { isValidElement, type ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { DecisionKind, defineApp, defineNav, memoryRouter, navItem, ResourceAction, type Has } from "../../src/index.ts"
import { navPage, nextSession } from "../../src/next/server/index.ts"
import { DataLayer, usePermission } from "../../src/react/index.ts"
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

const Role = { admin: "admin", auditor: "auditor", guest: "guest" } as const
type User = { name: string; permissions: string[] }

const reads = ({ has }: { has: Has }) => has("customers.read")
const { customers, countries } = backoffice({ can: { list: reads, get: reads } })

const app = defineApp({ resources: [customers, countries] })

const permissionsOf = (role: string) => (role === Role.admin ? ["customers.read"] : [])

const getSession = nextSession(({ cookies }) =>
  app.as({ name: "Ana", permissions: permissionsOf(cookies.get("role")?.value ?? Role.guest) }),
)

const props = (path: string[]) => ({ params: Promise.resolve({ path }), searchParams: Promise.resolve({}) })

function stateOf(node: unknown): DehydratedState {
  if (!isValidElement<{ state: DehydratedState }>(node)) throw new Error("Not an element.")
  return node.props.state
}

describe("permissions on Next.js", () => {
  test("the server acts as the user the request names, and the browser decides the same from the user it's sent", async () => {
    const session = await getSession()
    expect(session?.user).toEqual({ name: "Ana", permissions: [] })
    const sent: User = z
      .object({ name: z.string(), permissions: z.array(z.string()) })
      .parse(JSON.parse(JSON.stringify(session?.user)))
    for (const actor of [app.as(session?.user ?? null), app.as(sent)]) {
      expect(actor.check([ResourceAction.list, countries]).kind).toBe(DecisionKind.allowed)
      expect(actor.check([ResourceAction.list, customers]).kind).toBe(DecisionKind.denied)
    }
    const client = new QueryClient()
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <DataLayer client={client} router={memoryRouter()} app={app} user={sent}>
          {children}
        </DataLayer>
      )
    }
    const { result } = renderHook(() => usePermission("customers.read"), { wrapper: Wrapper })
    expect(result.current).toBe(false)
  })

  test("navPage doesn't read a screen the session may not open, and renders it for the route guard", async () => {
    const nav = defineNav({ items: [navItem(customers), navItem(countries)] })
    const client = new QueryClient()
    const rendered: string[] = []
    const page = navPage(nav, {
      render: (screen) => {
        rendered.push(screen.resource?.key ?? screen.pathname)
        return null
      },
      session: getSession,
      client: () => client,
    })
    expect(stateOf(await page.Page(props(["customers"]))).queries).toEqual([])
    expect(rendered).toEqual(["customers"])
    expect(stateOf(await page.Page(props(["countries"]))).queries.length).toBeGreaterThan(0)
  })
})
