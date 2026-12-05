import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createDataClient, DataProvider } from "@/components/ui/server-data"
import { rateLimitedUntil } from "@/components/ui/server-data-poll"
import { useServerQuery } from "@/components/ui/use-server-query"

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly headers: Headers,
  ) {
    super(`HTTP ${String(status)}`)
  }
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-03-15T09:00:00Z") })
})

afterEach(() => {
  vi.useRealTimers()
})

test("rateLimitedUntil reads Retry-After from headers, retryAt and retryAfter, only on a 429", () => {
  const now = Date.now()
  expect(rateLimitedUntil(new HttpError(429, new Headers({ "Retry-After": "3" })))).toBe(now + 3000)
  expect(rateLimitedUntil({ status: 429, retryAfter: 2 })).toBe(now + 2000)
  expect(rateLimitedUntil({ error: { status: 429, retryAt: now + 9000 } })).toBe(now + 9000)
  expect(rateLimitedUntil({ status: 429 })).toBe(now)
  expect(rateLimitedUntil(new HttpError(503, new Headers({ "Retry-After": "3" })))).toBeUndefined()
})

test("a poll answered 429 keeps its data as a success and waits for Retry-After before the next", async () => {
  const client = createDataClient({ staleTime: Infinity, retry: false })
  const wrapper = ({ children }: { children: ReactNode }) => <DataProvider client={client}>{children}</DataProvider>
  const answers: (number | HttpError)[] = [3]
  let calls = 0
  const read = () => {
    calls += 1
    const next = answers.shift() ?? 4
    return next instanceof HttpError ? Promise.reject(next) : Promise.resolve(next)
  }
  const { result } = renderHook(() => useServerQuery(["new-count"], read, { refetchInterval: 5000 }), { wrapper })
  await advance(0)
  expect(result.current.data).toBe(3)
  answers.push(new HttpError(429, new Headers({ "Retry-After": "12" })))
  await advance(5000)
  expect(calls).toBe(2)
  expect(result.current).toMatchObject({ status: "success", data: 3, error: null })
  await advance(11_000)
  expect(calls).toBe(2)
  await advance(1001)
  expect(calls).toBe(3)
  expect(result.current.data).toBe(4)
  await advance(5000)
  expect(calls).toBe(4)
})
