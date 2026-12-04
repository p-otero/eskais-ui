"use client"

import { RelationKind, ResourceFormMode, type AnyResource, type Nav, type NavRouteBuilder } from "@eskais/app-sdk"
import { resourceDetailKey, useDataLayer, useResourceLayer } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"
import { createRoute, useParams, type AnyRoute } from "@tanstack/react-router"

import { isRecord } from "@/lib/narrow"

import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"

type ResourceRouteOptions = {
  client?: QueryClient
}

function useId(): string {
  const params: unknown = useParams({ strict: false })
  return isRecord(params) && typeof params.id === "string" ? params.id : ""
}

function ListScreen({ resource }: { resource: AnyResource }) {
  const Own = resource.screens.list
  if (isScreen<Record<never, never>>(Own)) return <Own />
  return <ResourcePage resource={resource} form={ResourceFormMode.page} />
}

function CreateScreen({ resource: resourceProp }: { resource: AnyResource }) {
  const { labels, router, resource } = useResourceLayer(resourceProp)
  const Own = resource.screens.create
  if (isScreen<Record<never, never>>(Own)) return <Own />
  const toList = () => router?.navigate(resource.paths.list())
  return (
    <PageLayout
      header={
        <PageHeader title={resource.createLabel ?? labels.create(resource.label(1))} eyebrow={resource.label(2)} />
      }
    >
      <ResourceForm resource={resource} onSaved={toList} onCancel={toList} />
    </PageLayout>
  )
}

function DetailScreen({ resource }: { resource: AnyResource }) {
  const id: unknown = resource.parseId(useId())
  const Own = resource.screens.detail
  if (isScreen<{ id: unknown }>(Own)) return <Own id={id} />
  return (
    <PageLayout>
      <ResourceDetail resource={resource} id={id} />
    </PageLayout>
  )
}

function EditScreen({ resource }: { resource: AnyResource }) {
  const { router } = useDataLayer()
  const id: unknown = resource.parseId(useId())
  const Own = resource.screens.edit
  if (isScreen<{ id: unknown }>(Own)) return <Own id={id} />
  return (
    <PageLayout>
      <ResourceForm
        resource={resource}
        id={id}
        onSaved={() => router?.navigate(resource.paths.detail(id))}
        onCancel={() => router?.navigate(resource.paths.detail(id))}
      />
    </PageLayout>
  )
}

function preload(resource: AnyResource, client: QueryClient | undefined) {
  if (!client) return {}
  return {
    loader: ({ params }: { params: Record<string, string> }) => {
      const id: unknown = resource.parseId(params.id ?? "")
      return client.ensureQueryData<unknown>({
        queryKey: resourceDetailKey(resource, resource.idKey(id)),
        queryFn: ({ signal }) => resource.service.get(id, { signal }),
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
  list: (resource: AnyResource) => ({ component: () => <ListScreen resource={resource} /> }),
  create: (resource: AnyResource) => ({ component: () => <CreateScreen resource={resource} /> }),
  detail: (resource: AnyResource, options: ResourceRouteOptions = {}) => ({
    component: () => <DetailScreen resource={resource} />,
    ...preload(resource, options.client),
  }),
  edit: (resource: AnyResource, options: ResourceRouteOptions = {}) => ({
    component: () => <EditScreen resource={resource} />,
    ...preload(resource, options.client),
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
    createRoute({ getParentRoute, path: `/${base}`, ...resourceRoute.list(resource) }),
    createRoute({ getParentRoute, path: `/${base}/${create}`, ...resourceRoute.create(resource) }),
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

/**
 * The route builder `defineNav` takes, so `nav.routes()` gives every resource of the manifest its routes:
 * `defineNav({ …, routes: tanstackRoutes({ parent: () => rootRoute }) })`, then
 * `rootRoute.addChildren([...nav.routes(), …])`. `parent` is a function, as the root route may come later.
 */
function tanstackRoutes(options: ResourceRouteOptions & { parent: () => AnyRoute }): NavRouteBuilder<AnyRoute> {
  return (nav: Nav<AnyRoute>) =>
    nav.resources().flatMap((resource) => resourceRoutes(resource, { ...options, parent: options.parent() }))
}

export { resourceRoute, resourceRoutes, tanstackRoutes }
export type { ResourceRouteOptions }
