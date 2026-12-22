"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useSyncExternalStore } from "react"

import { LiveStatus } from "../../async/constants.ts"
import type { Live, LiveSnapshot } from "../../live/live.ts"
import { useDataLayer } from "../data-layer.tsx"
import { liveRunOf, retainLive } from "../live-cache.ts"
import { useErrorText } from "./use-action.ts"
import { workLabelsOf } from "../../i18n/work-messages.ts"

export type LiveState = LiveSnapshot & {
  /** What a person reads while it isn't live: the catalog's `work.liveReconnecting`, after its reason's text. */
  errorText: string | undefined
}

const connecting: LiveSnapshot = { status: LiveStatus.connecting, error: undefined, lastEventAt: undefined }
const off: LiveSnapshot = { status: LiveStatus.closed, error: undefined, lastEventAt: undefined }

/** Every component on the same source shares one subscription. `connecting` on the server and while hydrating. */
export function useLive<T, Id, F>(live: Live<T, Id, F>, options: { enabled?: boolean } = {}): LiveState {
  const client = useQueryClient()
  const { session, errors, locale } = useDataLayer()
  const labels = workLabelsOf(locale)
  const errorText = useErrorText()
  const enabled = options.enabled !== false
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!enabled) return () => {}
      const release = retainLive(client, live, { session, errors })
      const stop = liveRunOf(client, live)?.subscribe(listener)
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
    () => (enabled ? (liveRunOf(client, live)?.getSnapshot() ?? connecting) : off),
    () => (enabled ? connecting : off),
  )
  const { error } = snapshot
  return {
    ...snapshot,
    errorText: error === undefined ? undefined : `${errorText(error)} ${labels.liveReconnecting}`,
  }
}
