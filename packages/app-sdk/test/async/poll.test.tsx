import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { StrictMode, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import { defineLocale, ErrorReason, ServiceErrorKind } from "../../src/index.ts"
import { PollStatus } from "../../src/entry/live.ts"
import { pollUntil } from "../../src/async/poll.ts"
import { toServiceError } from "../../src/entry/blocks.ts"
import { WorkErrorCode } from "../../src/async/constants.ts"
import { DataLayer } from "../../src/react/index.ts"
import { usePollUntil } from "../../src/react/entry/live.ts"

const Visibility = { hidden: "hidden", visible: "visible" } as const
type Visibility = (typeof Visibility)[keyof typeof Visibility]

function setVisibility(state: Visibility) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
  document.dispatchEvent(new Event("visibilitychange"))
}

const Payment = { pending: "pending", paid: "paid" } as const
type Payment = (typeof Payment)[keyof typeof Payment]

function payment(answers: Payment[]) {
  let index = 0
  return vi.fn(() => Promise.resolve(answers[Math.min(index++, answers.length - 1)]!))
}

const isPaid = (state: Payment) => state === Payment.paid

beforeEach(() => {
  vi.useFakeTimers()
  setVisibility(Visibility.visible)
})

afterEach(() => {
  vi.useRealTimers()
  setVisibility(Visibility.visible)
})

describe("pollUntil", () => {
  test("reads until done, waiting longer each time", async () => {
    const read = payment([Payment.pending, Payment.pending, Payment.paid])
    const reads: number[] = []
    const done = pollUntil(
      read,
      isPaid,
      { interval: 100, backoff: 2 },
      { read: (_data, attempts) => reads.push(attempts) },
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(99)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(199)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toBe(Payment.paid)
    expect(reads).toEqual([1, 2, 3])
  })

  test("pauses while the tab is hidden and reads again when it shows", async () => {
    const read = payment([Payment.pending, Payment.paid])
    const pauses: boolean[] = []
    const done = pollUntil(read, isPaid, { interval: 100 }, { pause: (paused) => pauses.push(paused) })
    await vi.advanceTimersByTimeAsync(0)
    setVisibility(Visibility.hidden)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(read).toHaveBeenCalledTimes(1)
    setVisibility(Visibility.visible)
    await expect(done).resolves.toBe(Payment.paid)
    expect(pauses).toEqual([true, false])
  })

  test("gives up after its timeout with one last read, as a timeout with its own code", async () => {
    const read = payment([Payment.pending])
    const done = pollUntil(read, isPaid, { interval: 400, backoff: 1, timeout: 1000 })
    const failed = done.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await failed).toMatchObject({ error: { reason: ErrorReason.timeout, code: WorkErrorCode.pollTimedOut } })
    expect(read).toHaveBeenCalledTimes(4)
  })

  test("stops when its signal aborts", async () => {
    const controller = new AbortController()
    const read = payment([Payment.pending])
    const done = pollUntil(read, isPaid, { interval: 100, signal: controller.signal })
    const stopped = done.catch((error: unknown) => toServiceError(error).kind)
    await vi.advanceTimersByTimeAsync(50)
    controller.abort()
    expect(await stopped).toBe(ServiceErrorKind.aborted)
    expect(read).toHaveBeenCalledTimes(1)
  })
})

describe("usePollUntil", () => {
  const locale = defineLocale("es", { base: es })

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <StrictMode>
        <DataLayer client={new QueryClient()} locale={locale}>
          {children}
        </DataLayer>
      </StrictMode>
    )
  }

  test("reads once under StrictMode's double mount and reports each attempt", async () => {
    const read = payment([Payment.pending, Payment.paid])
    const { result } = renderHook(() => usePollUntil(read, isPaid, { interval: 100 }), { wrapper })
    expect(result.current.status).toBe(PollStatus.idle)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(read).toHaveBeenCalledTimes(1)
    expect(result.current).toMatchObject({ status: PollStatus.polling, data: Payment.pending, attempts: 1 })
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(result.current).toMatchObject({ status: PollStatus.done, data: Payment.paid, attempts: 2 })
    expect(read).toHaveBeenCalledTimes(2)
  })

  test("is paused while hidden, and words a timeout in the DataLayer's language", async () => {
    const read = payment([Payment.pending])
    const { result } = renderHook(() => usePollUntil(read, isPaid, { interval: 100, backoff: 1, timeout: 300 }), {
      wrapper,
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => setVisibility(Visibility.hidden))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(result.current.status).toBe(PollStatus.paused)
    act(() => setVisibility(Visibility.visible))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(result.current.status).toBe(PollStatus.error)
    expect(result.current.errorText).toBe("Está tardando más de lo previsto. Vuelve a comprobarlo en un momento.")
  })

  test("cancels, and starts again with restart", async () => {
    const read = payment([Payment.pending, Payment.pending, Payment.paid])
    const { result } = renderHook(() => usePollUntil(read, isPaid, { interval: 100 }), { wrapper })
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => result.current.cancel())
    expect(result.current.status).toBe(PollStatus.cancelled)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(read).toHaveBeenCalledTimes(1)
    act(() => result.current.restart())
    await act(() => vi.advanceTimersByTimeAsync(0))
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(result.current.status).toBe(PollStatus.done)
  })

  test("waits while disabled", async () => {
    const read = payment([Payment.paid])
    const { result, rerender } = renderHook(({ enabled }) => usePollUntil(read, isPaid, { enabled }), {
      wrapper,
      initialProps: { enabled: false },
    })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(read).not.toHaveBeenCalled()
    rerender({ enabled: true })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.status).toBe(PollStatus.done)
  })
})
