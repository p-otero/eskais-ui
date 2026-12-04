"use client"

import { ResourceFormMode, ResourceScreen, type Nav } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useSyncExternalStore, type ReactNode } from "react"

import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"

type NavScreenProps<Route> = {
  nav: Nav<Route>
  /** Where create and edit happen. Default `ResourceFormMode.page`: `/customers/new` and `/customers/7/edit`. */
  form?: ResourceFormMode | false
  /** What shows on a path no resource of the manifest has. */
  fallback?: ReactNode
}

/**
 * The screen of the current path from the manifest: the resource whose paths hold it, as its list, `new`, a record's
 * page or its `edit`, or the screen its `routes` puts there instead. It reads the `DataLayer`'s router, so it serves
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
  const OwnList = resource.screens.list
  if (match.screen === ResourceScreen.list && isScreen<Record<never, never>>(OwnList))
    return <OwnList key={resource.key} />
  return <ResourcePage key={resource.key} resource={resource} form={form} />
}

export { NavScreen }
export type { NavScreenProps }
