import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { StrictMode, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import { appError, defineApp, defineLocale, ErrorReason, ServiceFailure } from "../../src/index.ts"
import { createLease } from "../../src/async/lease.ts"
import { LeaseStatus, type LeaseOptions } from "../../src/entry/live.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useLease } from "../../src/react/entry/live.ts"

const failure = (reason: ErrorReason) => new ServiceFailure(appError(reason))

function server(options: { expiresIn?: number } = {}) {
  const grant = () => ({ expiresAt: Date.now() + (options.expiresIn ?? 60_000), token: "t-1" })
  const calls = {
    start: vi.fn(() => Promise.resolve(grant())),
    heartbeat: vi.fn(() => Promise.resolve(grant())),
    end: vi.fn((_context: { unloading: boolean; token: string | undefined }) => Promise.resolve()),
  }
  return calls satisfies LeaseOptions
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("createLease", () => {
  test("takes the lock, heartbeats at half its time left and gives it back with its token", async () => {
    const calls = server({ expiresIn: 10_000 })
    const lease = createLease()
    lease.acquire(calls)
    expect(lease.getSnapshot().status).toBe(LeaseStatus.acquiring)
    await vi.advanceTimersByTimeAsync(0)
    expect(lease.getSnapshot().status).toBe(LeaseStatus.held)
    expect(lease.getSnapshot().expiresAt?.getTime()).toBe(Date.now() + 10_000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.heartbeat).toHaveBeenCalledTimes(1)
    lease.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(lease.getSnapshot().status).toBe(LeaseStatus.released)
    expect(calls.end).toHaveBeenCalledWith(expect.objectContaining({ unloading: false, token: "t-1" }))
  })

  test("retries a transient heartbeat failure, and is lost on a permanent one", async () => {
    const calls = server()
    calls.heartbeat
      .mockRejectedValueOnce(failure(ErrorReason.network))
      .mockRejectedValueOnce(failure(ErrorReason.conflict))
    const lease = createLease()
    lease.acquire({ ...calls, every: 1000, retry: { delay: () => 500 } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(lease.getSnapshot()).toMatchObject({ status: LeaseStatus.renewing, error: { reason: ErrorReason.network } })
    await vi.advanceTimersByTimeAsync(500)
    expect(lease.getSnapshot()).toMatchObject({ status: LeaseStatus.lost, error: { reason: ErrorReason.conflict } })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.heartbeat).toHaveBeenCalledTimes(2)
  })

  test("is lost once transient failures outlast the grant", async () => {
    const calls = server({ expiresIn: 2000 })
    calls.heartbeat.mockRejectedValue(failure(ErrorReason.network))
    const lease = createLease()
    lease.acquire({ ...calls, retry: { delay: () => 400 } })
    await vi.advanceTimersByTimeAsync(3000)
    expect(lease.getSnapshot().status).toBe(LeaseStatus.lost)
  })

  test("fails when someone else holds it, and gives it back on pagehide", async () => {
    const taken = server()
    taken.start.mockRejectedValueOnce(failure(ErrorReason.conflict))
    const lease = createLease()
    lease.acquire(taken)
    await vi.advanceTimersByTimeAsync(0)
    expect(lease.getSnapshot()).toMatchObject({ status: LeaseStatus.failed, error: { reason: ErrorReason.conflict } })
    lease.acquire(taken)
    await vi.advanceTimersByTimeAsync(0)
    window.dispatchEvent(new Event("pagehide"))
    await vi.advanceTimersByTimeAsync(0)
    expect(taken.end).toHaveBeenCalledWith(expect.objectContaining({ unloading: true }))
    expect(lease.getSnapshot().status).toBe(LeaseStatus.released)
  })

  test("a release while it's being taken gives back what the server granted late", async () => {
    const calls = server()
    const lease = createLease()
    lease.acquire(calls)
    lease.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.end).toHaveBeenCalledTimes(1)
    expect(lease.getSnapshot().status).toBe(LeaseStatus.released)
  })
})

describe("useLease", () => {
  const locale = defineLocale("es", { base: es })
  const signedIn = { id: 1 }

  function wrapperWith(user: () => unknown) {
    const client = new QueryClient()
    const app = defineApp()
    return function Wrapper({ children }: { children: ReactNode }) {
      return (
        <StrictMode>
          <DataLayer client={client} locale={locale} app={app} user={user()}>
            {children}
          </DataLayer>
        </StrictMode>
      )
    }
  }

  test("starts once under StrictMode, keeps it across re-renders and ends it on unmount", async () => {
    const calls = server()
    const { result, rerender, unmount } = renderHook(() => useLease({ ...calls }), {
      wrapper: wrapperWith(() => signedIn),
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.status).toBe(LeaseStatus.held)
    rerender()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.start).toHaveBeenCalledTimes(1)
    expect(calls.end).not.toHaveBeenCalled()
    unmount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.end).toHaveBeenCalledTimes(1)
  })

  test("a new key swaps the lock, and signing out gives it back", async () => {
    const calls = server()
    let user: unknown = signedIn
    const { result, rerender } = renderHook(({ id }) => useLease({ ...calls, key: id }), {
      wrapper: wrapperWith(() => user),
      initialProps: { id: 1 },
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    rerender({ id: 2 })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.start).toHaveBeenCalledTimes(2)
    expect(calls.end).toHaveBeenCalledTimes(1)
    user = null
    rerender({ id: 2 })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(calls.end).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe(LeaseStatus.released)
  })

  test("a lost lock is a status with its worded error, and acquire takes it again", async () => {
    const calls = server()
    calls.heartbeat.mockRejectedValueOnce(failure(ErrorReason.conflict))
    const { result } = renderHook(() => useLease({ ...calls, every: 1000 }), { wrapper: wrapperWith(() => signedIn) })
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(result.current.status).toBe(LeaseStatus.lost)
    expect(result.current.errorText).toBe("Alguien lo ha cambiado mientras tanto. Revísalo y vuelve a intentarlo.")
    act(() => result.current.acquire())
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.status).toBe(LeaseStatus.held)
    expect(calls.start).toHaveBeenCalledTimes(2)
  })
})
