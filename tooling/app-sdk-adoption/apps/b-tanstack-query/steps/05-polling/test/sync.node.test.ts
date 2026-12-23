import { environmentManager } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { invoices } from "../src/resources"
import { pendingSync, syncInterval } from "../src/sync-status"
import { defineApp } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"

let app: ReturnType<typeof createAppTest>
let backend: Backend

beforeEach(() => {
  app = createAppTest(defineApp())
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.useRealTimers()
  environmentManager.setIsServer(() => true)
  app.dispose()
  vi.unstubAllGlobals()
})

test("polls the sync status", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  // Workaround: TanStack Query takes Node, with no `window`, for a server and schedules no refetch interval there.
  environmentManager.setIsServer(() => false)
  const sync = app.count(invoices, {}, { read: pendingSync, refresh: { interval: syncInterval } })
  await app.settled()
  expect(sync.getState().count).toBe(2)
  backend.setPending(0)
  await vi.advanceTimersByTimeAsync(syncInterval)
  await app.settled()
  expect(sync.getState().count).toBe(0)
})
