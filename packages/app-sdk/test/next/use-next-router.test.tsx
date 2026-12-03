import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { RouterKind } from "../../src/index.ts"
import { useNextRouter } from "../../src/next/index.ts"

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
