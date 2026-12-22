"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { Flow, FlowRun, FlowSnapshot } from "../../flow/flow-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { leaveConfirm } from "./use-draft.ts"
import { dataLabelsOf } from "../../i18n/labels.ts"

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
  const { router, session, dialogs, locale } = useDataLayer()
  const [run] = useState(() => flow.open({ locale, session, key: options.key }))
  const snapshot = useSyncExternalStore(run.subscribe, run.getSnapshot, run.getSnapshot)
  const ask = useMemo(() => leaveConfirm(dialogs, dataLabelsOf(locale)), [dialogs, locale])
  useEffect(() => {
    void run.resume()
  }, [run])
  useEffect(() => run.attach({ router, session, ask }), [run, router, session, ask])
  return { ...snapshot, run }
}
