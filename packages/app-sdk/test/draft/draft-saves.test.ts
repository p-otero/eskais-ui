import { describe, expect, test, vi } from "vitest"

import { createSession, memoryRouter } from "../../src/index.ts"
import { defineDraft, DraftStatus, FlushOn } from "../../src/entry/features.ts"
import { memoryPreferences, type PreferencesStore } from "../../src/entry/settings.ts"
import { valueAt } from "../../src/entry/blocks.ts"

function slowStore() {
  const writes: unknown[] = []
  const pending: (() => void)[] = []
  const values = new Map<string, unknown>()
  const store: PreferencesStore = {
    get: (key) => values.get(key),
    set: (key, value) =>
      new Promise<void>((resolve) => {
        writes.push(valueAt(value, "values") ?? null)
        pending.push(() => {
          values.set(key, value)
          resolve()
        })
      }),
  }
  const settle = async (): Promise<void> => {
    const next = pending.shift()
    if (!next) return
    next()
    await Promise.resolve()
    await Promise.resolve()
    await settle()
  }
  return { store, writes, settle }
}

describe("draft saves", () => {
  test("one save runs at a time, and only the latest one asked meanwhile runs after it", async () => {
    const { store, writes, settle } = slowStore()
    const draft = defineDraft<{ name: string }>({ key: "orders:7", persist: store })
    const first = draft.save({ name: "A" })
    expect(draft.getSnapshot().status).toBe(DraftStatus.saving)
    void draft.save({ name: "AB" })
    const last = draft.save({ name: "ABC" })
    await settle()
    await Promise.all([first, last])
    expect(writes).toEqual([{ name: "A" }, { name: "ABC" }])
    expect(draft.getSnapshot().status).toBe(DraftStatus.saved)
  })

  test("values equal to the stored ones aren't saved again", async () => {
    const set = vi.fn()
    const store = memoryPreferences()
    const draft = defineDraft<{ name: string }>({
      key: "same-values",
      persist: {
        get: store.get,
        set: (key, value) => {
          set(value)
          return store.set(key, value)
        },
      },
    })
    await draft.save({ name: "A" })
    await draft.save({ name: "A" })
    draft.change({ name: "A" })
    await draft.flush()
    expect(set).toHaveBeenCalledTimes(1)
    draft.change({ name: "B" })
    expect(draft.getSnapshot().status).toBe(DraftStatus.dirty)
    await draft.flush()
    expect(set).toHaveBeenCalledTimes(2)
    expect(draft.getSnapshot().status).toBe(DraftStatus.saved)
  })

  test("a failed save reports the error, and the next one recovers", async () => {
    const failure = new Error("quota")
    let fail = true
    const draft = defineDraft<{ n: number }>({
      key: "failing",
      persist: { get: () => undefined, set: () => (fail ? Promise.reject(failure) : Promise.resolve()) },
    })
    await draft.save({ n: 1 })
    expect(draft.getSnapshot()).toMatchObject({ status: DraftStatus.error, error: { message: "quota" } })
    expect(draft.getSnapshot().error?.reason).toBeDefined()
    fail = false
    await draft.save({ n: 2 })
    expect(draft.getSnapshot()).toMatchObject({ status: DraftStatus.saved, error: undefined })
  })

  test("flushes the latest values on a route change, Back, pagehide and the session ending", async () => {
    const store = memoryPreferences()
    const router = memoryRouter("/orders/7/edit")
    let user: { id: number } | null = { id: 1 }
    const listeners = new Set<() => void>()
    const session = createSession({
      user,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    })
    Object.defineProperty(session, "user", { get: () => user })
    const target = new EventTarget()
    const draft = defineDraft<{ note: string }>({
      key: "flushes",
      persist: store,
      flushOn: [FlushOn.routeChange, FlushOn.back, FlushOn.pagehide, FlushOn.sessionEnd],
    })
    const stop = draft.attach({ router, session, target })
    const stored = async () => valueAt(await store.get("flushes"), "values.note")

    draft.change({ note: "route" })
    router.navigate("/orders")
    await vi.waitFor(async () => expect(await stored()).toBe("route"))
    draft.change({ note: "back" })
    target.dispatchEvent(new Event("popstate"))
    await vi.waitFor(async () => expect(await stored()).toBe("back"))
    draft.change({ note: "hidden" })
    target.dispatchEvent(new Event("pagehide"))
    await vi.waitFor(async () => expect(await stored()).toBe("hidden"))
    draft.change({ note: "signed out" })
    user = null
    for (const listener of listeners) listener()
    await vi.waitFor(async () => expect(await stored()).toBe("signed out"))
    draft.change({ note: "unmounted" })
    stop()
    await vi.waitFor(async () => expect(await stored()).toBe("unmounted"))
  })

  test("a session that ended between two watches still flushes", async () => {
    const store = memoryPreferences()
    const draft = defineDraft<{ note: string }>({ key: "relogin", persist: store, flushOn: [FlushOn.sessionEnd] })
    draft.attach({ session: createSession({ user: { id: 1 } }) })()
    draft.change({ note: "typed before the idle logout" })
    draft.attach({ session: createSession({ user: null }) })
    await vi.waitFor(async () =>
      expect(valueAt(await store.get("relogin"), "values")).toEqual({
        note: "typed before the idle logout",
      }),
    )
  })

  test("guard false asks nothing, and guard asks the router while dirty", async () => {
    const router = memoryRouter("/form")
    const ask = vi.fn(() => Promise.resolve(false))
    const off = defineDraft<object>({ key: "off", guard: false, ask })
    off.setDirty(true)
    off.attach({ router })()
    const on = defineDraft<object>({ key: "on", guard: true, ask })
    const release = on.attach({ router })
    on.setDirty(true)
    router.navigate("/away")
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    expect(router.location().pathname).toBe("/form")
    release()
  })
})
