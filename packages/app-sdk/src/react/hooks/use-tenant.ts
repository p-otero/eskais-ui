"use client"

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import { Operation, ValueType } from "../../core/constants.ts"
import type { CallContext } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { refusalReason, unavailableError, type Allowed } from "../../core/refusal.ts"
import { queryRoot } from "../../resource/resource.ts"
import { sessionScope, tenantOf, userScope } from "../../session/scope.ts"
import {
  TenantLocation,
  type Tenant,
  type TenantInput,
  type TenantInvitation,
  type TenantInvitationLink,
  type TenantRecord,
} from "../../tenant/tenant.ts"
import { useDataLayer, type DataLayerValue } from "../data-layer.tsx"

/** The tenants a user belongs to stay cached across a switch: they're the person's, not the tenant's. */
export function tenantsKey(tenant: { id: string }, user: string | null): readonly unknown[] {
  return ["app-sdk-tenants", tenant.id, user]
}

export type TenantState<T extends TenantRecord> = {
  /** The session's active tenant. */
  activeId: string | undefined
  active: T | undefined
  /** `undefined` until the list loads. */
  tenants: readonly T[] | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** Refuses an unknown tenant, one `canSwitch` refuses, or any while the list loads; the active one is allowed. */
  checkSwitch: (id: unknown) => Allowed
  /**
   * Stops every read in flight, runs the tenant's `switch` and lands on the tenant's page: the `DataLayer` drops the
   * other tenant's reads before anything shows. Resolves to the refusal when `checkSwitch` refuses.
   */
  switchTo: (id: string) => Promise<Allowed>
  checkCreate: () => Allowed
  /** Rejects when `checkCreate` refuses; `{ switch: true }` switches to the new tenant. */
  create: (input: TenantInput, options?: { switch?: boolean }) => Promise<T>
}

type Layer = Pick<DataLayerValue, "session" | "errors" | "router" | "i18n">

function call<Value>(layer: Layer, signal: AbortSignal, run: (context: CallContext) => Promise<Value>) {
  return layer.errors.run(run, { operation: Operation.query, signal, session: layer.session })
}

function go(layer: Layer, tenant: Pick<Tenant, "landing" | "location">, id: string) {
  const switchTenant = layer.router?.switchTenant
  if (switchTenant && tenant.location.kind === TenantLocation.path) {
    switchTenant(id)
    return
  }
  const page = typeof window === ValueType.undefined ? undefined : window.location
  const current = layer.router?.location()
  const path = current ? `${current.pathname}${current.search}${current.hash}` : (page?.pathname ?? "/")
  const to = tenant.landing(path, id, page?.href)
  if (tenant.location.kind === TenantLocation.subdomain || !layer.router) page?.assign(to)
  else layer.router.navigate(to)
}

// Spec: a read of the previous tenant that is still in flight would answer into its own scope; cancelling it ends it.
async function stopReads(client: QueryClient) {
  await client.cancelQueries({ queryKey: [queryRoot] })
}

/**
 * The user's tenants (cached per user, across switches), the active one, and switching and creating them, with the
 * checks agents and controls read.
 */
export function useTenant<T extends TenantRecord, Values>(tenant: Tenant<T, Values>): TenantState<T> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const { session, i18n } = layer
  const user = userScope(session)
  const activeId = tenantOf(session)
  const result = useQuery({
    queryKey: tenantsKey(tenant, user),
    queryFn: ({ signal }) => call(layer, signal, (context) => tenant.options.list(context)),
    enabled: user !== null,
  })
  const tenants = result.data
  const { refetch } = result
  const checkSwitch = useCallback(
    (id: unknown) => tenant.checkSwitch(id, { session, tenants, locale: i18n }),
    [tenant, session, tenants, i18n],
  )
  const checkCreate = useCallback(() => tenant.checkCreate({ session, locale: i18n }), [tenant, session, i18n])
  const enter = useCallback(
    async (id: string) => {
      await stopReads(client)
      const change = tenant.options.switch
      if (change) await call(layer, new AbortController().signal, (context) => change(id, context))
      go(layer, tenant, id)
    },
    [client, tenant, layer],
  )
  const switchTo = useCallback(
    async (id: string): Promise<Allowed> => {
      const allowed = checkSwitch(id)
      if (allowed !== true) return allowed
      const target = tenants?.find((entry) => entry.id === id || entry.name === id)
      if (target === undefined || target.id === activeId) return true
      await enter(target.id)
      return true
    },
    [checkSwitch, tenants, activeId, enter],
  )
  const create = useCallback(
    async (input: TenantInput, options: { switch?: boolean } = {}): Promise<T> => {
      const allowed = checkCreate()
      const make = tenant.options.create
      if (allowed !== true || !make)
        throw unavailableError("create", refusalReason(allowed) ?? layer.labels.tenant.noCreate)
      const made = await call(layer, new AbortController().signal, (context) => make(input, context))
      client.setQueryData<readonly T[]>(tenantsKey(tenant, user), (known) => [...(known ?? []), made])
      void client.invalidateQueries({ queryKey: tenantsKey(tenant, user) })
      if (options.switch === true) await enter(made.id)
      return made
    },
    [checkCreate, tenant, layer, client, user, enter],
  )
  return {
    activeId,
    active: tenants?.find((entry) => entry.id === activeId),
    tenants,
    isLoading: result.isPending && user !== null,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
    checkSwitch,
    switchTo,
    checkCreate,
    create,
  }
}

/** A read's state, as `DataState` and `InvitationPanel` take it. */
export const ReadStatus = { pending: "pending", error: "error", success: "success" } as const
export type ReadStatus = (typeof ReadStatus)[keyof typeof ReadStatus]

export type TenantInvitationsState<Values> = {
  invitations: readonly TenantInvitation[]
  /** For `InvitationPanel`'s `status`. */
  status: ReadStatus
  error: unknown
  onRetry: () => void
  onCreate: (request: { role: string | undefined; values: Values }) => Promise<TenantInvitationLink>
  onRevoke: (id: string) => Promise<void>
}

/**
 * The active tenant's invitations from the tenant's `invitations`, keyed by the session's scope, as `InvitationPanel`
 * takes them: `<InvitationPanel {...useTenantInvitations(tenant)} aria-label="Invitations" text={…} />`.
 */
export function useTenantInvitations<T extends TenantRecord, Values>(
  tenant: Tenant<T, Values>,
): TenantInvitationsState<Values> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const { session } = layer
  const activeId = tenantOf(session)
  const invitations = tenant.options.invitations
  const queryKey = useMemo(() => [queryRoot, "tenant-invitations", tenant.id, sessionScope(session)], [tenant, session])
  const result = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      call(layer, signal, (context) =>
        invitations && activeId !== undefined ? invitations.list(activeId, context) : Promise.resolve([]),
      ),
    enabled: invitations !== undefined && activeId !== undefined,
  })
  const { refetch } = result
  return {
    invitations: result.data ?? [],
    status: result.isError
      ? ReadStatus.error
      : result.isPending && invitations !== undefined && activeId !== undefined
        ? ReadStatus.pending
        : ReadStatus.success,
    error: result.error ?? undefined,
    onRetry: () => void refetch(),
    async onCreate(request) {
      if (!invitations || activeId === undefined) throw unavailableError("create", layer.labels.tenant.none)
      const id = activeId
      const link = await call(layer, new AbortController().signal, (context) =>
        invitations.create(id, request, context),
      )
      void client.invalidateQueries({ queryKey })
      return link
    },
    async onRevoke(invitation) {
      if (!invitations || activeId === undefined) throw unavailableError("revoke", layer.labels.tenant.none)
      const id = activeId
      await call(layer, new AbortController().signal, (context) => invitations.revoke(id, invitation, context))
      void client.invalidateQueries({ queryKey })
    },
  }
}
