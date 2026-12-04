"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { Flow, FlowRun, FlowSnapshot } from "../../flow/flow-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { leaveConfirm } from "./use-draft.ts"

export type FlowState<V> = FlowSnapshot<V> & { run: FlowRun<V> }

export type UseFlowOptions = {
  /** Keeps one person's stored progress apart from another's, as their user id. */
  key?: string
}

/**
 * Resumes the progress a previous visit stored, asks before leaving a begun flow (closing the tab, in-app navigation)
 * and saves at once on the flow's `flushOn` events.
 */
export function useFlow<V>(flow: Flow<V>, options: UseFlowOptions = {}): FlowState<V> {
  const { router, session, dialogs, labels, i18n } = useDataLayer()
  const [run] = useState(() => flow.start({ locale: i18n, labels, session, key: options.key }))
  const snapshot = useSyncExternalStore(run.subscribe, run.getSnapshot, run.getSnapshot)
  const ask = useMemo(() => leaveConfirm(dialogs, labels), [dialogs, labels])
  useEffect(() => {
    void run.resume()
  }, [run])
  useEffect(() => run.guard(router, ask), [run, router, ask])
  useEffect(() => run.draft.watch({ router, session }), [run, router, session])
  return { ...snapshot, run }
}
