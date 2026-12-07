/** Holding a name twice needs two releases. */
export type SessionHolds = {
  /** Calling the returned release twice does nothing. */
  hold(name: string): () => void
  /** The names held, once each, in the order they were first held. The same array until one changes. */
  getSnapshot(): readonly string[]
  /** The same as `getSnapshot`. */
  names(): readonly string[]
  subscribe(listener: () => void): () => void
}

export function createSessionHolds(): SessionHolds {
  const held: string[] = []
  let names: readonly string[] = []
  const listeners = new Set<() => void>()
  const changed = () => {
    names = [...new Set(held)]
    for (const listener of listeners) listener()
  }
  return {
    hold(name) {
      held.push(name)
      changed()
      let released = false
      return () => {
        if (released) return
        released = true
        held.splice(held.indexOf(name), 1)
        changed()
      }
    },
    getSnapshot: () => names,
    names: () => names,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** Shared by every idle timeout on the page that isn't given its own. */
export const sessionHolds: SessionHolds = createSessionHolds()
