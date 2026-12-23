import type { QueryClient } from "@tanstack/query-core"
import { isAllowed } from "../../core/decision.ts"

import { RelationKind, ResourceAction, ScreenKind, ServiceErrorKind } from "../../core/constants.ts"
import type { AnyService, Page } from "../../core/contracts.ts"
import { toServiceError } from "../../core/errors.ts"
import type { AnyResource } from "../../resource/resource.ts"
import { sessionScope, tenantOf } from "../../session/scope.ts"
import { valueAt } from "../../services/memory-query.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"
import type { Session } from "../../session/session.ts"
import { defineView, type ViewOptions } from "../../view/view.ts"
import {
  resourceDetailKey,
  resourceDetailWithKey,
  resourcePageKey,
  resourceTableQuery,
  shownPaths,
} from "../../react/keys.ts"
import { listPage } from "../../resource/resource-summary.ts"
import { checkRows } from "../../resource/row-check.ts"
import { relationsRead, resolveRelations, type RelationContext } from "../../resource/relations.ts"
import type { NextScreen } from "../screen.ts"

export type PrefetchOptions = {
  session?: Session | undefined
  /** The resource's own by default. */
  service?: AnyService | undefined
  /** By resource key, for related resources; their own otherwise. */
  services?: Readonly<Record<string, AnyService>> | undefined
  search?: string
  /** Must match the client screen's, so both ask for the same page. */
  view?: ViewOptions<unknown> | undefined
  /** With the tenant's `field`, a row of another tenant the service returned is kept out, as a row rule's would be. */
  tenant?: AnyTenant | undefined
}

export type PrefetchResult = {
  row?: unknown
  /** The service answered `ServiceErrorKind.notFound`. */
  notFound: boolean
  /** The resource's `can` refuses the record to the session (the service did, or the row rule): nothing of it was kept. */
  forbidden?: true
}

function allowed(resource: AnyResource, action: ResourceAction, session: Session | undefined, row?: unknown) {
  return isAllowed(resource.check(action, row, { session }))
}

function ownedBy(options: PrefetchOptions) {
  const field = options.tenant?.options.field
  const id = tenantOf(options.session)
  return (row: unknown) => field === undefined || (id !== undefined && String(valueAt(row, field)) === id)
}

const nothing = { notFound: false } as const satisfies PrefetchResult

function relationsOn(client: QueryClient, options: PrefetchOptions, signal: AbortSignal): RelationContext {
  const { session } = options
  const scope = sessionScope(session)
  return {
    signal,
    session,
    known: (target, id) => client.getQueryData(resourceDetailKey(target, id, scope)),
    seed: (target, record) =>
      client.setQueryData(resourceDetailKey(target, target.idKey(target.idOf(record)), scope), record),
    canRead: (target) => allowed(target, ResourceAction.get, session),
    canReadRow: (target, record) => allowed(target, ResourceAction.get, session, record),
    serviceOf: (target) => options.services?.[target.key] ?? target.service,
  }
}

async function prefetchTable(
  client: QueryClient,
  resource: AnyResource,
  service: AnyService,
  options: PrefetchOptions & { search: string; fixed?: Record<string, unknown>; except?: string },
) {
  const { session } = options
  const view = defineView(resource, { ...options.view, search: options.search })
  const paths = shownPaths(resource, options.except)
  const scope = sessionScope(session)
  const table = resourceTableQuery(resource, view, options.fixed ?? {}, paths, scope)
  const count = service.count
  await Promise.all([
    client.prefetchQuery({
      queryKey: table.page,
      queryFn: async ({ signal }) => {
        const page: Page<unknown> = await listPage(resource, table.query, { signal, session }, service)
        const owned = ownedBy(options)
        const shown = page.items.filter((row) => owned(row) && allowed(resource, ResourceAction.get, session, row))
        const items = await resolveRelations(resource, shown, paths, relationsOn(client, options, signal))
        return { ...page, items }
      },
    }),
    table.total && count
      ? client.prefetchQuery({
          queryKey: table.total,
          queryFn: ({ signal }) =>
            count.call(service, table.query.filter, { signal, session, search: table.query.search }),
        })
      : undefined,
  ])
  const page = client.getQueryData(table.page)
  // Spec: `useResourceList` keys its pages by the session too; the same page serves it without a second read.
  if (page !== undefined) client.setQueryData([...resourcePageKey(resource, table.query), scope], page)
}

/**
 * Fetches under the keys the blocks read. A failed list stays out for the client to show; a missing record is
 * `notFound`; a screen the session may not see fetches nothing.
 */
export async function prefetchScreen(
  client: QueryClient,
  screen: NextScreen,
  options: PrefetchOptions = {},
): Promise<PrefetchResult> {
  const { resource, id } = screen
  const service: AnyService = options.service ?? options.services?.[resource.key] ?? resource.service
  const { session } = options
  if (screen.screen === ScreenKind.create) return nothing
  if (screen.screen === ScreenKind.list) {
    if (!allowed(resource, ResourceAction.list, session)) return nothing
    await prefetchTable(client, resource, service, { ...options, search: options.search ?? "" })
    return nothing
  }
  if (!allowed(resource, ResourceAction.get, session)) return nothing
  const detailKey = resourceDetailKey(resource, resource.idKey(id), sessionScope(session))
  try {
    const row = await client.fetchQuery({
      queryKey: detailKey,
      queryFn: ({ signal }): Promise<unknown> => service.get(id, { signal, session }),
      staleTime: resource.staleTime,
    })
    // Security: a row rule refuses this record as `resourceHandler` would; it leaves neither the HTML nor the title.
    if (!ownedBy(options)(row) || !allowed(resource, ResourceAction.get, session, row)) {
      client.removeQueries({ queryKey: detailKey, exact: true })
      return { notFound: false, forbidden: true }
    }
    checkRows(resource, [row])
    const paths = shownPaths({ columns: () => resource.recordColumns() })
    const include = relationsRead(resource.relations, paths)
    if (include.length > 0 && screen.screen === ScreenKind.detail)
      await client.prefetchQuery({
        queryKey: resourceDetailWithKey(resource, resource.idKey(id), include, sessionScope(session)),
        queryFn: async ({ signal }) => {
          const [resolved] = await resolveRelations(resource, [row], paths, relationsOn(client, options, signal))
          return resolved
        },
      })
    const tab = screen.tab === undefined ? undefined : resource.relations[screen.tab]
    if (tab?.kind === RelationKind.hasMany) {
      const target = tab.target()
      if (allowed(target, ResourceAction.list, session))
        await prefetchTable(client, target, options.services?.[target.key] ?? target.service, {
          ...options,
          search: "",
          view: undefined,
          fixed: { [tab.foreignKey]: id },
          except: tab.foreignKey,
        })
    }
    return { ...nothing, row }
  } catch (error) {
    const kind = toServiceError(error).kind
    if (kind === ServiceErrorKind.notFound) return { notFound: true }
    return kind === ServiceErrorKind.forbidden ? { notFound: false, forbidden: true } : nothing
  }
}
