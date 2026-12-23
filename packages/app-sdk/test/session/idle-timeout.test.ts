import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { createIdleTimeout } from "../../src/session/idle-timeout.ts"
import { createSessionHolds } from "../../src/session/holds.ts"
import { endSession, onSessionEnd, SessionEndReason } from "../../src/index.ts"
import { IdleStatus } from "../../src/entry/auth.ts"
import { tabChannel } from "../../src/session/tab-channel.ts"
import { tabHub } from "./tab-hub.ts"
import { allowed, denied } from "../decisions.ts"

const minute = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 4, 10, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("createIdleTimeout", () => {
  test("warns before the end, ignores activity while warning, and ends with the session's listeners first", async () => {
    const order: string[] = []
    const off = onSessionEnd((ending) => {
      ending.waitUntil(Promise.resolve().then(() => order.push(`flush:${ending.reason}`)))
    })
    const onIdle = vi.fn(() => {
      order.push("onIdle")
    })
    const timeout = createIdleTimeout({
      after: 5 * minute,
      warnFor: minute,
      crossTab: false,
      onIdle,
      holds: createSessionHolds(),
    })
    const detach = timeout.attach()
    expect(timeout.getSnapshot().status).toBe(IdleStatus.active)
    await vi.advanceTimersByTimeAsync(4 * minute)
    expect(timeout.getSnapshot()).toMatchObject({ status: IdleStatus.warning, deadline: Date.now() + minute })
    window.dispatchEvent(new Event("pointerdown"))
    expect(timeout.getSnapshot().status).toBe(IdleStatus.warning)
    await vi.advanceTimersByTimeAsync(minute)
    expect(timeout.getSnapshot().status).toBe(IdleStatus.idle)
    expect(order).toEqual([`flush:${SessionEndReason.idle}`, "onIdle"])
    expect(timeout.stay()).toEqual(denied("the session has already ended"))
    detach()
    off()
  })

  test("activity pushes the end back with one timer, and stay ends the warning", async () => {
    const timeout = createIdleTimeout({
      after: 5 * minute,
      warnFor: minute,
      crossTab: false,
      holds: createSessionHolds(),
    })
    const detach = timeout.attach()
    await vi.advanceTimersByTimeAsync(3 * minute)
    window.dispatchEvent(new KeyboardEvent("keydown"))
    await vi.advanceTimersByTimeAsync(2 * minute)
    expect(timeout.getSnapshot().status).toBe(IdleStatus.active)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(2 * minute)
    expect(timeout.getSnapshot().status).toBe(IdleStatus.warning)
    expect(timeout.stay()).toEqual(allowed)
    expect(timeout.getSnapshot()).toMatchObject({ status: IdleStatus.active, deadline: undefined })
    detach()
    expect(vi.getTimerCount()).toBe(0)
  })

  test("a named hold keeps the session until it's released", async () => {
    const holds = createSessionHolds()
    const timeout = createIdleTimeout({ after: 5 * minute, warnFor: minute, crossTab: false, holds })
    const detach = timeout.attach()
    const release = timeout.hold("upload")
    const again = holds.hold("upload")
    expect(timeout.getSnapshot().holds).toEqual(["upload"])
    await vi.advanceTimersByTimeAsync(30 * minute)
    expect(timeout.getSnapshot().status).toBe(IdleStatus.active)
    release()
    release()
    expect(timeout.getSnapshot().holds).toEqual(["upload"])
    again()
    expect(timeout.getSnapshot().holds).toEqual([])
    await vi.advanceTimersByTimeAsync(4 * minute)
    expect(timeout.getSnapshot().status).toBe(IdleStatus.warning)
    detach()
  })

  test("activity, staying and the end reach the other tabs", async () => {
    const channel = tabHub()
    const ended = vi.fn()
    const first = createIdleTimeout({
      after: 5 * minute,
      warnFor: minute,
      channel: channel(),
      holds: createSessionHolds(),
    })
    const second = createIdleTimeout({
      after: 5 * minute,
      warnFor: minute,
      channel: channel(),
      onIdle: ended,
      holds: createSessionHolds(),
    })
    const detach = [first.attach(), second.attach()]
    await vi.advanceTimersByTimeAsync(3 * minute)
    first.activity()
    await vi.advanceTimersByTimeAsync(2 * minute)
    expect(second.getSnapshot().status).toBe(IdleStatus.active)
    await vi.advanceTimersByTimeAsync(2 * minute)
    expect(second.getSnapshot().status).toBe(IdleStatus.warning)
    first.stay()
    expect(second.getSnapshot().status).toBe(IdleStatus.active)
    await first.end()
    expect(second.getSnapshot().status).toBe(IdleStatus.idle)
    await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(1))
    for (const off of detach) off()
  })

  test("a hold in one tab keeps the other tabs signed in", async () => {
    const channel = tabHub()
    const holds = createSessionHolds()
    const busy = createIdleTimeout({ after: 5 * minute, warnFor: minute, channel: channel(), holds })
    const other = createIdleTimeout({
      after: 5 * minute,
      warnFor: minute,
      channel: channel(),
      holds: createSessionHolds(),
    })
    const detach = [busy.attach(), other.attach()]
    holds.hold("export")
    await vi.advanceTimersByTimeAsync(20 * minute)
    expect(other.getSnapshot().status).toBe(IdleStatus.active)
    for (const off of detach) off()
  })

  test("endSession waits for slow listeners and survives a failing one", async () => {
    const done = vi.fn()
    const offs = [
      onSessionEnd(() => {
        throw new Error("broken")
      }),
      onSessionEnd((ending) => ending.waitUntil(new Promise((resolve) => setTimeout(resolve, 500)).then(done))),
    ]
    const ending = endSession()
    await vi.advanceTimersByTimeAsync(500)
    await ending
    expect(done).toHaveBeenCalledTimes(1)
    for (const off of offs) off()
  })
})

describe("tabChannel", () => {
  test("falls back to storage events without BroadcastChannel", () => {
    vi.stubGlobal("BroadcastChannel", undefined)
    const channel = tabChannel("fallback")
    const heard = vi.fn()
    channel.onMessage(heard)
    channel.post({ kind: "mine" })
    expect(heard).not.toHaveBeenCalled()
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "app-sdk-channel:fallback",
        newValue: JSON.stringify({ message: { kind: "theirs" }, at: 1, sent: 1 }),
      }),
    )
    expect(heard).toHaveBeenCalledWith({ kind: "theirs" })
    channel.close()
    vi.unstubAllGlobals()
  })
})

test("attach takes the target activity is read from", async () => {
  const target = new EventTarget()
  const timeout = createIdleTimeout({
    after: 5 * minute,
    warnFor: minute,
    crossTab: false,
    holds: createSessionHolds(),
  })
  const detach = timeout.attach({ target })
  await vi.advanceTimersByTimeAsync(3 * minute)
  target.dispatchEvent(new Event("pointerdown"))
  await vi.advanceTimersByTimeAsync(2 * minute)
  expect(timeout.getSnapshot()).toMatchObject({ status: IdleStatus.active })
  await vi.advanceTimersByTimeAsync(2 * minute)
  expect(timeout.getSnapshot()).toMatchObject({ status: IdleStatus.warning })
  detach()

  const own = createIdleTimeout({ after: 5 * minute, warnFor: minute, crossTab: false, holds: createSessionHolds() })
  const stop = own.attach({ target })
  await vi.advanceTimersByTimeAsync(3 * minute)
  target.dispatchEvent(new Event("keydown"))
  await vi.advanceTimersByTimeAsync(2 * minute)
  expect(own.getSnapshot().status).toBe(IdleStatus.active)
  stop()
})

test("session holds answer through getSnapshot", () => {
  const holds = createSessionHolds()
  const release = holds.hold("upload")
  expect(holds.getSnapshot()).toEqual(["upload"])
  release()
  expect(holds.getSnapshot()).toEqual([])
})
