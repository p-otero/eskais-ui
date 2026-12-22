import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { ActionRefusedError } from "../../src/index.ts"
import {
  defineNotifications,
  LiveStatus,
  memoryNotifications,
  NotificationAct,
  type Notification,
  type NotificationArrival,
  type NotificationIds,
  type NotificationOpenContext,
  type NotificationsBackend,
} from "../../src/entry/live.ts"
import { memoryRouter, type CallContext } from "../../src/index.ts"
import { type TabChannel } from "../../src/entry/auth.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useNotifications } from "../../src/react/entry/live.ts"
import { tabHub } from "../session/tab-hub.ts"
import { denied } from "../decisions.ts"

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
      <DataLayer client={client} router={router} locale="en">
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
    expect(() => result.current.markRead("nope")).toThrow(ActionRefusedError)
    expect(() => result.current.archive("nope")).toThrow('no notification on show named "nope"')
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
    expect(result.current.checkOpen(digest)).toEqual(denied())
    await expect(result.current.open(digest)).rejects.toThrow("[unavailable:open]")
  })

  test("what arrives reaches one tab, only a visible one, and kinds without toasts too", async () => {
    const hub = tabHub()
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const channels: TabChannel[] = [hub(), hub()]
    const tabs = channels.map((channel, index) =>
      defineNotifications({ id: "shared", kinds, backend, channel, label: `tab ${String(index)}` }),
    )
    const arrived = tabs.map(() =>
      vi.fn<(rows: readonly Notification<NotificationKind>[], context: NotificationArrival) => void>(),
    )
    const hooks = tabs.map((tab, index) =>
      renderHook(() => useNotifications(tab, { onArrive: arrived[index] }), { wrapper: wrapperFor() }),
    )
    await rowsIn(hooks, 1)
    act(() => backend.push(next("n2")))
    await rowsIn(hooks, 2)
    const calls = arrived.map((spy) => spy.mock.calls.length)
    expect(calls.reduce((sum, count) => sum + count, 0)).toBe(1)
    expect(arrived.flatMap((spy) => spy.mock.calls.flatMap(([rows]) => rows.map((row) => row.id)))).toEqual(["n2"])
    expect(arrived.flatMap((spy) => spy.mock.calls.map(([, context]) => context.hidden))).toEqual([false])

    setVisibility("hidden")
    act(() => backend.push(next("n3")))
    await rowsIn(hooks, 3)
    expect(arrived.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(1)

    setVisibility("visible")
    act(() => backend.push(next("n4", NotificationKind.digest)))
    await rowsIn(hooks, 4)
    const all = arrived.flatMap((spy) => spy.mock.calls.flatMap(([rows]) => rows.map((row) => row.id)))
    expect(all).toEqual(["n2", "n4"])
    expect(tabs[0]!.shouldToast(next("n5", NotificationKind.digest))).toBe(false)
  })

  test("with arriveWhileHidden, hidden tabs bid and one of them gets each arrival, once", async () => {
    const hub = tabHub()
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const tabs = [hub(), hub(), hub()].map((channel) => defineNotifications({ id: "hidden", kinds, backend, channel }))
    const arrived = tabs.map(() =>
      vi.fn<(rows: readonly Notification<NotificationKind>[], context: NotificationArrival) => void>(),
    )
    const hooks = tabs.map((tab, index) =>
      renderHook(() => useNotifications(tab, { onArrive: arrived[index], arriveWhileHidden: true }), {
        wrapper: wrapperFor(),
      }),
    )
    await rowsIn(hooks, 1)
    setVisibility("hidden")
    act(() => backend.push(next("n2")))
    await rowsIn(hooks, 2)
    await waitFor(() => expect(arrived.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 400))
    const calls = arrived.flatMap((spy) => spy.mock.calls)
    expect(calls).toHaveLength(1)
    expect(calls[0]![0].map((row) => row.id)).toEqual(["n2"])
    expect(calls[0]![1].hidden).toBe(true)
  })

  test("an act the backend lacks refuses with why, and without markSeen the badge counts the unread", async () => {
    const backend = memoryNotifications<NotificationKind>({
      rows: [next("n1"), next("n2")],
      supports: [NotificationAct.markUnread],
    })
    const notifications = defineNotifications({ id: "partial", kinds, backend })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor() })
    await waitFor(() => expect(result.current.unseen).toBe(2))
    expect(result.current.supports(NotificationAct.archive)).toBe(false)
    expect(result.current.supports(NotificationAct.markUnread)).toBe(true)
    expect(() => result.current.archive("n1")).toThrow("archive isn't available: the backend doesn't support it.")
    expect(() => result.current.markSeen()).toThrow("[unavailable:markSeen]")
    expect(() => result.current.remove("n1")).toThrow(ActionRefusedError)
    await act(() => result.current.markRead("n1"))
    await waitFor(() => expect(result.current.unseen).toBe(1))
    expect(result.current.unread).toBe(1)
  })

  test("removing takes them out at once, puts them back when it fails, and reaches the other tab", async () => {
    const hub = tabHub()
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1"), next("n2"), next("n3")] })
    let failing: Promise<void> | undefined
    const flaky = {
      ...polledOnly(backend),
      remove: (input: NotificationIds, context: CallContext) =>
        failing ? failing.then(() => Promise.reject(new Error("down"))) : backend.remove!(input, context),
    }
    const tabs = [hub(), hub()].map((channel) =>
      defineNotifications({ id: "removing", kinds, backend: flaky, channel }),
    )
    const [one, two] = tabs.map((tab) => renderHook(() => useNotifications(tab), { wrapper: wrapperFor() }))
    await rowsIn([one!, two!], 3)
    const gate = Promise.withResolvers<void>()
    failing = gate.promise
    let removal: Promise<true> | undefined
    act(() => {
      removal = one!.result.current.remove("n1")
      removal.catch(() => undefined)
    })
    await waitFor(() => expect(one!.result.current.rows.map((row) => row.id)).toEqual(["n3", "n2"]))
    await act(async () => {
      gate.resolve()
      await expect(removal).rejects.toThrow("down")
    })
    expect(one!.result.current.rows.map((row) => row.id)).toEqual(["n3", "n2", "n1"])
    failing = undefined
    await act(() => one!.result.current.remove(["n1", "n2"]))
    expect(backend.rows().map((row) => row.id)).toEqual(["n3"])
    await waitFor(() => expect(two!.result.current.rows.map((row) => row.id)).toEqual(["n3"]))
    await act(() => two!.result.current.removeAll())
    expect(backend.rows()).toEqual([])
  })

  test("the definition's open goes in place of the router, after the read, and its failure rejects", async () => {
    const router = memoryRouter("/")
    const backend = memoryNotifications<NotificationKind>({ rows: [next("n1")] })
    const opened = vi.fn<(row: Notification<NotificationKind>, context: NotificationOpenContext) => Promise<void>>(() =>
      Promise.resolve(),
    )
    const notifications = defineNotifications({ id: "delegated", kinds, backend, open: opened })
    const { result } = renderHook(() => useNotifications(notifications), { wrapper: wrapperFor(router) })
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(() => result.current.open(result.current.rows[0]!))
    expect(router.location().pathname).toBe("/")
    expect(opened).toHaveBeenCalledWith(
      expect.objectContaining({ id: "n1" }),
      expect.objectContaining({ path: "/threads/n1", router }),
    )
    expect(backend.rows()[0]?.readAt).toBeTruthy()
    opened.mockRejectedValueOnce(new Error("no such filter"))
    await expect(result.current.open(result.current.rows[0]!)).rejects.toThrow("no such filter")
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
