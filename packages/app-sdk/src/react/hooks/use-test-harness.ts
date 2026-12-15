"use client"

import { QueryClientContext, type QueryClient } from "@tanstack/react-query"
import { use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import {
  TEST_HARNESS_KEY,
  TEST_HARNESS_READY_EVENT,
  type TestResetOptions,
  type TestSettledOptions,
} from "../../controller/harness-types.ts"
import { ValueType } from "../../core/constants.ts"
import { isFunction, isNumber } from "../../core/guards.ts"
import { splitPath, type RouterAdapter } from "../../navigation/router.ts"
import { useOptionalDataLayer } from "../data-layer.tsx"

export { TEST_HARNESS_KEY, type TestResetOptions, type TestSettledOptions }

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
  router?: RouterAdapter | undefined
  onReset: (() => void | Promise<void>) | undefined
  onSettled?: (() => void | Promise<void>) | undefined
  onHandle: ((handle: AppTestHarnessHandle | undefined) => void) | undefined
}

const defaultTimeoutMs = 10_000
const maxTransitionMs = 1_000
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
    return Number.isFinite(iterations) && Number.isFinite(duration) && duration > 0 && duration <= maxTransitionMs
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

    const watched = new WeakSet<Animation>()
    const watchRunning = (animations: Animation[]) => {
      const fresh = animations.filter((animation) => !watched.has(animation))
      if (fresh.length === 0) return
      for (const animation of fresh) watched.add(animation)
      void Promise.allSettled(fresh.map((animation) => animation.finished)).then(check)
    }

    const check = () => {
      if (done) return
      const stillRunning = finiteRunningAnimations()
      if (document.querySelector(transitionSelector) === null && stillRunning.length === 0) {
        finish()
        return
      }
      watchRunning(stillRunning)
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

    watchRunning(running)
    if (running.length === 0) check()
  })
}

function waitRouterLocation(router: RouterAdapter, target: string, deadline: number): Promise<void> {
  const wanted = splitPath(target)
  const matches = () => {
    const current = router.location()
    return current.pathname === wanted.pathname && current.search === wanted.search
  }
  if (matches()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let done = false
    const remaining = Math.max(0, deadline - Date.now())
    const finish = (error?: DOMException) => {
      if (done) return
      done = true
      clearTimeout(timer)
      stop()
      if (error !== undefined) reject(error)
      else resolve()
    }
    const timer = setTimeout(() => {
      const current = router.location()
      finish(
        new DOMException(
          `AppTestHarness.reset() timed out waiting for route "${target}" (still at "${current.pathname}${current.search}").`,
          "TimeoutError",
        ),
      )
    }, remaining)
    let retries = 3
    const stop = router.subscribe(() => {
      if (matches()) {
        finish()
      } else if (retries > 0) {
        retries -= 1
        router.navigate(target, { replace: true })
      }
    })
    if (matches()) finish()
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

export function useTestHarness({
  enabled,
  expose,
  router: routerProp,
  onReset,
  onSettled,
  onHandle,
}: UseTestHarnessOptions): number {
  const layer = useOptionalDataLayer()
  const client = use(QueryClientContext) ?? undefined
  const router = routerProp ?? layer?.router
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
        if (layer !== undefined) {
          await withDeadline(layer.scope.settled(), deadline, "controllers")
        }
        if (client !== undefined) {
          await waitQueryClientIdle(client, deadline)
        }
        if (onSettled !== undefined) {
          await withDeadline(Promise.resolve(onSettled()), deadline, "onSettled")
        }
        await waitUiTransitionsIdle(deadline)
        const busyAgain =
          (client !== undefined && (client.isFetching() > 0 || client.isMutating() > 0)) ||
          (typeof document !== ValueType.undefined && document.querySelector(transitionSelector) !== null)
        if (busyAgain && passesLeft > 0) {
          await waitCycle(passesLeft - 1)
        }
      }
      await waitCycle(3)
    }

    async function reset(options: TestResetOptions = {}): Promise<void> {
      const deadline = Date.now() + (options.timeoutMs ?? defaultTimeoutMs)
      if (client !== undefined && options.cache !== false) {
        await client.cancelQueries()
      }
      layer?.dialogs.clear()
      if (onReset !== undefined) {
        await onReset()
      }
      if (options.storage !== false) {
        clearStorageSafe()
      }
      layer?.scope.reset()
      if (options.remount !== false) {
        if (client !== undefined && options.cache !== false) {
          client.clear()
        }
        await new Promise<void>((resolve) => {
          commitWaitersRef.current.add(resolve)
          setEpoch((value) => value + 1)
        })
        if (options.route !== undefined && router !== undefined) {
          router.navigate(options.route, { replace: true })
          await waitRouterLocation(router, options.route, deadline)
        }
      } else {
        if (options.route !== undefined && router !== undefined) {
          router.navigate(options.route, { replace: true })
          await waitRouterLocation(router, options.route, deadline)
        }
        if (client !== undefined && options.cache !== false) {
          client.getMutationCache().clear()
          client.removeQueries({ type: "inactive" })
          await client.invalidateQueries({ refetchType: "active" })
        }
      }
      if (options.settle !== false) {
        await settled({ timeoutMs: Math.max(0, deadline - Date.now()) })
      }
    }

    return {
      reset,
      settled,
      epoch: () => epochRef.current,
      activeControllers: () => layer?.scope.size() ?? 0,
    }
  }, [layer, client, router, onReset, onSettled])

  const reportHandle = useEffectEvent((next: AppTestHarnessHandle | undefined) => {
    onHandle?.(next)
  })

  useEffect(() => {
    if (!enabled) return undefined
    reportHandle(handle)
    if (expose) {
      Reflect.set(globalThis, TEST_HARNESS_KEY, handle)
      if (isFunction(globalThis.dispatchEvent) && typeof Event !== ValueType.undefined) {
        globalThis.dispatchEvent(new Event(TEST_HARNESS_READY_EVENT))
      }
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
