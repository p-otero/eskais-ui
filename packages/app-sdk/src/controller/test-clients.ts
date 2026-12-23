import type { AnyController, ControllerScope } from "./controller.ts"

/** An observer of a cached read, as TanStack Query's `QueryObserver` is: enough to read it again. */
export type TestQueryObserverLike = {
  refetch: (options?: { cancelRefetch?: boolean }) => Promise<unknown>
}

/** A cached read, as TanStack Query's `Query` is. */
export type TestQueryLike = {
  getObserversCount: () => number
  isActive?: (() => boolean) | undefined
  observers?: readonly TestQueryObserverLike[] | undefined
}

/** Minimal QueryClient-shaped interface the test hosts accept without importing TanStack Query. */
export type TestQueryClientLike = {
  clear?: (() => void) | undefined
  cancelQueries?: (() => Promise<void>) | undefined
  getQueryCache?: (() => { getAll: () => readonly TestQueryLike[] }) | undefined
}

/** How many observers still hold reads in `clients`. */
export function observersIn(clients: Iterable<TestQueryClientLike>): number {
  let count = 0
  for (const client of clients) {
    for (const query of client.getQueryCache?.().getAll() ?? []) count += query.getObserversCount()
  }
  return count
}

function shownObservers(client: TestQueryClientLike): TestQueryObserverLike[] {
  return (client.getQueryCache?.().getAll() ?? [])
    .filter((query) => query.isActive?.() === true)
    .flatMap((query) => query.observers ?? [])
}

/**
 * Spec: in this order, so nothing reads the fixtures before they are reseeded and no observer keeps a read the clear
 * dropped: cancel the reads in flight, clear every cache, run `onReset` (reseed), reset the controllers, then read
 * again every observer that was showing a read, on the new fixtures.
 */
export async function resetTestClients(
  clients: readonly TestQueryClientLike[],
  scope: ControllerScope,
  onReset: (() => void | Promise<void>) | undefined,
): Promise<void> {
  await Promise.all(clients.map((client) => client.cancelQueries?.() ?? Promise.resolve()))
  const shown = clients.flatMap(shownObservers)
  for (const client of clients) client.clear?.()
  await onReset?.()
  scope.reset()
  for (const observer of shown) void observer.refetch({ cancelRefetch: false })
}

/**
 * Registers `controller` in `scope` and gives it a `dispose` that also unregisters it, so a controller disposed on its
 * own leaves the scope. Keeps the controller's identity.
 */
export function registerInScope<C extends AnyController>(scope: ControllerScope, controller: C): C {
  const unregister = scope.register(controller)
  const dispose = controller.dispose
  return Object.assign(controller, {
    dispose: () => {
      unregister()
      dispose()
    },
  })
}

/** Throws when `scope` still holds a controller, or `observers` (counted before a cache was cleared) stay attached. */
export function assertNoTestLeaks(label: string, scope: ControllerScope, observers: number): void {
  const active = scope.size()
  if (active > 0) throw new Error(`${label} leaked ${String(active)} active controller(s).`)
  if (observers > 0) throw new Error(`${label} leaked ${String(observers)} active QueryObserver(s).`)
}
