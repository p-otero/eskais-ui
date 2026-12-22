"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { allowedDecision, isAllowed } from "../../core/decision.ts"

import { isFunction } from "../../core/guards.ts"
import { type Decision } from "../../core/decision.ts"
import { DraftRestore, type Draft, type DraftSnapshot } from "../../draft/draft.ts"

// Spec: as with React's `setState`, a function is an updater, even where `V` is itself a function type.
const isUpdater = <V>(next: V | ((current: V) => V)): next is (current: V) => V => isFunction(next)

export type DraftValueState<V> = DraftSnapshot & {
  /** What's shown: `initial`, the stored draft once it loads with `DraftRestore.auto`, then each `set`. */
  values: V
  /** Shows `next` and saves it to the draft's store; equal values aren't saved again. */
  set(next: V | ((current: V) => V)): void
  /** Puts the stored draft's values back, for `DraftRestore.offer`; refused when there's none. */
  restore(): Decision
  /** Forgets the draft, stored values included, and shows `initial` again. */
  discard(): void
}

/**
 * Values kept in a `defineDraft`, without a `DataLayer`: they load from its store, are saved on each `set` and survive
 * a reload with `persist: DraftPersist.local`. With `restore: DraftRestore.auto` a stored draft replaces `initial` as
 * it loads, unless `set` ran first; otherwise it waits in `stored` for `restore()`.
 */
export function useDraftState<V>(draft: Draft<V>, initial: V): DraftValueState<V> {
  const [first] = useState(() => initial)
  const [values, setValues] = useState(first)
  const latest = useRef(first)
  const typed = useRef(false)
  const snapshot = useSyncExternalStore(draft.subscribe, draft.getSnapshot, draft.getSnapshot)
  const auto = draft.options.restore === DraftRestore.auto
  const show = useCallback((next: V) => {
    latest.current = next
    setValues(next)
  }, [])
  useEffect(() => {
    let live = true
    void draft.load().then((stored) => {
      if (live && stored && auto && !typed.current) show(draft.restore().values)
    })
    const detach = draft.attach()
    return () => {
      live = false
      detach()
    }
  }, [draft, auto, show])
  const set = useCallback(
    (next: V | ((current: V) => V)) => {
      const value = isUpdater(next) ? next(latest.current) : next
      typed.current = true
      show(value)
      void draft.save(value)
    },
    [draft, show],
  )
  const restore = useCallback((): Decision => {
    const allowed = draft.checkRestore()
    if (!isAllowed(allowed)) return allowed
    show(draft.restore().values)
    return allowedDecision()
  }, [draft, show])
  const discard = useCallback(() => {
    draft.discard()
    show(first)
  }, [draft, first, show])
  return { ...snapshot, values, set, restore, discard }
}
