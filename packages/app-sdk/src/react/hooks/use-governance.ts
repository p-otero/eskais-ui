"use client"

import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react"

import { ApprovalDecision, type Approval, type ApprovalQuery, type ApprovalSource } from "../../approval/approval.ts"
import { askedBy } from "../../approval/approval-checks.ts"
import { ApprovalStatus } from "../../approval/approval-refusal.ts"
import type { Audit, AuditEntry, AuditFilters } from "../../audit/audit.ts"
import type { Page } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { unavailableError, type Allowed } from "../../core/refusal.ts"
import { actAs } from "../../session/actor.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { useDataLayer } from "../data-layer.tsx"
import { keptData } from "../kept-data.ts"
import { approvalsKey, auditKey } from "../keys.ts"
import { invalidateAfter } from "./use-action.ts"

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
 * acting for the signed-in person. Agent tools run with it, so approval rules see an agent and refusals name it.
 */
export function useAgentSession(): Session | undefined {
  const { session, agent, labels } = useDataLayer()
  return useMemo(() => {
    if (!session) return undefined
    const identity = agent ?? { id: "agent", name: labels.governance.agent }
    return actAs(session, identity, { permissions: agent?.permissions })
  }, [session, agent, labels.governance.agent])
}

export type ApprovalsState = {
  /** Newest first. */
  approvals: readonly Approval[]
  isLoading: boolean
  error: ServiceError | undefined
  refetch(): void
}

export type UseApprovalsOptions = {
  /** `pending` by default. */
  status?: ApprovalQuery["status"]
}

/** The approvals `source` (the `DataLayer`'s `approvals` by default) holds for the session's tenant, kept fresh. */
export function useApprovals(source?: ApprovalSource, options: UseApprovalsOptions = {}): ApprovalsState {
  const { session, approvals } = useDataLayer()
  const given = source ?? approvals
  const status = options.status ?? ApprovalStatus.pending
  const base = approvalsKey(given)
  const query = useQuery({
    queryKey: [...base, sessionScope(session), status],
    enabled: given !== undefined,
    queryFn: ({ signal }) => (given ? given.list({ status }, { signal, session }) : Promise.resolve([])),
  })
  useRefetchOn(given?.subscribe, base)
  const { refetch } = query
  return {
    approvals: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error ? toServiceError(query.error) : undefined,
    refetch: () => void refetch(),
  }
}

export type ApprovalDecisionState = {
  /**
   * Approves or rejects it as the person read it; approving runs the call once and refreshes what it changed. Rejects
   * with why it couldn't, also when the call ran and failed.
   */
  decide(approval: Approval, decision: ApprovalDecision, note?: string): Promise<Approval>
  approve(approval: Approval, note?: string): Promise<Approval>
  reject(approval: Approval, note?: string): Promise<Approval>
  /** Whether the session may decide it, and why not. */
  check(approval: Approval): Allowed
  /** The id of the approval being decided. */
  decidingId: string | undefined
}

export function useApprovalDecision(source?: ApprovalSource): ApprovalDecisionState {
  const { session, i18n, labels, approvals } = useDataLayer()
  const given = source ?? approvals
  const agent = useAgentSession()
  const client = useQueryClient()
  const [decidingId, setDecidingId] = useState<string | undefined>()
  const decide = useCallback(
    async (approval: Approval, decision: ApprovalDecision, note?: string) => {
      if (!given) throw new TypeError("No approvals: pass one, or give the DataLayer `approvals`.")
      setDecidingId(approval.id)
      try {
        const requester = [agent, session].find((one) => askedBy(approval, one))
        const decided = await given.decide(approval.id, decision, {
          session,
          key: approval.key,
          locale: i18n,
          ...(requester === undefined ? {} : { requester }),
          ...(note === undefined ? {} : { note }),
        })
        const action = given.actionOf?.(approval)
        if (action && decision === ApprovalDecision.approve) await invalidateAfter(client, action)
        if (decided.outcome?.ok === false)
          throw unavailableError(approval.action, decided.outcome.message, labels.refusal)
        return decided
      } finally {
        setDecidingId(undefined)
        await client.invalidateQueries({ queryKey: approvalsKey(given) })
      }
    },
    [given, session, agent, i18n, labels.refusal, client],
  )
  return {
    decide,
    approve: (approval, note) => decide(approval, ApprovalDecision.approve, note),
    reject: (approval, note) => decide(approval, ApprovalDecision.reject, note),
    check: (approval) =>
      given ? given.checkDecision(approval, { session, notAllowed: labels.governance.notApprover }) : true,
    decidingId,
  }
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
  refetch(): void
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
      given ? given.list({ ...query, page: 1 }, { signal, session }) : Promise.resolve({ items: [] }),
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
