import { act, render, renderHook, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { httpServiceError, problemDetailError, responseErrors } from "../../src/index.ts"
import { firebaseErrors } from "../../src/entry/auth.ts"
import { Granularity } from "../../src/entry/live.ts"
import { retryAtOf } from "../../src/async/retry-after.ts"
import { runningTickers } from "../../src/async/clock.ts"
import { useCooldown, useNow } from "../../src/react/entry/live.ts"

const start = new Date("2026-12-04T10:00:00.250Z").getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
})

afterEach(() => {
  vi.useRealTimers()
})

function Countdown({ at }: { at: number }) {
  const { ready, remainingMs } = useCooldown(at)
  return <li>{ready ? "ready" : String(Math.ceil((remainingMs ?? 0) / 1000))}</li>
}

function Clock() {
  const now = useNow()
  const cooldown = useCooldown(start + 5000)
  return <p>{`${String(now)} ${String(cooldown.ready)} ${String(cooldown.remainingMs)}`}</p>
}

describe("useNow", () => {
  test("is floored to its granularity and changes on the boundary", async () => {
    const { result } = renderHook(() => useNow(Granularity.minute))
    expect(result.current).toBe(new Date("2026-12-04T10:00:00Z").getTime())
    await act(() => vi.advanceTimersByTimeAsync(59_000))
    expect(result.current).toBe(new Date("2026-12-04T10:00:00Z").getTime())
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(result.current).toBe(new Date("2026-12-04T10:01:00Z").getTime())
  })

  test("200 countdowns share one timer, which stops with the last", async () => {
    const rows = Array.from({ length: 200 }, (_, index) => start + (index + 1) * 1000)
    const { unmount } = render(
      <ul>
        {rows.map((at) => (
          <Countdown key={at} at={at} />
        ))}
      </ul>,
    )
    expect(runningTickers()).toBe(1)
    expect(screen.getAllByRole("listitem")[2]?.textContent).toBe("4")
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(screen.getAllByRole("listitem")[2]?.textContent).toBe("2")
    expect(screen.getAllByRole("listitem")[0]?.textContent).toBe("ready")
    unmount()
    expect(runningTickers()).toBe(0)
  })

  test("is unknown in a server render, so hydration agrees", () => {
    expect(renderToString(<Clock />)).toBe("<p>undefined false undefined</p>")
  })
})

describe("useCooldown", () => {
  test("counts whole seconds down to ready, never early, and stops ticking", async () => {
    const { result } = renderHook(() => useCooldown(new Date(start + 2500)))
    expect(result.current).toEqual({ ready: false, remainingMs: 3000 })
    await act(() => vi.advanceTimersByTimeAsync(2700))
    expect(result.current).toEqual({ ready: false, remainingMs: 1000 })
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(result.current).toEqual({ ready: true, remainingMs: 0 })
    expect(runningTickers()).toBe(0)
  })

  test("nothing to wait for is ready", () => {
    const { result } = renderHook(() => useCooldown(undefined))
    expect(result.current).toEqual({ ready: true, remainingMs: 0 })
  })
})

describe("Retry-After", () => {
  test("reads seconds and HTTP dates", () => {
    expect(retryAtOf("120", start)).toBe(start + 120_000)
    expect(retryAtOf(30, start)).toBe(start + 30_000)
    expect(retryAtOf("Fri, 04 Dec 2026 10:05:00 GMT", start)).toBe(Date.parse("2026-12-04T10:05:00Z"))
    expect(retryAtOf("soon", start)).toBeUndefined()
  })

  test("a response's header, a body's retryAfter and Firebase details feed retryAt", async () => {
    const headers = new Headers({ "retry-after": "60" })
    expect(httpServiceError(429, undefined, "Too Many Requests", headers).retryAt).toBe(start + 60_000)
    expect(httpServiceError(429, { retryAfter: 45 }).retryAt).toBe(start + 45_000)
    const response = new Response(JSON.stringify({ title: "Slow down" }), { status: 429, headers })
    expect((await problemDetailError(response)).error.retryAt).toBe(start + 60_000)
    expect(responseErrors(new Response(null, { status: 429, headers }))?.retryAt).toBe(start + 60_000)
    const callable = { code: "functions/resource-exhausted", message: "Wait", details: { retryAfter: 30 } }
    expect(firebaseErrors(callable)?.retryAt).toBe(start + 30_000)
  })
})
