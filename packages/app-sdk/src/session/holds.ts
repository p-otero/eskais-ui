/**
 * Named reasons the session mustn't time out now: an upload, an export, a payment. Holding a name twice needs two
 * releases. The idle timeouts of the page share `sessionHolds` unless given their own.
 */
export type SessionHolds = {
  /** Holds the session under `name` until the returned release runs; releasing twice does nothing. */
  hold(name: string): () => void
  /** The names held now, once each, in the order they were first held. */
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
    names: () => names,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The page's holds: `sessionHolds.hold("upload")` keeps every idle timeout from ending the session meanwhile. */
export const sessionHolds: SessionHolds = createSessionHolds()
