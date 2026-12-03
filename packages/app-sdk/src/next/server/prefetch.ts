import type { QueryClient } from "@tanstack/react-query"

import { RelationKind, ResourceAction, ResourceScreen, ServiceErrorKind } from "../../core/constants.ts"
import type { Page, ResourceService } from "../../core/contracts.ts"
import { toServiceError } from "../../core/errors.ts"
import type { AnyResource } from "../../resource/resource.ts"
import type { Session } from "../../session/session.ts"
import { defineView, type ViewOptions } from "../../view/view.ts"
import { resourceDetailKey, resourceDetailWithKey, resourceTableQuery, shownPaths } from "../../react/keys.ts"
import { includeOf, resolveRelations, type RelationContext } from "../../resource/relations.ts"
import type { NextScreen } from "../screen.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: a service of any resource, as `AnyResource` holds one.
export type AnyService = ResourceService<any, any, any, any, any>

export type PrefetchOptions = {
  session?: Session | undefined
  /** The service that answers on the server, when the resource's own calls the backend over HTTP. */
  service?: AnyService | undefined
  /** Services that answer on the server for the related resources too, by key; their own otherwise. */
  services?: Readonly<Record<string, AnyService>> | undefined
  /** The page's query string: `?status=blocked&page=2`. */
  search?: string
  /** The view options the client screen uses (scopes, base filter, page size), so both ask for the same page. */
  view?: ViewOptions<unknown> | undefined
}

export type PrefetchResult = {
  /** The record of a detail or edit screen. */
  row?: unknown
  /** True when the record doesn't exist: the service answered `ServiceErrorKind.notFound`. */
  notFound: boolean
}

function allowed(resource: AnyResource, action: ResourceAction, session: Session | undefined) {
  return resource.check(action, undefined, session) === true
}

function relationsOn(client: QueryClient, options: PrefetchOptions, signal: AbortSignal): RelationContext {
  const { session } = options
  return {
    signal,
    session,
    known: (target, id) => client.getQueryData(resourceDetailKey(target, id)),
    seed: (target, record) => client.setQueryData(resourceDetailKey(target, target.idKey(target.idOf(record))), record),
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
  const table = resourceTableQuery(resource, view, options.fixed ?? {}, paths)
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
          queryFn: ({ signal }) => count.call(service, table.query.filter, { signal, session }),
        })
      : undefined,
  ])
}

/**
 * Fetches a screen's first queries into `client` under the keys the blocks read: a list's first page with its
 * relations, or a record with its relations and its `hasMany` tab's first page. A failed list stays out for the
 * client to show; a missing record is `notFound`; a screen the session may not see fetches nothing.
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
      queryKey: resourceDetailKey(resource, resource.idKey(id)),
      queryFn: ({ signal }): Promise<unknown> => service.get(id, { signal, session }),
      staleTime: resource.staleTime,
    })
    const paths = shownPaths(resource)
    const include = includeOf(resource.relations, paths)
    if (include.length > 0 && screen.screen === ResourceScreen.detail)
      await client.prefetchQuery({
        queryKey: resourceDetailWithKey(resource, resource.idKey(id), include),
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
