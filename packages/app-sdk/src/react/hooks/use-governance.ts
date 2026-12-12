"use client"

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useState } from "react"

import type { ActionTarget, AnyAction } from "../../action/action.ts"
import type { ActionPreview } from "../../action/action-preview.ts"
import { ApprovalDecision, type Approval, type ApprovalQuery, type ApprovalSource } from "../../approval/approval.ts"
import { idsOf, rowsOf, stable } from "../../approval/approval-call.ts"
import { ApprovalStatus } from "../../approval/approval-refusal.ts"
import type { Audit, AuditEntry, AuditFilters } from "../../audit/audit.ts"
import type { Page } from "../../core/contracts.ts"
import type { Allowed } from "../../core/refusal.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { actAs } from "../../session/actor.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { useDataLayer } from "../data-layer.tsx"
import { invalidateAfter } from "./use-action.ts"

type Subscribe = ((listener: () => void) => () => void) | undefined

const approvalsKey = (source: ApprovalSource) => ["eskais-app", "approvals", source.id] as const
const auditKey = (audit: Audit) => ["eskais-app", "audit", audit.id] as const

function useRefetchOn(source: { readonly id: string; subscribe?: Subscribe } | undefined, group: string) {
  const client = useQueryClient()
  useEffect(() => {
    const subscribe = source?.subscribe
    if (!source || !subscribe) return undefined
    return subscribe(() => {
      void client.invalidateQueries({ queryKey: ["eskais-app", group, source.id] })
    })
  }, [client, source, group])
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

export type ActionPreviewState = {
  preview: ActionPreview | undefined
  isLoading: boolean
  /** Why there's no preview: the action declares none, the session can't run it, or its `preview` failed. */
  error: ServiceError | undefined
}

function previewKeyOf(action: AnyAction, target: ActionTarget<unknown>, input: unknown) {
  const resource = action.options.resource
  const rows = resource ? idsOf(target, resource) : rowsOf(target)
  return stable([target.kind, rows, input ?? null])
}

/**
 * What the action would change on `target` with `input`, nothing committed: its `preview`, checked like a run with the
 * layer's session (or `options.session`, an agent's). Off while `enabled` is false, as a confirm step that isn't open.
 */
export function useActionPreview(
  action: AnyAction,
  target: ActionTarget<unknown>,
  input?: unknown,
  options: { enabled?: boolean; session?: Session | undefined } = {},
): ActionPreviewState {
  const layer = useDataLayer()
  const session = options.session ?? layer.session
  const enabled = action.previews && options.enabled !== false
  const query = useQuery({
    queryKey: ["eskais-app", "preview", action.id, sessionScope(session), previewKeyOf(action, target, input)],
    enabled,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) => action.preview(target, input, { signal, session }),
  })
  return {
    preview: enabled ? query.data : undefined,
    isLoading: enabled && query.isLoading,
    error: enabled && query.error ? toServiceError(query.error) : undefined,
  }
}

export type ApprovalsState = {
  /** Newest first. */
  approvals: readonly Approval[]
  isLoading: boolean
  error: ServiceError | undefined
  refetch(): void
}

export type ApprovalsOptions = {
  /** `pending` by default. */
  status?: ApprovalQuery["status"]
  /** The session's tenant's by default. */
  tenant?: string | undefined
}

/** The approvals `source` (the `DataLayer`'s `approvals` by default) holds, kept fresh as it changes. */
export function useApprovals(source?: ApprovalSource, options: ApprovalsOptions = {}): ApprovalsState {
  const layer = useDataLayer()
  const given = source ?? layer.approvals
  const { session } = layer
  const status = options.status ?? ApprovalStatus.pending
  const tenant = options.tenant ?? sessionScope(session)[0] ?? undefined
  const base = given ? approvalsKey(given) : ["eskais-app", "approvals", "none"]
  const key = [...base, sessionScope(session), status, tenant ?? null]
  const query = useQuery({
    queryKey: key,
    enabled: given !== undefined,
    queryFn: ({ signal }) =>
      given
        ? given.list({ status, ...(tenant === undefined ? {} : { tenant }) }, { signal, session })
        : Promise.resolve([]),
  })
  useRefetchOn(given, "approvals")
  return {
    approvals: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error ? toServiceError(query.error) : undefined,
    refetch: () => {
      void query.refetch()
    },
  }
}

export type ApprovalDecisionState = {
  /** Approves or rejects; approving runs the call once and refreshes what it changed. Rejects with why it couldn't. */
  decide(approval: Approval, decision: ApprovalDecision, note?: string): Promise<Approval>
  approve(approval: Approval): Promise<Approval>
  reject(approval: Approval, note?: string): Promise<Approval>
  /** Whether the session may decide it, and why not. */
  allowed(approval: Approval): Allowed
  /** The id of the approval being decided. */
  pending: string | undefined
}

export function useApprovalDecision(source?: ApprovalSource): ApprovalDecisionState {
  const layer = useDataLayer()
  const given = source ?? layer.approvals
  const { session, i18n, labels } = layer
  const client = useQueryClient()
  const [pending, setPending] = useState<string | undefined>()
  const decide = useCallback(
    async (approval: Approval, decision: ApprovalDecision, note?: string) => {
      if (!given) throw new TypeError("No approvals: pass one, or give the DataLayer `approvals`.")
      setPending(approval.id)
      try {
        const decided = await given.decide(approval.id, decision, {
          session,
          locale: i18n,
          ...(note === undefined ? {} : { note }),
        })
        const action = given.actionOf?.(approval)
        if (action && decision === ApprovalDecision.approve) await invalidateAfter(client, action)
        return decided
      } finally {
        setPending(undefined)
        await client.invalidateQueries({ queryKey: approvalsKey(given) })
      }
    },
    [given, session, i18n, client],
  )
  return {
    decide,
    approve: (approval) => decide(approval, ApprovalDecision.approve),
    reject: (approval, note) => decide(approval, ApprovalDecision.reject, note),
    allowed: (approval) =>
      given ? given.checkDecision(approval, { session, notAllowed: labels.governance.notApprover }) : true,
    pending,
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
  /** The sink writes but can't list. */
  listable: boolean
}

/** The audit log (the `DataLayer`'s `audit` by default), filtered by `query`, growing a page at a time. */
export function useAuditLog(audit?: Audit, query: AuditFilters = {}): AuditLogState {
  const layer = useDataLayer()
  const given = audit ?? layer.audit
  const { session } = layer
  const step = query.size ?? 50
  const [size, setSize] = useState(step)
  const filters = { ...query, size }
  const base = given ? auditKey(given) : ["eskais-app", "audit", "none"]
  const listable = given?.listable === true
  const result = useQuery({
    queryKey: [...base, sessionScope(session), filters],
    enabled: listable,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }): Promise<Page<AuditEntry>> =>
      given ? given.list({ ...filters, page: 1 }, { signal, session }) : Promise.resolve({ items: [] }),
  })
  useRefetchOn(given, "audit")
  const page = result.data
  return {
    entries: page?.items ?? [],
    total: page?.total,
    hasMore: page?.hasMore === true,
    loadMore: () => {
      setSize((current) => current + step)
    },
    isLoading: result.isLoading,
    error: result.error ? toServiceError(result.error) : undefined,
    listable,
  }
}
