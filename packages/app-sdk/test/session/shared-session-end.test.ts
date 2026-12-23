import { runGoverned } from "../../src/action/governed.ts"
import { afterEach, expect, test, vi } from "vitest"

import { announceSessionEnd, shareSessionEnd } from "../../src/session/session-end.ts"
import { backendSession, createBackendClient } from "../../src/entry/auth.ts"
import { expireSession, onSessionEnd, SessionEndReason, TargetKind } from "../../src/index.ts"
import { benchBackend } from "../backend/session-backend.ts"
import { tabHub } from "./tab-hub.ts"

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

test("another tab's sign-out runs this tab's session-end work, then signs this tab out", async () => {
  const tab = tabHub()
  const order: string[] = []
  stops.push(
    onSessionEnd((ending) => ending.waitUntil(Promise.resolve().then(() => order.push(`flush:${ending.reason}`)))),
  )
  const onOtherTab = vi.fn((reason: SessionEndReason) => order.push(`signed out:${reason}`))
  stops.push(shareSessionEnd({ channel: tab(), onOtherTab }))

  tab().post({ kind: "session-ended", reason: SessionEndReason.logout })
  await vi.waitFor(() => expect(onOtherTab).toHaveBeenCalled())
  expect(order).toEqual([`flush:${SessionEndReason.logout}`, `signed out:${SessionEndReason.logout}`])
})

test("a message that isn't a session end changes nothing, and detaching stops listening", async () => {
  const tab = tabHub()
  const sender = tab()
  const onOtherTab = vi.fn()
  const stop = shareSessionEnd({ channel: tab(), onOtherTab })
  sender.post({ kind: "session-ended", reason: "stolen" })
  sender.post("logout")
  stop()
  sender.post({ kind: "session-ended", reason: SessionEndReason.expired })
  await Promise.resolve()
  expect(onOtherTab).not.toHaveBeenCalled()
})

test("announcing reaches the other tabs only once this tab shares its session end", () => {
  const tab = tabHub()
  const other = vi.fn()
  tab().onMessage(other)
  announceSessionEnd(SessionEndReason.logout)
  expect(other).not.toHaveBeenCalled()
  stops.push(shareSessionEnd({ channel: tab(), onOtherTab: () => {} }))
  announceSessionEnd(SessionEndReason.logout)
  expect(other).toHaveBeenCalledWith({ kind: "session-ended", reason: SessionEndReason.logout })
})

test("expireSession runs this tab's work, then tells the other tabs", async () => {
  const tab = tabHub()
  const reasons: string[] = []
  stops.push(onSessionEnd((ending) => void reasons.push(ending.reason)))
  stops.push(shareSessionEnd({ channel: tab(), onOtherTab: () => {} }))
  const other = vi.fn()
  tab().onMessage(other)
  await expireSession()
  expect(reasons).toEqual([SessionEndReason.expired])
  expect(other).toHaveBeenCalledWith({ kind: "session-ended", reason: SessionEndReason.expired })
})

test("a backend session tells the other tabs after the sign-out, and follows theirs to the sign-in page", async () => {
  const tab = tabHub()
  const server = benchBackend({})
  server.signInAs("s1")
  const backend = createBackendClient({ fetch: server.handle, headers: () => ({ cookie: "sid=s1" }) })
  const here = backendSession({ backend, onExpired: () => {}, crossTab: { channel: tab() } })
  const onExpired = vi.fn()
  const there = backendSession({ backend, onExpired, crossTab: { channel: tab() } })
  stops.push(here.attach(), there.attach())

  window.history.replaceState(null, "", "/projects/1")
  await runGoverned(here.signOut, { kind: TargetKind.none })
  expect(server.sessions.size).toBe(0)
  await vi.waitFor(() => expect(onExpired).toHaveBeenCalledWith("/sign-in"))

  onExpired.mockClear()
  await here.expire()
  await vi.waitFor(() => expect(onExpired).toHaveBeenCalledWith("/sign-in?next=%2Fprojects%2F1"))
  window.history.replaceState(null, "", "/")
})
