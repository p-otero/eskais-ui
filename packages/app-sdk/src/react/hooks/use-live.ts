"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useSyncExternalStore } from "react"

import { LiveStatus } from "../../async/constants.ts"
import type { Live, LiveSnapshot } from "../../live/live.ts"
import { useDataLayer } from "../data-layer.tsx"
import { liveConnectionOf, retainLive } from "../live-cache.ts"
import { useErrorText } from "./use-action.ts"

export type LiveState = LiveSnapshot & {
  /** What a person reads while it isn't live: the catalog's `work.liveReconnecting`, after its reason's text. */
  errorText: string | undefined
}

const connecting: LiveSnapshot = { status: LiveStatus.connecting, error: undefined, lastEventAt: undefined }
const off: LiveSnapshot = { status: LiveStatus.closed, error: undefined, lastEventAt: undefined }

/**
 * Keeps a `defineLive` source open while the component shows, writing its changes into the cache of the resource's
 * lists and records. Every component that uses the same source shares one subscription. On the server and while
 * hydrating it's `connecting`.
 */
export function useLive<T, Id, F>(live: Live<T, Id, F>, options: { enabled?: boolean } = {}): LiveState {
  const client = useQueryClient()
  const { session, errors, labels } = useDataLayer()
  const errorText = useErrorText()
  const enabled = options.enabled !== false
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!enabled) return () => {}
      const release = retainLive(client, live, { session, errors })
      const stop = liveConnectionOf(client, live)?.subscribe(listener)
      listener()
      return () => {
        stop?.()
        release()
      }
    },
    [client, live, enabled, session, errors],
  )
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (enabled ? (liveConnectionOf(client, live)?.getSnapshot() ?? connecting) : off),
    () => (enabled ? connecting : off),
  )
  const { error } = snapshot
  return {
    ...snapshot,
    errorText: error === undefined ? undefined : `${errorText(error)} ${labels.work.liveReconnecting}`,
  }
}
