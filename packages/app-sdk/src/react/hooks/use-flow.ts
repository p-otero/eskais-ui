"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { Flow, FlowRun, FlowSnapshot } from "../../flow/flow-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { leaveConfirm } from "./use-draft.ts"

/** Where the flow is, and the run that moves it: `state.run.next()`. */
export type FlowState<V> = FlowSnapshot<V> & { run: FlowRun<V> }

export type UseFlowOptions = {
  /** Keeps one person's progress apart from another's: their user id. */
  key?: string
}

/**
 * A run of `flow` for this component, in the `DataLayer`'s words: it resumes the progress a previous visit kept,
 * asks before leaving a flow that has begun (on closing the tab and on in-app navigation, with `useDialogs`) and
 * saves at once on the flow's `flushOn` events.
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
