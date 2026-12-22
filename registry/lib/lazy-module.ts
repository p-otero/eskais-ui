// Spec: no "use client" and nothing of React's: a definition read on the server names the modules its forms load.
type LazyModule<Module> = {
  /** The module, asked for once; a load that failed is tried again by the next call. */
  load: () => Promise<Module>
  /** The module once it's here, `undefined` until then; throws why, once a load that something waits for failed. */
  loaded: () => Module | undefined
  /** Waits for the module, loading it again if the last load failed. */
  subscribe: (notify: () => void) => () => void
}

/** When a `lazyModule` starts to load: at once (default), once the page is idle, or only when something asks for it. */
const LoadStart = { now: "now", idle: "idle", used: "used" } as const
type LoadStart = (typeof LoadStart)[keyof typeof LoadStart]

const DocumentReady = { complete: "complete" } as const

/** Runs `run` once the page has loaded and is idle, if `isWanted` still says so; never on the server. */
const whenIdle = (run: () => void, isWanted = () => true) => {
  if (typeof window === "undefined") return
  const idle = () => {
    if (!isWanted()) return
    if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 2000 })
    else setTimeout(run, 1)
  }
  if (document.readyState === DocumentReady.complete) setTimeout(idle, 0)
  else window.addEventListener("load", idle, { once: true })
}

const everyModule = new Set<() => Promise<unknown>>()

/**
 * A module kept out of the first screen's JavaScript. It starts to load as soon as this runs, beside the first
 * render instead of before it, so it's there by the time a person asks for what it draws:
 * `const form = lazyModule(() => import("./form"))` at the top of a module, then `useLazyModule(form)`.
 * `start: LoadStart.idle` waits for the page to be idle; `LoadStart.used` for the first `load` or subscriber.
 */
function lazyModule<Module>(
  importModule: () => Promise<Module>,
  { start = LoadStart.now }: { start?: LoadStart } = {},
): LazyModule<Module> {
  let module: Module | undefined
  let failure: { reason: unknown } | undefined
  let loading: Promise<Module> | undefined
  const listeners = new Set<() => void>()
  const settled = () => {
    for (const notify of listeners) notify()
  }
  // Spec: React's `use` reads a promise marked like this at once, where it would suspend for any other, settled or not.
  const readAtOnce = (loaded: Module) => {
    if (loading) void Object.assign(loading, { status: "fulfilled", value: loaded })
  }
  const load = () => {
    loading ??= importModule().then(
      (loaded) => {
        module = loaded
        readAtOnce(loaded)
        failure = undefined
        settled()
        return loaded
      },
      (error: unknown) => {
        loading = undefined
        failure = { reason: error }
        settled()
        throw error
      },
    )
    return loading
  }
  const quietly = () => {
    load().catch(() => {})
  }
  everyModule.add(load)
  if (start === LoadStart.now) quietly()
  else if (start === LoadStart.idle) whenIdle(quietly, () => loading === undefined)
  return {
    load,
    loaded() {
      if (failure && listeners.size > 0) throw failure.reason
      return module
    },
    subscribe(notify) {
      listeners.add(notify)
      // Perf: a module that waits for idle or for use doesn't start because something watches it.
      if (module === undefined && (start === LoadStart.now || failure !== undefined)) {
        failure = undefined
        quietly()
      }
      return () => {
        listeners.delete(notify)
      }
    },
  }
}

/**
 * Loads every `lazyModule` made so far, so what they draw renders at once, as in a browser that has them already. A
 * test's setup calls it before the tests, after their file has imported the blocks: `beforeAll(loadLazyModules)`.
 */
const loadLazyModules = async (): Promise<void> => {
  const asked = everyModule.size
  await Promise.all([...everyModule].map((load) => load()))
  // Spec: a module that loads can define others of its own.
  if (everyModule.size > asked) await loadLazyModules()
}

/** Starts loading a module when a person shows intent: pointing at, or focusing, what opens it. */
const preloadOn = (module: LazyModule<unknown>) => {
  const load = () => {
    module.load().catch(() => {})
  }
  return { onPointerEnter: load, onFocus: load }
}

export { LoadStart, lazyModule, loadLazyModules, preloadOn, whenIdle }
export type { LazyModule }
