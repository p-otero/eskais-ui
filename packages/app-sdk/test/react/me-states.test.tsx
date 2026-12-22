import { useQuery } from "@tanstack/react-query"
import { act, render, renderHook, screen, waitFor } from "@testing-library/react"
import { describe, expect, test, vi } from "vitest"

import { RefusalKind, SessionStatus, defineAction, defineApp } from "../../src/index.ts"
import { meQueryOf } from "../../src/query/index.ts"
import { DataLayer, useAction, useFeedback, useMe } from "../../src/react/index.ts"

const Permission = { ordersExport: "orders.export" } as const
type Me = { id: number; permissions: readonly string[] }

const exportAll = defineAction({
  id: "me.export",
  can: ({ has }) => has(Permission.ordersExport),
  run: () => Promise.resolve("csv"),
})

const Notices = () =>
  useFeedback().map((notice) => (
    <button key={notice.id} type="button" onClick={notice.action?.onAction}>
      {notice.title} {notice.description} {notice.action?.label}
    </button>
  ))

describe("while the app's me() hasn't answered", () => {
  test("an action is unknown and off, never refused for a permission", async () => {
    const answer = Promise.withResolvers<Me>()
    const app = defineApp({ actions: [exportAll], permissions: Permission, me: () => answer.promise })
    const { result } = renderHook(() => ({ action: useAction(exportAll), me: useMe() }), {
      wrapper: ({ children }) => <DataLayer app={app}>{children}</DataLayer>,
    })
    expect(result.current.me.status).toBe(SessionStatus.loading)
    expect(result.current.action.decision).toMatchObject({ code: RefusalKind.unknown })
    expect(result.current.action.reason).toBe("Still checking who's signed in")
    expect(result.current.action.props.disabled).toBe(true)
    await act(async () => {
      answer.resolve({ id: 1, permissions: [Permission.ordersExport] })
      await answer.promise
    })
    await waitFor(() => {
      expect(result.current.action.reason).toBeUndefined()
    })
    expect(result.current.me.status).toBe(SessionStatus.answered)
  })
})

describe("when the app's me() fails", () => {
  test("the person isn't taken for anonymous: checks stay unknown, the page says so and offers a retry", async () => {
    let calls = 0
    const app = defineApp({
      actions: [exportAll],
      permissions: Permission,
      me: () => {
        calls += 1
        return calls === 1
          ? Promise.reject(new Error("401 Unauthorized"))
          : Promise.resolve<Me>({ id: 1, permissions: [Permission.ordersExport] })
      },
    })
    const seen = vi.fn<(state: { reason: string | undefined; status: string }) => void>()
    function Page() {
      const action = useAction(exportAll)
      const me = useMe()
      seen({ reason: action.reason, status: me.status })
      return null
    }
    render(
      <DataLayer app={app}>
        <Notices />
        <Page />
      </DataLayer>,
    )
    const notice = await screen.findByRole("button", { name: /Couldn't check who's signed in/u })
    expect(notice.textContent).toMatch(/401 Unauthorized.*Try again/u)
    expect(seen).toHaveBeenLastCalledWith({ reason: "Couldn't check who's signed in", status: SessionStatus.failed })
    await act(async () => {
      notice.click()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(seen).toHaveBeenLastCalledWith({ reason: undefined, status: SessionStatus.answered })
    })
    expect(screen.queryByRole("button")).toBeNull()
    expect(calls).toBe(2)
  })
})

describe("me() in the cache", () => {
  test("the app's own useQuery(meQueryOf(app)) and the DataLayer share one request", async () => {
    let calls = 0
    const app = defineApp({
      permissions: Permission,
      me: () => {
        calls += 1
        return Promise.resolve<Me>({ id: 7, permissions: [] })
      },
    })
    function Header() {
      const me = useQuery(meQueryOf(app))
      return <p>{me.data === undefined ? "…" : `Signed in as ${String(me.data.id)}`}</p>
    }
    render(
      <DataLayer app={app}>
        <Header />
      </DataLayer>,
    )
    expect(await screen.findByText("Signed in as 7")).toBeDefined()
    expect(calls).toBe(1)
  })
})
