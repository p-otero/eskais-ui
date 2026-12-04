"use client"

import type { QueryClient } from "@tanstack/react-query"
import { useLayoutEffect, useRef } from "react"

import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"

const appQueries = ["app-sdk"] as const

export function useSessionReset(client: QueryClient, session: Session | undefined) {
  const scope = sessionScope(session).join("\u0000")
  const shown = useRef(scope)
  useLayoutEffect(() => {
    if (shown.current === scope) return
    shown.current = scope
    void client.resetQueries({ queryKey: appQueries })
  }, [client, scope])
}
