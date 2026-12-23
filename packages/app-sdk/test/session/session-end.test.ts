import { expect, test, vi } from "vitest"

import { createIdleTimeout } from "../../src/session/idle-timeout.ts"
import { createLease } from "../../src/async/lease.ts"
import { createSession, endSession, SessionEndReason } from "../../src/index.ts"
import { defineDraft, FlushOn } from "../../src/entry/features.ts"
import { LeaseStatus } from "../../src/entry/live.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"

function lockServer() {
  const ended = Promise.withResolvers<void>()
  return {
    start: vi.fn(() => Promise.resolve({ expiresAt: Date.now() + 60_000, token: "lock-1" })),
    heartbeat: vi.fn(() => Promise.resolve({ expiresAt: Date.now() + 60_000 })),
    end: vi.fn(() => ended.promise),
    finishEnd: () => ended.resolve(),
  }
}

test("ending the session saves a draft and gives back a lease before the sign-out", async () => {
  const store = memoryPreferences()
  const draft = defineDraft<{ note: string }>({ key: "orders:7", persist: store, flushOn: [FlushOn.sessionEnd] })
  const stopWatching = draft.attach()
  draft.change({ note: "Call the customer" })

  const server = lockServer()
  const lease = createLease()
  const session = createSession({ user: { id: 1 } })
  lease.acquire(server, { session })
  await vi.waitFor(() => expect(lease.getSnapshot().status).toBe(LeaseStatus.held))

  let ended = false
  const ending = endSession(SessionEndReason.logout).then(() => {
    ended = true
  })
  await Promise.resolve()
  expect(lease.getSnapshot().status).toBe(LeaseStatus.released)
  expect(server.end).toHaveBeenCalledWith(expect.objectContaining({ token: "lock-1", session, unloading: false }))
  expect(ended).toBe(false)

  server.finishEnd()
  await ending
  expect(ended).toBe(true)
  expect(store.get("orders:7")).toMatchObject({ values: { note: "Call the customer" } })
  stopWatching()
})

test("the idle timeout ends the session the same way, before its onIdle", async () => {
  const store = memoryPreferences()
  const draft = defineDraft<{ note: string }>({ key: "orders:8", persist: store, flushOn: [FlushOn.sessionEnd] })
  const stopWatching = draft.attach()
  draft.change({ note: "Half typed" })
  const server = lockServer()
  server.finishEnd()
  const lease = createLease()
  lease.acquire(server)
  await vi.waitFor(() => expect(lease.getSnapshot().status).toBe(LeaseStatus.held))

  const seenAtSignOut: unknown[] = []
  const timeout = createIdleTimeout({
    after: 60_000,
    crossTab: false,
    onIdle: async () => {
      seenAtSignOut.push(await store.get("orders:8"), lease.getSnapshot().status, server.end.mock.calls.length)
    },
  })
  await timeout.end(SessionEndReason.idle)

  expect(seenAtSignOut).toEqual([expect.objectContaining({ values: { note: "Half typed" } }), LeaseStatus.released, 1])
  stopWatching()
})

test("a lease given back before the session ends isn't given back again", async () => {
  const server = lockServer()
  server.finishEnd()
  const lease = createLease()
  lease.acquire(server)
  await vi.waitFor(() => expect(lease.getSnapshot().status).toBe(LeaseStatus.held))
  lease.release()
  await endSession()
  expect(server.end).toHaveBeenCalledTimes(1)
})
