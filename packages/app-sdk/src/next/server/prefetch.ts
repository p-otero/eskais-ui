import type { QueryClient } from "@tanstack/react-query"

import { RelationKind, ResourceAction, ResourceScreen, ServiceErrorKind } from "../../core/constants.ts"
import type { Page, ResourceService } from "../../core/contracts.ts"
import { toServiceError } from "../../core/errors.ts"
import type { AnyResource } from "../../resource/resource.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { defineView, type ViewOptions } from "../../view/view.ts"
import {
  resourceDetailKey,
  resourceDetailWithKey,
  resourcePageKey,
  resourceTableQuery,
  shownPaths,
} from "../../react/keys.ts"
import { includeOf, resolveRelations, type RelationContext } from "../../resource/relations.ts"
import type { NextScreen } from "../screen.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: a service of any resource, as `AnyResource` holds one.
export type AnyService = ResourceService<any, any, any, any, any>

export type PrefetchOptions = {
  session?: Session | undefined
  /** The resource's own by default. */
  service?: AnyService | undefined
  /** By resource key, for related resources; their own otherwise. */
  services?: Readonly<Record<string, AnyService>> | undefined
  search?: string
  /** Must match the client screen's, so both ask for the same page. */
  view?: ViewOptions<unknown> | undefined
}

export type PrefetchResult = {
  row?: unknown
  /** The service answered `ServiceErrorKind.notFound`. */
  notFound: boolean
}

function allowed(resource: AnyResource, action: ResourceAction, session: Session | undefined) {
  return resource.check(action, undefined, session) === true
}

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
        const page: Page<unknown> = await service.list(table.query, { signal, session })
        const items = await resolveRelations(resource, page.items, paths, relationsOn(client, options, signal))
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
  if (screen.screen === ResourceScreen.create) return { notFound: false }
  if (screen.screen === ResourceScreen.list) {
    if (!allowed(resource, ResourceAction.list, session)) return { notFound: false }
    await prefetchTable(client, resource, service, { ...options, search: options.search ?? "" })
    return { notFound: false }
  }
  if (!allowed(resource, ResourceAction.get, session)) return { notFound: false }
  try {
    const row = await client.fetchQuery({
      queryKey: resourceDetailKey(resource, resource.idKey(id), sessionScope(session)),
      queryFn: ({ signal }): Promise<unknown> => service.get(id, { signal, session }),
      staleTime: resource.staleTime,
    })
    const paths = shownPaths(resource)
    const include = includeOf(resource.relations, paths)
    if (include.length > 0 && screen.screen === ResourceScreen.detail)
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
    return { row, notFound: false }
  } catch (error) {
    if (toServiceError(error).kind === ServiceErrorKind.notFound) return { notFound: true }
    return { notFound: false }
  }
}
