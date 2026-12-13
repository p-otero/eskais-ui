import { afterEach, describe, expect, test, vi } from "vitest"

import {
  hashRouter,
  historyRouter,
  memoryRouter,
  RouterKind,
  tanstackRouter,
  type TanstackRouterLike,
} from "../../src/index.ts"

afterEach(() => {
  window.history.replaceState(null, "", "/")
})

describe("routers", () => {
  test("hashRouter reads and writes the fragment and notifies on hashchange", () => {
    const router = hashRouter()
    const seen: string[] = []
    const stop = router.subscribe(() => seen.push(router.location().pathname))
    router.navigate("/customers/7?tab=orders")
    expect(window.location.hash).toBe("#/customers/7?tab=orders")
    expect(router.location()).toEqual({ pathname: "/customers/7", search: "?tab=orders", hash: "" })
    expect(router.location()).toBe(router.location())
    expect(router.href("/orders")).toBe("#/orders")
    expect(seen).toEqual(["/customers/7"])
    stop()
    expect(router.kind).toBe(RouterKind.hash)
  })

  test("historyRouter pushes paths under its base", () => {
    const router = historyRouter({ base: "/admin" })
    router.navigate("/customers?page=2")
    expect(window.location.pathname).toBe("/admin/customers")
    expect(router.location()).toMatchObject({ pathname: "/customers", search: "?page=2" })
    expect(router.href("/x")).toBe("/admin/x")
  })

  test("a blocked memory router asks before leaving", async () => {
    const router = memoryRouter("/a")
    const ask = vi.fn(() => Promise.resolve(false))
    const dirty = true
    const unblock = router.block?.(() => dirty, ask)
    router.navigate("/b")
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    expect(router.location().pathname).toBe("/a")
    unblock?.()
    router.navigate("/b")
    expect(router.location().pathname).toBe("/b")
  })

  test("tanstackRouter goes through the router's history, given lazily", () => {
    let path = "/customers"
    const listeners = new Set<() => void>()
    const fake: TanstackRouterLike = {
      history: {
        get location() {
          return { pathname: path, search: "", hash: "" }
        },
        subscribe: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        push(next) {
          path = next
          for (const listener of listeners) listener()
        },
        replace(next) {
          path = next
        },
        createHref: (to) => `/app${to}`,
      },
    }
    const router = tanstackRouter(() => fake)
    const seen = vi.fn()
    router.subscribe(seen)
    router.navigate("/orders")
    expect(router.location().pathname).toBe("/orders")
    expect(seen).toHaveBeenCalledTimes(1)
    expect(router.href("/x")).toBe("/app/x")
  })
})
