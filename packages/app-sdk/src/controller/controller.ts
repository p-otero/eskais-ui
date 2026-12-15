import { isFunction, isRecord } from "../core/guards.ts"

export type Subscribable = {
  subscribe: (listener: () => void) => () => void
}

export type ControllerState<T> = {
  get: () => T
  set: (next: T) => void
  update: (recipe: (previous: T) => T) => void
  reset: () => void
}

export type Controller<State, Actions extends Record<string, unknown> = Record<string, never>> = {
  /** Referentially stable snapshot until an observed field changes (`useSyncExternalStore` / signal ready). */
  getState: () => State
  /** Pure server/SSR snapshot: reads current/hydrated state without activating subscriptions or side effects. */
  getServerState: () => State
  /** Subscribe to state changes. Activates lazy effects while at least one listener is attached. */
  subscribe: (listener: () => void) => () => void
  /** Resolves once every pending read, owned child controller and tracked async work has finished. */
  settled: () => Promise<void>
  /** Restores local state and runs every registered `onReset` handler and owned child's `reset()`. */
  reset: () => void
  /** Tears down every active effect, subscription and owned child controller. */
  dispose: () => void
  readonly actions: Actions
}

export type AnyController = Pick<Controller<unknown>, "reset" | "dispose" | "settled">

export type ControllerScope = {
  /** Registers a controller so `reset()`, `settled()` and `dispose()` reach it. Returns an unregister callback. */
  register: (controller: AnyController) => () => void
  /** Resets every live controller in this scope. */
  reset: () => void
  /** Resolves once every live controller in this scope has settled. */
  settled: () => Promise<void>
  /** Disposes every live controller in this scope. */
  dispose: () => void
  /** Number of currently live controllers registered in this scope. */
  size: () => number
}

export type DefineControllerOptions<State> = {
  /**
   * `true` (default) activates effects immediately, for headless code and Node tests.
   * `false` waits for the first `subscribe()` listener and cleans up when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Snapshot comparator for referential stability; defaults to `shallowEqual`. */
  equal?: ((a: State, b: State) => boolean) | undefined
  /** Optional scope tracking this controller for atomic `reset()` / `settled()` / `dispose()`. */
  scope?: ControllerScope | undefined
}

export type ControllerContext = {
  /** Whether this controller was created with `autoStart` enabled. */
  readonly autoStart: boolean
  /** Local reactive state: changing it recomputes the snapshot and notifies subscribers; `reset()` restores `initial`. */
  state: <T>(initial: T) => ControllerState<T>
  /**
   * Composes a child controller owned by this one: subscribes while active, forwards changes, includes it in
   * `settled()` and `reset()`, and calls `child.dispose()` when this controller disposes.
   */
  own: <Child extends Controller<unknown, Record<string, unknown>>>(child: Child) => Child
  /**
   * Observes an external subscribable (such as a shared `View`, `Session` or `Controller`) without owning its
   * lifecycle: subscribes while active, forwards changes and includes `settled()` if present, without disposing it.
   */
  watch: <Source extends Subscribable & { settled?: () => Promise<void> }>(source: Source) => Source
  /**
   * Registers an effect that runs whenever the controller activates (immediately under `autoStart: true`, or on the
   * first `subscribe()` listener under `autoStart: false`) and runs its cleanup on deactivate or dispose.
   */
  effect: (start: () => (() => void) | void) => void
  /** Tracks an async operation so `settled()` waits until it finishes. */
  track: <R>(work: Promise<R> | (() => Promise<R>)) => Promise<R>
  /** Registers a predicate that tells `settled()` whether the controller still has work in flight. */
  isBusy: (check: () => boolean) => void
  /** Registers a custom handler to run on `reset()`. */
  onReset: (handler: () => void) => void
  /** Re-evaluates the snapshot and notifies subscribers when it changed. */
  notify: () => void
  /** Whether the controller is currently active (auto-started or has at least one subscriber). */
  isActive: () => boolean
  /** Whether `dispose()` has been called on this controller. */
  isDisposed: () => boolean
}

export type ControllerDefinition<State, Actions extends Record<string, unknown> = Record<string, never>> = {
  read: () => State
  /** Pure SSR snapshot reader; falls back to `read` when omitted. */
  readServer?: (() => State) | undefined
  actions?: Actions | undefined
}

/** Shallow equality for snapshots: `Object.is` for primitives, element-wise for arrays, key-wise for plain objects. */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
}

/** Scoped registry of live controllers for atomic resets, settlement checks and leak assertions in tests. */
export function createControllerScope(): ControllerScope {
  const controllers = new Set<AnyController>()
  return {
    register(controller) {
      controllers.add(controller)
      return () => {
        controllers.delete(controller)
      }
    },
    reset() {
      for (const controller of Array.from(controllers)) controller.reset()
    },
    async settled() {
      await Promise.all(Array.from(controllers, (controller) => controller.settled()))
    },
    dispose() {
      for (const controller of Array.from(controllers)) controller.dispose()
      controllers.clear()
    },
    size() {
      return controllers.size
    },
  }
}

const emptyActions: Record<string, never> = {}

/**
 * Defines a headless, framework-agnostic application controller with referentially stable snapshots, lazy activation
 * (SSR and StrictMode safe), child composition, deterministic `settled()` and atomic `reset()`.
 */
export function defineController<State>(
  setup: (context: ControllerContext) => {
    read: () => State
    readServer?: (() => State) | undefined
    actions?: undefined
  },
  options?: DefineControllerOptions<State>,
): Controller<State>
export function defineController<State, Actions extends Record<string, unknown>>(
  setup: (context: ControllerContext) => {
    read: () => State
    readServer?: (() => State) | undefined
    actions: Actions
  },
  options?: DefineControllerOptions<State>,
): Controller<State, Actions>
export function defineController<State>(
  setup: (context: ControllerContext) => ControllerDefinition<State, Record<string, unknown>>,
  options: DefineControllerOptions<State> = {},
): Controller<State, Record<string, unknown>> {
  const autoStart = options.autoStart !== false
  const equal = options.equal ?? shallowEqual

  let active = false
  let autoStarted = false
  let disposed = false

  const listeners = new Set<() => void>()
  const settledWaiters = new Set<() => void>()
  const pendingTracks = new Set<Promise<unknown>>()
  const children: Controller<unknown, Record<string, unknown>>[] = []
  const watched: (Subscribable & { settled?: () => Promise<void> })[] = []
  const effects: (() => (() => void) | void)[] = []
  const busyChecks: (() => boolean)[] = []
  const resetters: (() => void)[] = []
  let cleanups: (() => void)[] = []

  function isAnyBusy(): boolean {
    return busyChecks.some((check) => check())
  }

  function flushSettledIfIdle() {
    if (settledWaiters.size === 0 || isAnyBusy() || pendingTracks.size > 0) return
    for (const resolve of settledWaiters) resolve()
    settledWaiters.clear()
  }

  let cached: { has: false } | { has: true; value: State } = { has: false }

  function readFresh(): State {
    const next = definition.read()
    if (!cached.has || !equal(cached.value, next)) {
      cached = { has: true, value: next }
    }
    return cached.value
  }

  function notify() {
    if (disposed) return
    flushSettledIfIdle()
    const next = definition.read()
    if (cached.has && equal(cached.value, next)) return
    cached = { has: true, value: next }
    for (const listener of listeners) listener()
  }

  const context: ControllerContext = {
    autoStart,
    state<T>(initial: T): ControllerState<T> {
      let current = initial
      const cell: ControllerState<T> = {
        get: () => current,
        set: (next) => {
          if (disposed || Object.is(current, next)) return
          current = next
          notify()
        },
        update: (recipe) => {
          if (disposed) return
          const next = recipe(current)
          if (Object.is(current, next)) return
          current = next
          notify()
        },
        reset: () => {
          if (disposed || Object.is(current, initial)) return
          current = initial
          notify()
        },
      }
      resetters.push(() => {
        current = initial
      })
      return cell
    },
    own(child) {
      children.push(child)
      return child
    },
    watch(source) {
      watched.push(source)
      return source
    },
    effect(start) {
      effects.push(start)
    },
    track(work) {
      const promise = isFunction(work) ? work() : work
      pendingTracks.add(promise)
      void promise
        .then(
          () => undefined,
          () => undefined,
        )
        .finally(() => {
          pendingTracks.delete(promise)
          flushSettledIfIdle()
        })
      return promise
    },
    isBusy(check) {
      busyChecks.push(check)
    },
    onReset(handler) {
      resetters.push(handler)
    },
    notify,
    isActive: () => active,
    isDisposed: () => disposed,
  }

  const definition = setup(context)
  const actions: Record<string, unknown> = definition.actions ?? emptyActions

  function activate() {
    if (active || disposed) return
    active = true
    for (const child of children) cleanups.push(child.subscribe(notify))
    for (const source of watched) cleanups.push(source.subscribe(notify))
    for (const start of effects) {
      const cleanup = start()
      if (isFunction(cleanup)) cleanups.push(cleanup)
    }
    readFresh()
  }

  function deactivate() {
    if (!active) return
    active = false
    const toRun = cleanups
    cleanups = []
    for (const cleanup of toRun) cleanup()
  }

  function subscribe(listener: () => void): () => void {
    if (disposed) return () => {}
    listeners.add(listener)
    activate()
    return () => {
      listeners.delete(listener)
      if (!autoStarted && listeners.size === 0) deactivate()
    }
  }

  function getState(): State {
    return readFresh()
  }

  function getServerState(): State {
    const next = definition.readServer !== undefined ? definition.readServer() : definition.read()
    if (!cached.has || !equal(cached.value, next)) {
      cached = { has: true, value: next }
    }
    return cached.value
  }

  async function waitUntilIdle(): Promise<void> {
    if (disposed) return
    const waits: Promise<unknown>[] = []
    for (const child of children) waits.push(child.settled())
    for (const source of watched) {
      if (source.settled !== undefined) waits.push(source.settled())
    }
    if (pendingTracks.size > 0) waits.push(Promise.allSettled(pendingTracks))
    if (isAnyBusy()) {
      waits.push(
        new Promise<void>((resolve) => {
          settledWaiters.add(resolve)
        }),
      )
    }
    if (waits.length === 0) return
    await Promise.all(waits)
    if (!disposed && (pendingTracks.size > 0 || isAnyBusy())) {
      await waitUntilIdle()
    }
  }

  function settled(): Promise<void> {
    if (disposed) return Promise.resolve()
    if (!active) activate()
    return waitUntilIdle()
  }

  function reset(): void {
    if (disposed) return
    for (const runReset of resetters) runReset()
    for (const child of children) child.reset()
    notify()
  }

  let unregisterScope: (() => void) | undefined

  function dispose(): void {
    if (disposed) return
    disposed = true
    autoStarted = false
    unregisterScope?.()
    unregisterScope = undefined
    deactivate()
    for (const child of children) child.dispose()
    listeners.clear()
    for (const resolve of settledWaiters) resolve()
    settledWaiters.clear()
  }

  const controller: Controller<State, Record<string, unknown>> = {
    getState,
    getServerState,
    subscribe,
    settled,
    reset,
    dispose,
    actions,
  }

  if (options.scope !== undefined) {
    unregisterScope = options.scope.register(controller)
  }

  if (autoStart) {
    autoStarted = true
    activate()
  } else {
    readFresh()
  }

  return controller
}
