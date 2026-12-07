"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"

import { assumeType } from "../../core/assume.ts"
import type { Session } from "../../session/session.ts"

const revisions = new WeakMap<Session, number>()
const noSubscription = () => () => {}
const first = () => 0

// Spec: a new object over the same session, so `claims` and an adapter's own members stay readable through it.
function viewOf(session: Session): Session {
  // Workaround: Object.create is typed `any`; the view inherits every member of the session it wraps.
  return assumeType<Session>(Object.create(session))
}

/**
 * Spec: a session whose `subscribe` reports a change is the same object with new answers, so each change gives the
 * `DataLayer` a new view of it: what depends on the session's identity (its cache scope, memoized checks) follows.
 */
export function useSessionRevision(session: Session | undefined): Session | undefined {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (session?.subscribe === undefined) return noSubscription()
      return session.subscribe(() => {
        revisions.set(session, (revisions.get(session) ?? 0) + 1)
        onChange()
      })
    },
    [session],
  )
  const revision = useCallback(() => (session === undefined ? 0 : (revisions.get(session) ?? 0)), [session])
  const current = useSyncExternalStore(subscribe, revision, first)
  return useMemo(() => (session === undefined || current === 0 ? session : viewOf(session)), [session, current])
}
