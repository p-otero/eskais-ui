"use client"

import type { QueryClient } from "@tanstack/query-core"
import { useEffect, useRef } from "react"

import { heldBy } from "../../permissions/permissions.ts"
import { queryRoot } from "../../resource/query-keys.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { settleKnown } from "../../session/until-known.ts"
import { SessionStatus } from "../../core/constants.ts"
import { inSessionScope, setActiveSession } from "../keys.ts"

const appQueries = [queryRoot] as const

// Spec: an observer that still shows a dropped read reads it again, with the `queryFn` it has by now.
function dropReads(client: QueryClient, dropped: (key: readonly unknown[]) => boolean) {
  const readAgain: (() => void)[] = []
  for (const query of client.getQueryCache().findAll({ queryKey: appQueries })) {
    if (!dropped(query.queryKey)) continue
    if (query.isActive())
      for (const observer of query.observers) readAgain.push(() => void observer.refetch({ cancelRefetch: false }))
    client.getQueryCache().remove(query)
  }
  for (const read of readAgain) read()
}

/**
 * `session` is the `DataLayer`'s view of `given`: a new view of the same `given` means its `subscribe` reported a
 * change. A new `given` with the same user and the same permissions is the app's own new session object, which
 * changes nothing here.
 */
export function useSessionReset(client: QueryClient, session: Session | undefined, given: Session | undefined) {
  const id = sessionScope(session).join("\u0000")
  const held = [...heldBy(session?.user)].toSorted().join("\u0000")
  const shown = useRef({ id, held, session, given })
  // Spec: a passive effect runs after the children's, once TanStack gave their observers the new session's `queryFn`.
  useEffect(() => {
    const scope = sessionScope(session)
    setActiveSession(client, session)
    const before = shown.current
    shown.current = { id, held, session, given }
    const switched = before.id !== id
    // Security: a reported change keeps the tenant and user, so the reads keep their keys, but the permissions may
    // have changed and the server may answer otherwise: the scope's own reads go, and what is on show reads again.
    const reported = before.given === given && before.session !== session
    // Spec: the reads held while `me()` loaded go too, and read again as whoever it answered, or as nobody.
    const known = before.session !== session && before.session?.status === SessionStatus.loading
    if (switched || reported || known || before.held !== held)
      dropReads(client, (key) => inSessionScope(key, scope) !== switched)
    if (known) settleKnown(before.session)
  }, [client, id, held, session, given])
}
