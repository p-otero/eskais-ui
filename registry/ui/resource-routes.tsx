"use client"

import {
  isRefusal,
  NavMatch,
  RelationKind,
  ResourceFormMode,
  ResourceScreen,
  type AnyResource,
  type AnyResourceScreens,
  type Nav,
  type NavItem,
  type NavPageProps,
  type NavRouteBuilder,
} from "@eskais/app-sdk"
import { resourceDetailKey, useDataLayer, useResourceLayer } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"
import { createRoute, useLocation, useParams, type AnyRoute } from "@tanstack/react-router"

import { isRecord } from "@/lib/narrow"

import { NavForbidden } from "@/components/ui/nav-screen"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { LazyResourceForm } from "@/components/ui/resource-form-lazy"
import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceOwnScreen } from "@/components/ui/resource-screen"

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
    <ResourceOwnScreen resource={resource} screens={screens ?? resource.screens} screen={ResourceScreen.list}>
      <ResourcePage resource={resource} form={ResourceFormMode.page} />
    </ResourceOwnScreen>
  )
}

function CreateScreen({ resource: resourceProp, screens }: ScreenProps) {
  const { labels, router, resource } = useResourceLayer(resourceProp)
  const toList = () => router?.navigate(resource.paths.list())
  return (
    <ResourceOwnScreen resource={resource} screens={screens ?? resource.screens} screen={ResourceScreen.create}>
      <PageLayout
        header={
          <PageHeader title={resource.createLabel ?? labels.create(resource.label(1))} eyebrow={resource.label(2)} />
        }
      >
        <LazyResourceForm resource={resource} onSaved={toList} onCancel={toList} />
      </PageLayout>
    </ResourceOwnScreen>
  )
}

function DetailScreen({ resource, screens }: ScreenProps) {
  const id: unknown = resource.parseId(useId())
  return (
    <ResourceOwnScreen resource={resource} screens={screens ?? resource.screens} screen={ResourceScreen.detail} id={id}>
      <PageLayout>
        <ResourceDetail resource={resource} id={id} />
      </PageLayout>
    </ResourceOwnScreen>
  )
}

function EditScreen({ resource, screens }: ScreenProps) {
  const { router } = useDataLayer()
  const id: unknown = resource.parseId(useId())
  return (
    <ResourceOwnScreen resource={resource} screens={screens ?? resource.screens} screen={ResourceScreen.edit} id={id}>
      <PageLayout>
        <LazyResourceForm
          resource={resource}
          id={id}
          onSaved={() => router?.navigate(resource.paths.detail(id))}
          onCancel={() => router?.navigate(resource.paths.detail(id))}
        />
      </PageLayout>
    </ResourceOwnScreen>
  )
}

function ItemPage({ nav, item }: { nav: Nav<AnyRoute>; item: NavItem }) {
  const { pathname } = useLocation()
  const { session, labels } = useDataLayer()
  const allowed = nav.check(item, { session, notAllowed: labels.notAllowed })
  if (isRefusal(allowed)) return <NavForbidden reason={allowed.reason} />
  const Own = item.screen
  return isScreen<NavPageProps>(Own) ? <Own item={item} pathname={pathname} /> : null
}

function preload(resource: AnyResource, client: QueryClient | undefined) {
  if (!client) return {}
  return {
    loader: ({ params }: { params: Record<string, string> }) => {
      const id: unknown = resource.parseId(params.id ?? "")
      return client.query<unknown>({
        queryKey: resourceDetailKey(resource, resource.idKey(id)),
        queryFn: ({ signal }) => resource.service.get(id, { signal }),
        staleTime: "static",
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
