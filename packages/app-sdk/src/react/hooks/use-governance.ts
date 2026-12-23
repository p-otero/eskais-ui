"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { type QueryKey } from "@tanstack/query-core"
import { useEffect, useEffectEvent, useMemo, useState } from "react"

import type { Audit, AuditEntry, AuditFilters } from "../../audit/audit.ts"
import type { Page } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { actAs } from "../../session/actor.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { whenKnown } from "../../session/until-known.ts"
import { useDataLayer } from "../data-layer.tsx"
import { keptData } from "../kept-data.ts"
import { auditKey } from "../keys.ts"
import { governanceLabelsOf } from "../../core/governance-labels.ts"

type Subscribe = ((listener: () => void) => () => void) | undefined

function useRefetchOn(subscribe: Subscribe, queryKey: QueryKey) {
  const client = useQueryClient()
  const refetch = useEffectEvent(() => void client.invalidateQueries({ queryKey }))
  useEffect(
    () =>
      subscribe?.(() => {
        refetch()
      }),
    [subscribe],
  )
}

/**
 * The session as the agent that drives the page: the `DataLayer`'s `agent` (its name and attenuated permissions)
 * acting for the signed-in person. Agent tools run with it, so refusals name it.
 */
export function useAgentSession(): Session | undefined {
  const { session, agent, locale } = useDataLayer()
  const labels = governanceLabelsOf(locale)
  return useMemo(() => {
    if (!session) return undefined
    const identity = agent ?? { id: "agent", name: labels.agent }
    return actAs(session, identity, { permissions: agent?.permissions })
  }, [session, agent, labels.agent])
}

export type AuditLogState = {
  /** Newest first. */
  entries: readonly AuditEntry[]
  total: number | undefined
  hasMore: boolean
  /** Reads the next page's worth more. */
  loadMore(): void
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** The sink writes but can't list. */
  listable: boolean
}

/** The audit log (the `DataLayer`'s `audit` by default) of the session's tenant, filtered, growing a page at a time. */
export function useAuditLog(audit?: Audit, filters: AuditFilters = {}): AuditLogState {
  const { session, audit: layerAudit } = useDataLayer()
  const given = audit ?? layerAudit
  const step = filters.size ?? 50
  const [size, setSize] = useState(step)
  const query = { ...filters, size }
  const base = auditKey(given)
  const logKey = [...base, sessionScope(session)]
  const listable = given?.listable === true
  const result = useQuery({
    queryKey: [...logKey, query],
    enabled: listable,
    placeholderData: keptData(logKey),
    queryFn: ({ signal }): Promise<Page<AuditEntry>> =>
      given
        ? whenKnown(session, signal, () => given.list({ ...query, page: 1 }, { signal, session }))
        : Promise.resolve({ items: [] }),
  })
  useRefetchOn(given?.subscribe, base)
  const { data: page, refetch } = result
  return {
    entries: page?.items ?? [],
    total: page?.total,
    hasMore: page?.hasMore === true,
    loadMore: () => {
      setSize((current) => current + step)
    },
    isLoading: result.isLoading,
    error: result.error ? toServiceError(result.error) : undefined,
    refetch: () => void refetch(),
    listable,
  }
}
