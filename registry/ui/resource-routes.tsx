"use client"

import {
  DecisionKind,
  ResourceFormMode,
  type AnyResource,
  type AnyResourceScreens,
  type Nav,
  type NavItem,
  type NavPageProps,
  type NavRouteBuilder,
} from "@eskais/app-sdk"
import { NavMatch } from "@eskais/app-sdk"
import { RelationKind } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { ScreenKind, sessionScope, SessionStatus } from "@eskais/app-sdk"
import { activeSessionOf, resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"
import { createRoute, useLocation, useParams, type AnyRoute } from "@tanstack/react-router"

import { isRecord } from "@/lib/narrow"

import { NavForbidden } from "@/components/ui/nav-screen"
import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceOwnScreen } from "@/components/ui/resource-own-screen"
import { ResourceScreen } from "@/components/ui/resource-screen"

type ResourceRouteOptions = {
  client?: QueryClient
  /** Components of the app's own in place of the resource's screens; its `routes`' by default. */
  screens?: AnyResourceScreens
}

type ScreenProps = { resource: AnyResource; screens: AnyResourceScreens | undefined }

function useId(): string {
  const params: unknown = useParams({ strict: false })
  return isRecord(params) && typeof params.id === "string" ? params.id : ""
}

function ListScreen({ resource, screens }: ScreenProps) {
  return (
    <ResourceOwnScreen resource={resource} screens={screens ?? resource.screens} screen={ScreenKind.list}>
      <ResourcePage resource={resource} form={ResourceFormMode.page} />
    </ResourceOwnScreen>
  )
}

function CreateScreen({ resource, screens }: ScreenProps) {
  return <ResourceScreen resource={resource} screens={screens ?? resource.screens} screen={ScreenKind.create} />
}

function DetailScreen({ resource, screens }: ScreenProps) {
  const id: unknown = resource.parseId(useId())
  return <ResourceScreen resource={resource} screens={screens ?? resource.screens} screen={ScreenKind.detail} id={id} />
}

function EditScreen({ resource, screens }: ScreenProps) {
  const id: unknown = resource.parseId(useId())
  return <ResourceScreen resource={resource} screens={screens ?? resource.screens} screen={ScreenKind.edit} id={id} />
}

function ItemPage({ nav, item }: { nav: Nav<AnyRoute>; item: NavItem }) {
  const { pathname } = useLocation()
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const allowed = nav.check(item, { session, notAllowed: labels.notAllowed })
  if (allowed.kind !== DecisionKind.allowed) return <NavForbidden reason={allowed.reason} />
  const Own = item.screen
  return isScreen<NavPageProps>(Own) ? <Own item={item} pathname={pathname} /> : null
}

function preload(resource: AnyResource, client: QueryClient | undefined) {
  if (!client) return {}
  return {
    loader: ({ params }: { params: Record<string, string> }) => {
      const session = activeSessionOf(client)
      // Spec: before the `DataLayer` knows who reads, the screen reads the record itself, as the person.
      if (session === undefined || session.status === SessionStatus.loading) return undefined
      const id: unknown = resource.parseId(params.id ?? "")
      return client.query<unknown>({
        queryKey: resourceDetailKey(resource, resource.idKey(id), sessionScope(session)),
        queryFn: ({ signal }) => resource.service.get(id, { signal, session }),
        staleTime: resource.staleTime,
      })
    },
  }
}

/**
 * The options of a file route for one of a resource's screens, for TanStack Router's file-based routes:
 * `export const Route = createFileRoute("/customers/$id/edit")(resourceRoute.edit(customers))`.
 */
const resourceRoute = {
  list: (resource: AnyResource, { screens }: ResourceRouteOptions = {}) => ({
    component: () => <ListScreen resource={resource} screens={screens} />,
  }),
  create: (resource: AnyResource, { screens }: ResourceRouteOptions = {}) => ({
    component: () => <CreateScreen resource={resource} screens={screens} />,
  }),
  detail: (resource: AnyResource, { client, screens }: ResourceRouteOptions = {}) => ({
    component: () => <DetailScreen resource={resource} screens={screens} />,
    ...preload(resource, client),
  }),
  edit: (resource: AnyResource, { client, screens }: ResourceRouteOptions = {}) => ({
    component: () => <EditScreen resource={resource} screens={screens} />,
    ...preload(resource, client),
  }),
}

/**
 * A resource's code-based routes under `parent`, with real paths: `/customers`, `/customers/new`,
 * `/customers/$id` and `/customers/$id/edit` (the segments come from the resource's `routes`), and a record's tab
 * for each `hasMany` it shows as one, `/customers/$id/orders`.
 */
function resourceRoutes(resource: AnyResource, options: ResourceRouteOptions & { parent: AnyRoute }): AnyRoute[] {
  const { base, create, edit } = resource.routes
  const getParentRoute = () => options.parent
  return [
    createRoute({ getParentRoute, path: `/${base}`, ...resourceRoute.list(resource, options) }),
    createRoute({ getParentRoute, path: `/${base}/${create}`, ...resourceRoute.create(resource, options) }),
    createRoute({ getParentRoute, path: `/${base}/$id`, ...resourceRoute.detail(resource, options) }),
    createRoute({ getParentRoute, path: `/${base}/$id/${edit}`, ...resourceRoute.edit(resource, options) }),
    ...[
      ...resource.detail.tabs.map((tab) => tab.id),
      ...Object.entries(resource.relations).flatMap(([name, relation]) =>
        relation.kind === RelationKind.hasMany ? [name] : [],
      ),
    ].map((tab) =>
      createRoute({ getParentRoute, path: `/${base}/$id/${tab}`, ...resourceRoute.detail(resource, options) }),
    ),
  ]
}

function itemRoutes(nav: Nav<AnyRoute>, item: NavItem, parent: AnyRoute): AnyRoute[] {
  if (item.screen === undefined) return []
  const getParentRoute = () => parent
  const component = () => <ItemPage nav={nav} item={item} />
  const [path = item.to] = item.to.split(/[?#]/u)
  const under = item.match !== undefined && item.match !== NavMatch.exact
  return [
    createRoute({ getParentRoute, path, component }),
    ...(under ? [createRoute({ getParentRoute, path: `${path}/$`, component })] : []),
  ]
}

/**
 * The route builder `defineNav` takes, so `nav.routes()` gives every resource and own page of the manifest its routes:
 * `defineNav({ …, routes: tanstackRoutes({ parent: () => rootRoute }) })`, then
 * `rootRoute.addChildren([...nav.routes(), …])`. `parent` is a function, as the root route may come later.
 */
function tanstackRoutes({
  client,
  parent,
}: Pick<ResourceRouteOptions, "client"> & { parent: () => AnyRoute }): NavRouteBuilder<AnyRoute> {
  return (nav: Nav<AnyRoute>) => [
    ...nav.items().flatMap((item) => itemRoutes(nav, item, parent())),
    ...nav.resources().flatMap((resource) =>
      resourceRoutes(resource, {
        ...(client ? { client } : {}),
        screens: nav.screensOf(resource),
        parent: parent(),
      }),
    ),
  ]
}

export { resourceRoute, resourceRoutes, tanstackRoutes }
export type { ResourceRouteOptions }
