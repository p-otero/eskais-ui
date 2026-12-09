import type { TabChannel } from "../../src/index.ts"

/** Channels that reach each other, like one app's tabs, without a `BroadcastChannel`. */
export function tabHub() {
  const open = new Set<{ listeners: Set<(message: unknown) => void> }>()
  return (): TabChannel => {
    const own = { listeners: new Set<(message: unknown) => void>() }
    open.add(own)
    const listen = (listener: (message: unknown) => void) => {
      own.listeners.add(listener)
      return () => {
        own.listeners.delete(listener)
      }
    }
    return {
      post(message) {
        for (const other of open) if (other !== own) for (const listener of other.listeners) listener(message)
      },
      onMessage: listen,
      subscribe: listen,
      close: () => open.delete(own),
    }
  }
}
