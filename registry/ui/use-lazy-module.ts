"use client"

import { use, useSyncExternalStore } from "react"

type LazyModule<Module> = {
  /** The module, asked for once; a load that failed is tried again by the next call. */
  load: () => Promise<Module>
  /** The module once it's here, `undefined` until then; throws why, once a load that something waits for failed. */
  loaded: () => Module | undefined
  /** Waits for the module, loading it again if the last load failed. */
  subscribe: (notify: () => void) => () => void
}

/**
 * A module kept out of the first screen's JavaScript. It starts to load as soon as this runs, beside the first
 * render instead of before it, so it's there by the time a person asks for what it draws:
 * `const form = lazyModule(() => import("./form"))` at the top of a module, then `useLazyModule(form)`.
 */
function lazyModule<Module>(importModule: () => Promise<Module>): LazyModule<Module> {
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
  quietly()
  return {
    load,
    loaded() {
      if (failure && listeners.size > 0) throw failure.reason
      return module
    },
    subscribe(notify) {
      listeners.add(notify)
      if (module === undefined) {
        failure = undefined
        quietly()
      }
      return () => {
        listeners.delete(notify)
      }
    },
  }
}

const inBrowser = () => false
const inServerHtml = () => true
const notYet = () => undefined
const never = () => () => {}

type UseLazyModuleOptions = {
  /** Whether the server's HTML has what the module draws, so the server and hydration wait for it. Default true. */
  inHtml?: boolean
}

// Perf: in the browser it answers `undefined` rather than suspend. React holds back for 300 ms what replaces a Suspense
// fallback, so a form whose chunk took 100 ms showed 170 ms later.
/**
 * A `lazyModule` once it's loaded, `undefined` while it loads. The server waits for it, so its HTML has what the
 * module draws, and hydration keeps that HTML until the module is here.
 */
function useLazyModule<Module>(
  module: LazyModule<Module>,
  { inHtml = true }: UseLazyModuleOptions = {},
): Module | undefined {
  const fromServer = useSyncExternalStore(never, inBrowser, inServerHtml)
  const loaded = useSyncExternalStore(module.subscribe, module.loaded, inHtml ? module.loaded : notYet)
  // Workaround: called on every hydrating render. React resumes a suspended render without it as if the hooks after
  // this one were on an update, and throws.
  if (fromServer && inHtml) return use(module.load())
  return loaded
}

export { lazyModule, useLazyModule }
export type { LazyModule, UseLazyModuleOptions }
