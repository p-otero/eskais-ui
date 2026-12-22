"use client"

import { use, useCallback, useSyncExternalStore } from "react"

import { LoadStart, lazyModule, loadLazyModules, preloadOn, type LazyModule } from "@/lib/lazy-module"

const inBrowser = () => false
const inServerHtml = () => true
const notYet = () => undefined
const never = () => () => {}

/**
 * Whether this render is the server's or takes over its HTML. React may throw such a render away with all its state, a
 * client it made included, and start again: it asks for no data, which would leave again with each try.
 */
const useHydrating = () => useSyncExternalStore(never, inBrowser, inServerHtml)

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
  const fromServer = useHydrating()
  const loaded = useSyncExternalStore(module.subscribe, module.loaded, inHtml ? module.loaded : notYet)
  // Workaround: called on every hydrating render. React resumes a suspended render without it as if the hooks after
  // this one were on an update, and throws.
  if (fromServer && inHtml) return use(module.load())
  return loaded
}

const arrivals = new WeakMap<object, Promise<void>>()

const arrivalOf = (module: LazyModule<unknown>) => {
  const known = arrivals.get(module)
  if (known) return known
  const arrival = module.load().then(
    () => {},
    () => {},
  )
  arrivals.set(module, arrival)
  return arrival
}

const ifReady = <Module>(module: LazyModule<Module>) =>
  statusOf([module]) === LazyStatus.ready ? module.loaded() : undefined

/** A `lazyModule` once it's here, for a part drawn without it until then: watching it neither loads it nor throws. */
function useModuleOnceLoaded<Module>(module: LazyModule<Module>): Module | undefined {
  return useSyncExternalStore(module.subscribe, () => ifReady(module), notYet)
}

/** Where the modules a screen waits for are: `failed` once one of them couldn't load, until a retry brings it. */
const LazyStatus = { loading: "loading", ready: "ready", failed: "failed" } as const
type LazyStatus = (typeof LazyStatus)[keyof typeof LazyStatus]

/** Where `modules` are now, for a press that needs them: `ready` once every one is here. */
function statusOf(modules: readonly LazyModule<unknown>[]): LazyStatus {
  try {
    return modules.every((module) => module.loaded() !== undefined) ? LazyStatus.ready : LazyStatus.loading
  } catch {
    return LazyStatus.failed
  }
}

const watch = (module: LazyModule<unknown>, notify: () => void) => {
  const stop = module.subscribe(notify)
  module.load().catch(() => {})
  return stop
}

/**
 * Loads `modules` for a screen that shows at once everything they draw, and answers where they are; when one fails it
 * says so instead of throwing (`LazyRetry`). The server and hydration wait for them, as with `useLazyModule`.
 */
function useLazyModules(modules: readonly LazyModule<unknown>[]): LazyStatus {
  const fromServer = useHydrating()
  const subscribe = useCallback(
    (notify: () => void) => {
      const stops = modules.map((module) => watch(module, notify))
      return () => {
        for (const stop of stops) stop()
      }
    },
    [modules],
  )
  const read = () => statusOf(modules)
  const status = useSyncExternalStore(subscribe, read, read)
  if (!fromServer) return status
  // Perf: all of them start before the first is waited for.
  for (const reading of modules.map((module) => module.load())) use(reading)
  return LazyStatus.ready
}

/** Asks for a module a render will want, once: a load that failed waits for a retry. */
function askFor(module: LazyModule<unknown>) {
  if (statusOf([module]) === LazyStatus.loading) module.load().catch(() => {})
}

type DeclaredModule<Module> = { status: LazyStatus; part: Module | undefined }

/**
 * A `lazyModule` that draws a part the app declared: it loads as soon as a render asks for it, and until it's here the
 * part keeps its place (`loading`) or says it couldn't load (`failed`, with `LazyRetry`). The screen around it never
 * waits: React would hold all of it for 300 ms behind the nearest `<Suspense>`. The server and hydration do wait, so
 * the HTML has the part and keeps it. Not `declared`, it never loads.
 */
function useDeclaredModule<Module>(module: LazyModule<Module>, declared = true): DeclaredModule<Module> {
  const fromServer = useHydrating()
  const subscribe = useCallback(
    (notify: () => void) => (declared ? watch(module, notify) : () => {}),
    [module, declared],
  )
  const read = () => statusOf([module])
  const status = useSyncExternalStore(subscribe, read, read)
  // Spec: a module that's here reads at once; one on its way is waited for, whether it comes or fails.
  if (declared && fromServer) use<unknown>(status === LazyStatus.ready ? module.load() : arrivalOf(module))
  else if (declared) askFor(module)
  return { status, part: declared && status === LazyStatus.ready ? module.loaded() : undefined }
}

export {
  askFor,
  LazyStatus,
  LoadStart,
  lazyModule,
  loadLazyModules,
  preloadOn,
  statusOf,
  useDeclaredModule,
  useHydrating,
  useLazyModule,
  useLazyModules,
  useModuleOnceLoaded,
}
export type { LazyModule, UseLazyModuleOptions }
