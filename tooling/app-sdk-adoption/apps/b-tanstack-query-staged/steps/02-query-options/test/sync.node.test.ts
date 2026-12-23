import { environmentManager, QueryClient, QueryObserver } from "@tanstack/react-query"
import { queryOptionsOf } from "@eskais/app-sdk/query"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBackend, type Backend } from "../server/backend"
import { me } from "../src/actions"
import { sync, syncInterval } from "../src/sync-status"

let backend: Backend

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal("fetch", backend.fetch)
})

afterEach(() => {
  vi.useRealTimers()
  environmentManager.setIsServer(() => true)
  vi.unstubAllGlobals()
})

test("polls the sync status", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  // Workaround: TanStack Query takes Node, with no `window`, for a server and schedules no refetch interval there.
  environmentManager.setIsServer(() => false)
  const observer = new QueryObserver(new QueryClient(), queryOptionsOf(sync, { me }))
  const stop = observer.subscribe(() => undefined)
  await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual({ pending: 2 }))
  backend.setPending(0)
  await vi.advanceTimersByTimeAsync(syncInterval)
  await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual({ pending: 0 }))
  stop()
})
