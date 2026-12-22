// Perf: React's `use` reads a promise carrying `status: "fulfilled"` and `value` without suspending, so a preloaded page
// renders at once; a lazy() component would suspend once and React holds the fallback for about 300 ms.
const PromiseStatus = { pending: "pending", fulfilled: "fulfilled", rejected: "rejected" } as const
type PromiseStatus = (typeof PromiseStatus)[keyof typeof PromiseStatus]
type Tracked<T> = Promise<T> & { status?: PromiseStatus; value?: T; reason?: unknown }

function tracked<T>(loading: Promise<T>): Promise<T> {
  const promise: Tracked<T> = loading
  promise.status = PromiseStatus.pending
  promise.then(
    (value) => {
      promise.status = PromiseStatus.fulfilled
      promise.value = value
    },
    (reason: unknown) => {
      promise.status = PromiseStatus.rejected
      promise.reason = reason
    },
  )
  return promise
}

/** Loads once; read the promise with `use`. */
function single<T, Arguments extends unknown[] = []>(load: (...args: Arguments) => Promise<T>) {
  let loaded: Promise<T> | undefined
  return (...args: Arguments) => (loaded ??= tracked(load(...args)))
}

/** Loads once per key, undefined for a key with nothing to load; read the promise with `use`. */
function once<T>(load: (key: string) => Promise<T> | undefined) {
  const loaded = new Map<string, Promise<T>>()
  return (key: string) => {
    const cached = loaded.get(key)
    if (cached) return cached
    const started = load(key)
    if (!started) return undefined
    const promise = tracked(started)
    loaded.set(key, promise)
    return promise
  }
}

export { once, single }
