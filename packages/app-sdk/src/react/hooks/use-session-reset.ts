"use client"

import type { QueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { queryRoot } from "../../resource/resource.ts"
import { sessionScope, type SessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { inSessionScope, setActiveScope } from "../keys.ts"

const appQueries = [queryRoot] as const

// Spec: an observer that still shows a dropped read reads it again, with the `queryFn` it has by now.
function dropOtherScopes(client: QueryClient, scope: SessionScope) {
  const readAgain: (() => void)[] = []
  for (const query of client.getQueryCache().findAll({ queryKey: appQueries })) {
    if (inSessionScope(query.queryKey, scope)) continue
    if (query.isActive())
      for (const observer of query.observers) readAgain.push(() => void observer.refetch({ cancelRefetch: false }))
    client.getQueryCache().remove(query)
  }
  for (const read of readAgain) read()
}

export function useSessionReset(client: QueryClient, session: Session | undefined) {
  const id = sessionScope(session).join("\u0000")
  const shown = useRef(id)
  // Spec: a passive effect runs after the children's, once TanStack gave their observers the new session's `queryFn`.
  useEffect(() => {
    setActiveScope(client, sessionScope(session))
    if (shown.current === id) return
    shown.current = id
    dropOtherScopes(client, sessionScope(session))
  }, [client, id, session])
}
