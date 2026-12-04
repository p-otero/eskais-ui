import { ValueType } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"

/** Messages between this app's tabs in one browser: `BroadcastChannel`, or `localStorage` events where it's missing. */
export type TabChannel = {
  post(message: unknown): void
  subscribe(listener: (message: unknown) => void): () => void
  close(): void
}

type StorageLike = Pick<Storage, "setItem" | "removeItem">

function broadcastChannel(name: string): TabChannel | undefined {
  if (typeof BroadcastChannel === ValueType.undefined) return undefined
  const channel = new BroadcastChannel(name)
  const listeners = new Set<(message: unknown) => void>()
  channel.addEventListener("message", (event: MessageEvent<unknown>) => {
    for (const listener of listeners) listener(event.data)
  })
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Spec: BroadcastChannel.postMessage takes no origin
    post: (message) => channel.postMessage(message),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close: () => channel.close(),
  }
}

function localStorageOf(): StorageLike | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function storageChannel(name: string): TabChannel | undefined {
  const storage = localStorageOf()
  if (!storage || typeof window === ValueType.undefined) return undefined
  const key = `app-sdk-channel:${name}`
  const listeners = new Set<(message: unknown) => void>()
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key || !isString(event.newValue)) return
    try {
      const parsed: unknown = JSON.parse(event.newValue)
      if (!isRecord(parsed)) return
      for (const listener of listeners) listener(parsed.message)
    } catch {
      // Security: another script's value under this key is ignored, never run.
    }
  }
  window.addEventListener("storage", onStorage)
  let sent = 0
  return {
    post(message) {
      sent += 1
      try {
        // Spec: a `storage` event fires in the other tabs only when the value changes, so each post is unique.
        storage.setItem(key, JSON.stringify({ message, at: Date.now(), sent }))
        storage.removeItem(key)
      } catch {
        // Security: storage that refuses a write (quota, a private window) loses the message, never the tab.
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close: () => window.removeEventListener("storage", onStorage),
  }
}

const silent: TabChannel = { post: () => undefined, subscribe: () => () => undefined, close: () => undefined }

/**
 * A channel to the app's other tabs under `name`: a `BroadcastChannel`, or `localStorage`'s `storage` event where
 * there is none. On the server, or with neither, posts go nowhere. A tab never hears its own posts.
 */
export function tabChannel(name: string): TabChannel {
  return broadcastChannel(name) ?? storageChannel(name) ?? silent
}
