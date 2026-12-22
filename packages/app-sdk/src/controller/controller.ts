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
  /** Names it in a test's `pending()` and in a `settled({ timeoutMs })` that ran out. Default `controller`. */
  name?: string | undefined
  /** The key of the resource it reads, for the same diagnostics. */
  resource?: string | undefined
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
  /**
   * Registers a predicate that tells `settled()` whether the controller still has work in flight; `describe` names
   * that work in `pending()`.
   */
  isBusy: (check: () => boolean, describe?: () => string) => void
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

/** What a test reads of a controller to name the work it waits for (`controller/settle.ts`). */
export type ControllerInternals = readonly [
  options: DefineControllerOptions<never>,
  tracks: ReadonlySet<Promise<unknown>>,
  busy: readonly (readonly [() => boolean, (() => string) | undefined])[],
  children: readonly object[],
]

/** Perf: tests read controllers and scopes through these, so an app's bundle carries no diagnostics. */
export const controllerInternals = new WeakMap<object, ControllerInternals>()
export const scopeControllers = new WeakMap<ControllerScope, ReadonlySet<AnyController>>()

/** Scoped registry of live controllers for atomic resets, settlement checks and leak assertions in tests. */
export function createControllerScope(): ControllerScope {
  const controllers = new Set<AnyController>()
  const scope: ControllerScope = {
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
  scopeControllers.set(scope, controllers)
  return scope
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
  const busyChecks: (readonly [() => boolean, (() => string) | undefined])[] = []
  const resetters: (() => void)[] = []
  let cleanups: (() => void)[] = []

  // Spec: one that nothing holds active hears no request end, so it's busy for nobody.
  const isBusy = () => active && busyChecks.some(([check]) => check())
  const isIdle = () => pendingTracks.size === 0 && !isBusy()

  function releaseWaiters() {
    for (const resolve of settledWaiters) resolve()
    settledWaiters.clear()
  }

  function flushSettledIfIdle() {
    if (settledWaiters.size > 0 && isIdle()) releaseWaiters()
  }

  let cached: { value: State } | undefined

  function remember(next: State): { value: State } {
    if (cached === undefined || !equal(cached.value, next)) cached = { value: next }
    return cached
  }

  function readFresh(): State {
    return remember(definition.read()).value
  }

  function notify() {
    if (disposed) return
    flushSettledIfIdle()
    const before = cached
    if (remember(definition.read()) === before) return
    for (const listener of listeners) listener()
  }

  const context: ControllerContext = {
    autoStart,
    state<T>(initial: T): ControllerState<T> {
      let current = initial
      const put = (next: T) => {
        if (disposed || Object.is(current, next)) return
        current = next
        notify()
      }
      resetters.push(() => {
        current = initial
      })
      return {
        get: () => current,
        set: put,
        update: (recipe) => {
          if (!disposed) put(recipe(current))
        },
        reset: () => {
          put(initial)
        },
      }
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
    isBusy(check, describe) {
      busyChecks.push([check, describe])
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
    releaseWaiters()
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

  function getServerState(): State {
    return remember(definition.readServer !== undefined ? definition.readServer() : definition.read()).value
  }

  async function waitUntilIdle(): Promise<void> {
    if (disposed) return
    const waits: Promise<unknown>[] = []
    for (const child of children) waits.push(child.settled())
    for (const source of watched) {
      if (source.settled !== undefined) waits.push(source.settled())
    }
    if (pendingTracks.size > 0) waits.push(Promise.allSettled(pendingTracks))
    if (isBusy()) {
      waits.push(
        new Promise<void>((resolve) => {
          settledWaiters.add(resolve)
        }),
      )
    }
    if (waits.length === 0) return
    await Promise.all(waits)
    if (!disposed && !isIdle()) {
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
    releaseWaiters()
  }

  const controller: Controller<State, Record<string, unknown>> = {
    getState: readFresh,
    getServerState,
    subscribe,
    settled,
    reset,
    dispose,
    actions,
  }
  controllerInternals.set(controller, [options, pendingTracks, busyChecks, children])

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
