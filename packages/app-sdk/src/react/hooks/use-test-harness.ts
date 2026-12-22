"use client"

import { QueryClientContext } from "@tanstack/react-query"
import { type QueryClient } from "@tanstack/query-core"
import { use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import { pendingIn, settleScope, SettledTimeoutError, type PendingWork } from "../../controller/settle.ts"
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
import { mountedLayers, type HarnessLayer } from "../harness-layers.ts"

export { TEST_HARNESS_KEY, type TestResetOptions, type TestSettledOptions }

export type AppTestHarnessHandle = {
  /** Atomically resets cache, dialogs, live controllers, storage, optional route and React state. */
  reset: (options?: TestResetOptions) => Promise<void>
  /**
   * Resolves once controllers, TanStack queries and mutations, `onSettled` and finite UI SDK transitions have settled,
   * and a whole pass saw no new activity: work one controller or query starts in another is waited for too. Rejects
   * with a `SettledTimeoutError` naming what is still pending after `timeoutMs`.
   */
  settled: (options?: TestSettledOptions) => Promise<void>
  /** Current remount epoch (`0` initially, increments on every remounting `reset()`). */
  epoch: () => number
  /** Number of live controllers in the `DataLayer`s it observes. */
  activeControllers: () => number
  /** What the observed controllers, queries, mutations and transitions still wait for. */
  pending: () => readonly PendingWork[]
  /** How many `DataLayer`s it observes: every one mounted in the page. */
  layers: () => number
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
const changes: ReadonlySet<string> = new Set(["added", "removed", "updated"])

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

const owed = (controller: string, work = "its promise"): PendingWork => ({ controller, resource: undefined, work })

const isIdle = (client: QueryClient) => client.isFetching() === 0 && client.isMutating() === 0

function queriesPending(clients: readonly QueryClient[]): PendingWork[] {
  return clients.flatMap((client) => [
    ...client
      .getQueryCache()
      .findAll({ fetchStatus: "fetching" })
      .map((query) => ({ controller: "query", resource: undefined, work: query.queryHash })),
    ...client
      .getMutationCache()
      .findAll({ status: "pending" })
      .map((mutation) => ({
        controller: "mutation",
        resource: undefined,
        work: mutation.options.mutationKey === undefined ? "mutation" : JSON.stringify(mutation.options.mutationKey),
      })),
  ])
}

function transitionsPending(): PendingWork[] {
  if (typeof document === ValueType.undefined) return []
  const marked = document.querySelectorAll(transitionSelector).length
  const running = finiteRunningAnimations().length
  return marked + running === 0
    ? []
    : [{ controller: "ui", resource: undefined, work: `${String(marked + running)} transition(s) running` }]
}

function waitQueryClientIdle(client: QueryClient, deadline: number, timeout: () => Error): Promise<void> {
  if (isIdle(client)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const remaining = Math.max(0, deadline - Date.now())
    const stopAll = () => {
      clearTimeout(timer)
      stopQueries()
      stopMutations()
    }
    const check = () => {
      if (isIdle(client)) {
        stopAll()
        resolve()
      }
    }
    const timer = setTimeout(() => {
      stopAll()
      reject(timeout())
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

function waitUiTransitionsIdle(deadline: number, timeout: () => Error): Promise<void> {
  if (typeof document === ValueType.undefined) return Promise.resolve()
  const running = finiteRunningAnimations()
  const hasTransitionAttr = document.querySelector(transitionSelector) !== null
  if (running.length === 0 && !hasTransitionAttr) return Promise.resolve()

  return new Promise((resolve, reject) => {
    let done = false
    const remaining = Math.max(0, deadline - Date.now())
    let observer: MutationObserver | undefined

    const finish = (error?: Error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      observer?.disconnect()
      if (error !== undefined) reject(error)
      else resolve()
    }

    const timer = setTimeout(() => {
      finish(timeout())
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

function withDeadline<R>(work: Promise<R>, deadline: number, timeout: () => Error): Promise<R> {
  const remaining = Math.max(0, deadline - Date.now())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(timeout())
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
    const observed = (): HarnessLayer[] => Array.from(mountedLayers)
    const clients = () => {
      const all = new Set<QueryClient>(client === undefined ? [] : [client])
      for (const each of observed()) all.add(each.client)
      return Array.from(all)
    }
    const pending = (): PendingWork[] => [
      ...observed().flatMap((each) => pendingIn(each.scope)),
      ...queriesPending(clients()),
      ...transitionsPending(),
    ]

    function settled(options: TestSettledOptions = {}): Promise<void> {
      const timeoutMs = options.timeoutMs ?? defaultTimeoutMs
      const deadline = Date.now() + timeoutMs
      const timeout = (otherwise: readonly PendingWork[] = []) => {
        const work = pending()
        return new SettledTimeoutError(timeoutMs, work.length === 0 ? otherwise : work)
      }
      // Spec: one pass waits for everything once; a pass that saw a query or mutation change or left work pending
      // runs again, so work started while another part was waited for is waited for too.
      const pass = async (): Promise<void> => {
        const watched = clients()
        const changed = new Set<string>()
        const stops = watched.flatMap((each) => [
          each.getQueryCache().subscribe(({ type, query }) => {
            if (changes.has(type)) changed.add(query.queryHash)
          }),
          each.getMutationCache().subscribe(({ type }) => {
            if (changes.has(type)) changed.add("a mutation")
          }),
        ])
        try {
          await Promise.all(
            observed().map((each) =>
              settleScope(each.scope, { timeoutMs: Math.max(0, deadline - Date.now()) }).catch((error: unknown) => {
                throw error instanceof SettledTimeoutError ? timeout() : error
              }),
            ),
          )
          await Promise.all(watched.map((each) => waitQueryClientIdle(each, deadline, timeout)))
          if (onSettled !== undefined)
            await withDeadline(Promise.resolve(onSettled()), deadline, () => timeout([owed("onSettled")]))
          await waitUiTransitionsIdle(deadline, timeout)
        } finally {
          for (const stop of stops) stop()
        }
        if (changed.size === 0 && pending().length === 0) return
        if (Date.now() >= deadline) throw timeout(Array.from(changed, (key) => owed("cache", `${key} keeps changing`)))
        await pass()
      }
      return pass()
    }

    async function reset(options: TestResetOptions = {}): Promise<void> {
      const deadline = Date.now() + (options.timeoutMs ?? defaultTimeoutMs)
      const layersNow = observed()
      const clientsNow = clients()
      if (options.cache !== false) {
        await Promise.all(clientsNow.map((each) => each.cancelQueries()))
      }
      for (const each of layersNow) each.dialogs.clear()
      if (onReset !== undefined) {
        await onReset()
      }
      if (options.storage !== false) {
        clearStorageSafe()
      }
      for (const each of layersNow) each.scope.reset()
      if (options.remount !== false) {
        if (options.cache !== false) {
          for (const each of clientsNow) each.clear()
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
        if (options.cache !== false) {
          for (const each of clientsNow) {
            each.getMutationCache().clear()
            each.removeQueries({ type: "inactive" })
          }
          await Promise.all(clientsNow.map((each) => each.invalidateQueries({ refetchType: "active" })))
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
      activeControllers: () => observed().reduce((sum, each) => sum + each.scope.size(), 0),
      pending,
      layers: () => observed().length,
    }
  }, [client, router, onReset, onSettled])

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
