import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { createSession, defineApp, defineNav, defineView, navItem, RouterKind } from "../../src/index.ts"
import { defineTenant, TenantLanding, TenantLocation, type TenantPlace } from "../../src/entry/settings.ts"
import { useNextRouter } from "../../src/next/index.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useTenant } from "../../src/react/entry/settings.ts"
import { backoffice } from "../fixtures.ts"
import { allowed } from "../decisions.ts"

const next = vi.hoisted(() => ({
  pathname: "/admin/customers",
  search: "status=blocked",
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}))

vi.mock("next/navigation", () => {
  const router = { push: next.push, replace: next.replace }
  return {
    usePathname: () => next.pathname,
    useSearchParams: () => new URLSearchParams(next.search),
    useRouter: () => router,
  }
})

afterEach(() => {
  window.history.replaceState(null, "", "/")
  next.pathname = "/admin/customers"
  next.search = "status=blocked"
  next.push.mockReset()
  next.replace.mockReset()
})

describe("useNextRouter", () => {
  test("reads the location below its base from Next's hooks", () => {
    const { result } = renderHook(() => useNextRouter({ base: "/admin" }))
    expect(result.current.kind).toBe(RouterKind.next)
    expect(result.current.location()).toEqual({ pathname: "/customers", search: "?status=blocked", hash: "" })
    expect(result.current.href("/orders")).toBe("/admin/orders")
  })

  test("a new path goes through the Next router; a new query alone through the History API", () => {
    const { result } = renderHook(() => useNextRouter({ base: "/admin" }))
    const seen: string[] = []
    result.current.subscribe(() => seen.push(result.current.location().search))
    result.current.navigate("/customers?status=active", { replace: true })
    expect(window.location.pathname + window.location.search).toBe("/admin/customers?status=active")
    expect(result.current.location().search).toBe("?status=active")
    expect(seen).toEqual(["?status=active"])
    result.current.navigate("/customers/7")
    expect(next.push).toHaveBeenCalledWith("/admin/customers/7")
    result.current.navigate("/orders", { replace: true })
    expect(next.replace).toHaveBeenCalledWith("/admin/orders", { scroll: false })
  })

  test("follows Next when its pathname changes, and keeps the same adapter", () => {
    const { result, rerender } = renderHook(() => useNextRouter())
    const first = result.current
    const seen: string[] = []
    first.subscribe(() => seen.push(first.location().pathname))
    next.pathname = "/customers/7"
    next.search = ""
    act(() => rerender())
    expect(result.current).toBe(first)
    expect(first.location()).toEqual({ pathname: "/customers/7", search: "", hash: "" })
    expect(seen).toEqual(["/customers/7"])
  })

  test("a block asks before leaving", async () => {
    const { result } = renderHook(() => useNextRouter())
    let answer = false
    const release = result.current.block?.(
      () => true,
      () => Promise.resolve(answer),
    )
    result.current.navigate("/orders")
    await Promise.resolve()
    await Promise.resolve()
    expect(next.push).not.toHaveBeenCalled()
    answer = true
    result.current.navigate("/orders")
    await vi.waitFor(() => expect(next.push).toHaveBeenCalledWith("/orders"))
    release?.()
  })
})

const workspaces = (location: TenantPlace = { kind: TenantLocation.path }, landing?: TenantLanding) =>
  defineTenant({
    location,
    landing,
    list: () =>
      Promise.resolve([
        { id: "acme", name: "Acme" },
        { id: "globex", name: "Globex" },
      ]),
  })

function at(pathname: string, search = "") {
  next.pathname = pathname
  next.search = search
}

describe("useNextRouter in a path tenant", () => {
  test("its paths are inside the tenant, and links and navigations keep the base and the segment", () => {
    at("/app/t/acme/orders")
    const { result } = renderHook(() => useNextRouter({ base: "/app", tenant: workspaces() }))
    expect(result.current.location()).toEqual({ pathname: "/orders", search: "", hash: "" })
    expect(result.current.href("/orders/42")).toBe("/app/t/acme/orders/42")
    expect(result.current.href("/")).toBe("/app/t/acme/")
    result.current.navigate("/orders/42")
    expect(next.push).toHaveBeenCalledWith("/app/t/acme/orders/42")
    result.current.navigate("/orders?status=open", { replace: true })
    expect(window.location.pathname + window.location.search).toBe("/app/t/acme/orders?status=open")
    expect(result.current.location()).toEqual({ pathname: "/orders", search: "?status=open", hash: "" })
  })

  test("view.url and nav links are in the tenant, and the nav's current item reads the path inside it", () => {
    at("/app/t/acme/customers", "page=2")
    const { customers } = backoffice()
    const { result } = renderHook(() => useNextRouter({ base: "/app", tenant: workspaces() }))
    const router = result.current
    const nav = defineNav({ router, items: [navItem(customers)] })
    const item = nav.current()
    expect(item?.id).toBe(navItem(customers).id)
    expect(router.href(item?.to ?? "")).toBe("/app/t/acme/customers")
    expect(defineView(customers).url({ page: 3 }, { router })).toBe("/app/t/acme/customers?page=3")
  })

  test("follows a navigation to another tenant, with the same path inside it", () => {
    at("/app/t/acme/orders")
    const { result, rerender } = renderHook(() => useNextRouter({ base: "/app", tenant: workspaces() }))
    const seen: string[] = []
    result.current.subscribe(() => seen.push(result.current.href("/orders")))
    at("/app/t/globex/orders")
    act(() => rerender())
    expect(result.current.location().pathname).toBe("/orders")
    expect(seen).toEqual(["/app/t/globex/orders"])
  })

  test("useTenant's switch changes only the segment, and lands where the tenant says", async () => {
    at("/app/t/acme/orders/7", "tab=lines")
    const client = new QueryClient()
    const run = async (landing: TenantLanding | undefined) => {
      const tenant = workspaces({ kind: TenantLocation.path }, landing)
      const session = createSession({ user: { id: "u1" }, tenant: "acme" })
      function Wrapper({ children }: { children: ReactNode }) {
        const router = useNextRouter({ base: "/app", tenant })
        return (
          <DataLayer client={client} app={defineApp()} user={session.user} tenant={session.tenant} router={router}>
            {children}
          </DataLayer>
        )
      }
      const { result } = renderHook(() => useTenant(tenant), { wrapper: Wrapper })
      await waitFor(() => expect(result.current.tenants).toHaveLength(2))
      await act(async () => {
        expect(await result.current.switchTo("globex")).toEqual(allowed)
      })
    }
    await run(undefined)
    expect(next.push).toHaveBeenLastCalledWith("/app/t/globex/")
    await run(TenantLanding.samePage)
    expect(next.push).toHaveBeenLastCalledWith("/app/t/globex/orders/7")
  })

  test("a base of / and a path outside any tenant stay as they are", () => {
    at("/sign-in")
    const { result } = renderHook(() => useNextRouter({ base: "/", tenant: workspaces() }))
    expect(result.current.location().pathname).toBe("/sign-in")
    expect(result.current.href("/orders")).toBe("/orders")
    expect(result.current.switchTenant).toBeTypeOf("function")
  })

  test("subdomain and in-session tenants leave the router as it was", () => {
    at("/admin/t/acme/orders")
    const subdomain = workspaces({ kind: TenantLocation.subdomain, root: "example.com" })
    for (const tenant of [subdomain, workspaces({ kind: TenantLocation.session })]) {
      const { result } = renderHook(() => useNextRouter({ base: "/admin", tenant }))
      expect(result.current.location().pathname).toBe("/t/acme/orders")
      expect(result.current.href("/orders")).toBe("/admin/orders")
      expect(result.current.switchTenant).toBeUndefined()
    }
  })
})
