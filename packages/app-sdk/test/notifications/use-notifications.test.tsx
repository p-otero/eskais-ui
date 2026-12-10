import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import {
  AppActionRefusedError,
  dataLabelsEn,
  defineNotifications,
  LiveStatus,
  memoryNotifications,
  memoryRouter,
  type Notification,
  type NotificationsBackend,
  type TabChannel,
} from "../../src/index.ts"
import { DataLayer, useNotifications } from "../../src/react/index.ts"
import { tabHub } from "../session/tab-hub.ts"

const NotificationKind = { mention: "mention", digest: "digest" } as const
type NotificationKind = (typeof NotificationKind)[keyof typeof NotificationKind]

const kinds = {
  [NotificationKind.mention]: { link: (n: Notification<NotificationKind>) => `/threads/${n.id}` },
  [NotificationKind.digest]: { toast: false },
}

let clock = Date.UTC(2026, 11, 10, 9, 0)
const next = (id: string, kind: NotificationKind = NotificationKind.mention): Notification<NotificationKind> => {
  clock += 60_000
  return { id, kind, at: new Date(clock).toISOString() }
}

function polledOnly(backend: NotificationsBackend<NotificationKind>): NotificationsBackend<NotificationKind> {
  const { live: _live, ...rest } = backend
  return rest
}

function wrapperFor(router = memoryRouter("/")) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} router={router} labels={dataLabelsEn} locale="en">
        {children}
      </DataLayer>
    )
  }
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
  document.dispatchEvent(new Event("visibilitychange"))
}

function rowsIn(hooks: readonly { result: { current: { rows: readonly unknown[] } } }[], length: number) {
  return Promise.all(hooks.map((hook) => waitFor(() => expect(hook.result.current.rows).toHaveLength(length))))
}

afterEach(() => {
  vi.useRealTimers()
  setVisibility("visible")
})

describe("useNotifications", () => {
  test("polls the inbox and its counts, and stops while the tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const notifications = defineNotifications({ id: "polled", kinds, backend: polledOnly(backend) })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor() })
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(["n1"]))
    expect(result.current.unseen).toBe(1)
    expect(result.current.liveStatus).toBeUndefined()
    backend.push(next("n2"))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(["n2", "n1"]))
    await waitFor(() => expect(result.current.unseen).toBe(2))
    setVisibility("hidden")
    backend.push(next("n3"))
    await act(() => vi.advanceTimersByTimeAsync(180_000))
    expect(result.current.rows).toHaveLength(2)
  })

  test("a notification pushed live reaches the feed and the counts", async () => {
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const notifications = defineNotifications({ id: "pushed", kinds, backend })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor() })
    await waitFor(() => expect(result.current.liveStatus).toBe(LiveStatus.live))
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => backend.push(next("n2")))
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(["n2", "n1"]))
    await waitFor(() => expect(result.current.unread).toBe(2))
  })

  test("seeing clears the badge and leaves them unread; reading one takes it out of both", async () => {
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1"), next("n2")] })
    const notifications = defineNotifications({ id: "seen", kinds, backend })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor() })
    await waitFor(() => expect(result.current.unseen).toBe(2))
    await act(() => result.current.markSeen())
    expect(result.current.unseen).toBe(0)
    expect(result.current.unread).toBe(2)
    expect(await result.current.markSeen()).toBe(true)
    await act(() => result.current.markRead("n1"))
    await waitFor(() => expect(result.current.unread).toBe(1))
    expect(await result.current.markRead("n1")).toBe(true)
    await act(() => result.current.archive("n2"))
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(["n1"]))
  })

  test("a failed act puts the row and the counts back, and an id it doesn't show is refused with why", async () => {
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const failing = {
      ...backend,
      markRead: () => Promise.reject(new Error("down")),
    }
    const notifications = defineNotifications({ id: "failing", kinds, backend: failing })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor() })
    await waitFor(() => expect(result.current.unread).toBe(1))
    await act(async () => {
      await expect(result.current.markRead("n1")).rejects.toThrow("down")
    })
    expect(result.current.unread).toBe(1)
    expect(result.current.rows[0]?.readAt ?? null).toBeNull()
    expect(() => result.current.markRead("nope")).toThrow(AppActionRefusedError)
    expect(() => result.current.archive("nope")).toThrow("there's no notification nope on show")
  })

  test("opening one marks it read and goes to its link", async () => {
    const router = memoryRouter("/")
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1"), next("n2", NotificationKind.digest)] })
    const notifications = defineNotifications({ id: "open", kinds, backend })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor(router) })
    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    const mention = result.current.rows.find((row) => row.id === "n1")!
    expect(result.current.pathOf(mention)).toBe("/threads/n1")
    await act(() => result.current.open(mention))
    expect(router.location().pathname).toBe("/threads/n1")
    expect(backend.rows().find((row) => row.id === "n1")?.readAt).toBeTruthy()
    const digest = result.current.rows.find((row) => row.id === "n2")!
    expect(result.current.checkOpen(digest)).toMatchObject({ allowed: false })
    await expect(result.current.open(digest)).rejects.toThrow("[unavailable:open]")
  })

  test("what arrives toasts once across tabs, only in the visible one, and not the kinds without toasts", async () => {
    const hub = tabHub()
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const channels: TabChannel[] = [hub(), hub()]
    const tabs = channels.map((channel, index) =>
      defineNotifications({ id: "shared", kinds, backend, channel, label: `tab ${String(index)}` }),
    )
    const arrived = tabs.map(() => vi.fn<(rows: readonly Notification<NotificationKind>[]) => void>())
    const hooks = tabs.map((tab, index) =>
      renderHook(() => useNotifications(tab, { onArrive: arrived[index] }), { wrapper: wrapperFor() }),
    )
    await rowsIn(hooks, 1)
    act(() => backend.push(next("n2")))
    await rowsIn(hooks, 2)
    const calls = arrived.map((spy) => spy.mock.calls.length)
    expect(calls.reduce((sum, count) => sum + count, 0)).toBe(1)
    expect(arrived.flatMap((spy) => spy.mock.calls.flatMap(([rows]) => rows.map((row) => row.id)))).toEqual(["n2"])

    setVisibility("hidden")
    act(() => backend.push(next("n3")))
    await rowsIn(hooks, 3)
    expect(arrived.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(1)

    setVisibility("visible")
    act(() => backend.push(next("n4", NotificationKind.digest)))
    await rowsIn(hooks, 4)
    expect(arrived.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(1)
  })

  test("a read in one tab reaches the other", async () => {
    const hub = tabHub()
    const rows = [next("n1")]
    const left = memoryNotifications<NotificationKind>({ rows })
    const shared = polledOnly(left)
    const tabs = [hub(), hub()].map((channel) => defineNotifications({ id: "sync", kinds, backend: shared, channel }))
    const [one, two] = tabs.map((tab) => renderHook(() => useNotifications(tab), { wrapper: wrapperFor() }))
    await waitFor(() => expect(two!.result.current.unread).toBe(1))
    await act(() => one!.result.current.markRead("n1"))
    await waitFor(() => expect(two!.result.current.rows[0]?.readAt).toBeTruthy())
  })
})
