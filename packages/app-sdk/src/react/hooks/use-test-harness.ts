"use client"

import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import { ValueType } from "../../core/constants.ts"
import { isFunction, isNumber } from "../../core/guards.ts"
import { useDataLayer } from "../data-layer.tsx"

export const TEST_HARNESS_KEY = "__eskaisTestHarness"

export type TestResetOptions = {
  /** Navigate inside the same tab without reloading the document. */
  route?: string | undefined
  /** Clear `localStorage` and `sessionStorage` (default `true`). */
  storage?: boolean | undefined
  /** Cancel in-flight queries and clear `QueryClient` cache (default `true`). */
  cache?: boolean | undefined
  /** Bump the React root `key` to wipe local `useState`, `useRef` and Context across custom components (default `true`). */
  remount?: boolean | undefined
  /** Wait for `settled()` after resetting (default `true`). */
  settle?: boolean | undefined
  /** Maximum milliseconds to wait while settling (default `10_000`). */
  timeoutMs?: number | undefined
}

export type TestSettledOptions = {
  /** Maximum milliseconds to wait before rejecting (default `10_000`). */
  timeoutMs?: number | undefined
}

export type AppTestHarnessHandle = {
  /** Atomically resets cache, dialogs, live controllers, storage, optional route and React state. */
  reset: (options?: TestResetOptions) => Promise<void>
  /** Resolves once controllers, TanStack queries/mutations and finite UI SDK transitions have settled. */
  settled: (options?: TestSettledOptions) => Promise<void>
  /** Current remount epoch (`0` initially, increments on every remounting `reset()`). */
  epoch: () => number
  /** Number of live controllers currently registered in the enclosing `DataLayer`'s scope. */
  activeControllers: () => number
}

export type UseTestHarnessOptions = {
  enabled: boolean
  expose: boolean
  onReset: (() => void | Promise<void>) | undefined
  onHandle: ((handle: AppTestHarnessHandle | undefined) => void) | undefined
}

const defaultTimeoutMs = 10_000
const transitionSelector = "[data-starting-style], [data-ending-style]"

function clearStorageSafe() {
  if (typeof globalThis.localStorage !== ValueType.undefined) {
    try {
      globalThis.localStorage.clear()
    } catch {
      // Workaround: sandboxed iframes or restricted contexts throw SecurityError on storage access.
    }
  }
  if (typeof globalThis.sessionStorage !== ValueType.undefined) {
    try {
      globalThis.sessionStorage.clear()
    } catch {
      // Workaround: sandboxed iframes or restricted contexts throw SecurityError on storage access.
    }
  }
}

function waitQueryClientIdle(client: QueryClient, deadline: number): Promise<void> {
  if (client.isFetching() === 0 && client.isMutating() === 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const remaining = Math.max(0, deadline - Date.now())
    const stopAll = () => {
      clearTimeout(timer)
      stopQueries()
      stopMutations()
    }
    const check = () => {
      if (client.isFetching() === 0 && client.isMutating() === 0) {
        stopAll()
        resolve()
      }
    }
    const timer = setTimeout(() => {
      stopAll()
      reject(
        new DOMException(
          `AppTestHarness.settled() timed out with ${String(client.isFetching())} queries and ${String(client.isMutating())} mutations still active.`,
          "TimeoutError",
        ),
      )
    }, remaining)
    const stopQueries = client.getQueryCache().subscribe(check)
    const stopMutations = client.getMutationCache().subscribe(check)
    check()
  })
}

function finiteRunningAnimations(): Animation[] {
  if (typeof document === ValueType.undefined || !isFunction(document.getAnimations)) return []
  return document.getAnimations().filter((animation) => {
    // oxlint-disable-next-line p-otero/no-loose-semantic-literals -- Web Animations API AnimationPlayState value
    if (animation.playState !== "running") return false
    const timing = animation.effect?.getComputedTiming()
    if (timing === undefined) return false
    const iterations = timing.iterations ?? 1
    const duration = isNumber(timing.duration) ? timing.duration : 0
    return Number.isFinite(iterations) && Number.isFinite(duration) && duration > 0
  })
}

function waitUiTransitionsIdle(deadline: number): Promise<void> {
  if (typeof document === ValueType.undefined) return Promise.resolve()
  const running = finiteRunningAnimations()
  const hasTransitionAttr = document.querySelector(transitionSelector) !== null
  if (running.length === 0 && !hasTransitionAttr) return Promise.resolve()

  return new Promise((resolve, reject) => {
    let done = false
    const remaining = Math.max(0, deadline - Date.now())
    let observer: MutationObserver | undefined

    const finish = (error?: DOMException) => {
      if (done) return
      done = true
      clearTimeout(timer)
      observer?.disconnect()
      if (error !== undefined) reject(error)
      else resolve()
    }

    const timer = setTimeout(() => {
      finish(
        new DOMException("AppTestHarness.settled() timed out waiting for UI transitions to finish.", "TimeoutError"),
      )
    }, remaining)

    const check = () => {
      if (document.querySelector(transitionSelector) === null && finiteRunningAnimations().length === 0) {
        finish()
      }
    }

    if (typeof MutationObserver !== ValueType.undefined && document.documentElement !== null) {
      observer = new MutationObserver(check)
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-starting-style", "data-ending-style"],
      })
    }

    if (running.length > 0) {
      void Promise.allSettled(running.map((animation) => animation.finished)).then(check)
    } else {
      check()
    }
  })
}

function withDeadline<R>(work: Promise<R>, deadline: number, label: string): Promise<R> {
  const remaining = Math.max(0, deadline - Date.now())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new DOMException(`AppTestHarness.settled() timed out waiting for ${label}.`, "TimeoutError"))
    }, remaining)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

export function useTestHarness({ enabled, expose, onReset, onHandle }: UseTestHarnessOptions): number {
  const layer = useDataLayer()
  const client = useQueryClient()
  const [epoch, setEpoch] = useState(0)
  const epochRef = useRef(0)
  const commitWaitersRef = useRef<Set<() => void>>(new Set())

  useEffect(() => {
    epochRef.current = epoch
    if (commitWaitersRef.current.size === 0) return
    const waiters = Array.from(commitWaitersRef.current)
    commitWaitersRef.current.clear()
    for (const resolve of waiters) resolve()
  }, [epoch])

  const handle = useMemo<AppTestHarnessHandle>(() => {
    async function settled(options: TestSettledOptions = {}): Promise<void> {
      const deadline = Date.now() + (options.timeoutMs ?? defaultTimeoutMs)
      const waitCycle = async (passesLeft: number): Promise<void> => {
        await withDeadline(layer.scope.settled(), deadline, "controllers")
        await waitQueryClientIdle(client, deadline)
        await waitUiTransitionsIdle(deadline)
        const busyAgain =
          client.isFetching() > 0 ||
          client.isMutating() > 0 ||
          (typeof document !== ValueType.undefined && document.querySelector(transitionSelector) !== null)
        if (busyAgain && passesLeft > 0) {
          await waitCycle(passesLeft - 1)
        }
      }
      await waitCycle(3)
    }

    async function reset(options: TestResetOptions = {}): Promise<void> {
      if (options.cache !== false) {
        await client.cancelQueries()
      }
      layer.dialogs.clear()
      if (onReset !== undefined) {
        await onReset()
      }
      layer.scope.reset()
      if (options.cache !== false) {
        client.clear()
      }
      if (options.storage !== false) {
        clearStorageSafe()
      }
      if (options.route !== undefined && layer.router !== undefined) {
        layer.router.navigate(options.route, { replace: true })
      }
      if (options.remount !== false) {
        await new Promise<void>((resolve) => {
          commitWaitersRef.current.add(resolve)
          setEpoch((value) => value + 1)
        })
      }
      if (options.settle !== false) {
        await settled({ timeoutMs: options.timeoutMs })
      }
    }

    return {
      reset,
      settled,
      epoch: () => epochRef.current,
      activeControllers: () => layer.scope.size(),
    }
  }, [layer, client, onReset])

  const reportHandle = useEffectEvent((next: AppTestHarnessHandle | undefined) => {
    onHandle?.(next)
  })

  useEffect(() => {
    if (!enabled) return undefined
    reportHandle(handle)
    if (expose) {
      Reflect.set(globalThis, TEST_HARNESS_KEY, handle)
    }
    return () => {
      reportHandle(undefined)
      if (expose && Reflect.get(globalThis, TEST_HARNESS_KEY) === handle) {
        Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
      }
    }
  }, [enabled, expose, handle])

  return epoch
}
