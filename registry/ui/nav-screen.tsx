"use client"

import { ResourceFormMode, ResourceScreen, type Nav } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useSyncExternalStore, type ComponentType, type ReactNode } from "react"

import { ResourcePage } from "@/components/ui/resource-page"

type NavScreenProps<Route> = {
  nav: Nav<Route>
  /** Where create and edit happen. Default `ResourceFormMode.page`: `/customers/new` and `/customers/7/edit`. */
  form?: ResourceFormMode | false
  /** What shows on a path no resource of the manifest has. */
  fallback?: ReactNode
}

function isDetailComponent(value: unknown): value is ComponentType<{ id: unknown }> {
  return typeof value === "function"
}

/**
 * The screen of the current path from the manifest: the resource whose paths hold it, as its list, `new`, a record's
 * page (the resource's `routes.detail` when it has one) or its `edit`. It reads the `DataLayer`'s router, so it serves
 * one catch-all route for every resource (Next.js `app/[[...path]]/page.tsx`, a history or hash router).
 */
function NavScreen<Route>({ nav, form = ResourceFormMode.page, fallback = null }: NavScreenProps<Route>) {
  const router = useDataLayer().router ?? nav.router
  const pathname = useSyncExternalStore(
    router.subscribe,
    () => router.location().pathname,
    () => router.location().pathname,
  )
  const resource = nav.resources().find((entry) => entry.match(pathname) !== undefined)
  const match = resource?.match(pathname)
  if (!resource || !match) return fallback
  const Own = resource.options.routes?.detail
  if (match.screen === ResourceScreen.detail && match.id !== undefined && isDetailComponent(Own))
    return <Own key={match.id} id={resource.parseId(match.id)} />
  return <ResourcePage key={resource.key} resource={resource} form={form} />
}

export { NavScreen }
export type { NavScreenProps }
