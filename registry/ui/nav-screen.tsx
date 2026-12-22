"use client"

import { DecisionKind, ResourceFormMode, type AnyResource, type Nav, type NavPageProps } from "@eskais/app-sdk"
import { dataLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { useCallback, useSyncExternalStore, type ReactNode } from "react"

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceOwnScreen } from "@/components/ui/resource-own-screen"

type NavScreenProps<Route> = {
  nav: Nav<Route>
  /** Where create and edit happen. Default `ResourceFormMode.page`: `/customers/new` and `/customers/7/edit`. */
  form?: ResourceFormMode | false
  /** What shows on a path the manifest doesn't have; `NavNotFound` by default. */
  fallback?: ReactNode
  /** What shows on a path the session may not open; `NavForbidden` with the reason by default. */
  forbidden?: (reason: string) => ReactNode
}

type NavForbiddenProps = {
  /** The heading: the catalog's `forbiddenPage` by default. */
  title?: ReactNode
  /** Why, from the permissions: the rule's reason, or the catalog's "not allowed". */
  reason?: ReactNode
  /** 1 by default, where it stands for the page; 2 under a page header of its own. */
  headingLevel?: 1 | 2
  className?: string
}

/** The page a route guard shows instead of a screen the session may not open, in the `DataLayer`'s language. */
function NavForbidden({ title, reason, headingLevel = 1, className }: NavForbiddenProps) {
  const labels = useLabels(dataLabelsOf)
  const heading = title ?? labels.forbiddenPage
  return (
    <Empty size="page" data-slot="nav-forbidden" className={className}>
      <EmptyHeader>
        <EmptyTitle
          render={(props) => (headingLevel === 1 ? <h1 {...props}>{heading}</h1> : <h2 {...props}>{heading}</h2>)}
        />
        {reason === undefined || reason === null || reason === "" ? null : (
          <EmptyDescription>{reason}</EmptyDescription>
        )}
      </EmptyHeader>
    </Empty>
  )
}

type NavNotFoundProps = {
  /**
   * A record's page (a Next.js `tasks/[id]/not-found.tsx`): the heading is the catalog's `notFound` for it, "This task
   * doesn't exist.", or its own `resources.<key>.notFound`.
   */
  resource?: AnyResource
  /** The heading over the catalog's: "Task not found.". */
  title?: ReactNode
  /** A sentence under it, like where to go instead. */
  description?: ReactNode
  /** 1 by default, where it stands for the page; 2 under a page header of its own. */
  headingLevel?: 1 | 2
  className?: string
}

/**
 * The page of a path no screen has, in the `DataLayer`'s language: `NavScreen`'s fallback, and the body of a Next.js
 * `not-found.tsx` inside the app's shell.
 */
function NavNotFound({ resource, title, description, headingLevel = 1, className }: NavNotFoundProps) {
  const { locale } = useDataLayer()
  const labels = useLabels(dataLabelsOf, resource)
  const heading = title ?? (resource ? labels.notFound(resource.in(locale).label(1)) : labels.notFoundPage)
  return (
    <Empty size="page" data-slot="nav-not-found" className={className}>
      <EmptyHeader>
        <EmptyTitle
          render={(props) => (headingLevel === 1 ? <h1 {...props}>{heading}</h1> : <h2 {...props}>{heading}</h2>)}
        />
        {description === undefined || description === null ? null : <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

function useRouterPath<Route>(nav: Nav<Route>) {
  const router = useDataLayer().router ?? nav.router
  const subscribe = useCallback((listener: () => void) => router.subscribe(listener), [router])
  return useSyncExternalStore(
    subscribe,
    () => router.location().pathname,
    () => router.location().pathname,
  )
}

type NavGuardProps<Route> = {
  nav: Nav<Route>
  /** The path to guard; the router's by default. */
  pathname?: string
  forbidden?: (reason: string) => ReactNode
  /** The forbidden page's heading level: 2 under the page's own header. */
  headingLevel?: 1 | 2
  children: ReactNode
}

/**
 * A route guard for a page of your own (`/settings`): its children when the `DataLayer`'s session may open the path
 * (its nav item's `can`, or the resource screen's use), `NavForbidden` with the reason otherwise.
 */
function NavGuard<Route>({ nav, pathname: given, forbidden, headingLevel, children }: NavGuardProps<Route>) {
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const current = useRouterPath(nav)
  const allowed = nav.checkPath(given ?? current, { session, notAllowed: labels.notAllowed })
  if (allowed.kind === DecisionKind.allowed) return children
  return forbidden ? (
    forbidden(allowed.reason)
  ) : (
    <NavForbidden reason={allowed.reason} {...(headingLevel === undefined ? {} : { headingLevel })} />
  )
}

/**
 * The current path's screen from the manifest, for one catch-all route (Next.js `app/[[...path]]/page.tsx`): a
 * resource's list, `new`, record or `edit` (nested under the parent for a `scope`), or the app's own component for it
 * (the nav item's `screens`, the resource's `routes`), and the `screen` of an item that has no resource. A page the
 * session may not open shows `NavForbidden`, and a path the manifest doesn't have `NavNotFound`.
 */
function NavScreen<Route>({ nav, form = ResourceFormMode.page, fallback, forbidden }: NavScreenProps<Route>) {
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const pathname = useRouterPath(nav)
  const place = nav.placeAt(pathname)
  if (!place) return fallback === undefined ? <NavNotFound /> : fallback
  const allowed = nav.checkPath(pathname, { session, notAllowed: labels.notAllowed })
  if (allowed.kind !== DecisionKind.allowed)
    return forbidden ? forbidden(allowed.reason) : <NavForbidden reason={allowed.reason} />
  if (place.resource === undefined) {
    const Page = place.item.screen
    return isScreen<NavPageProps>(Page) ? <Page key={place.item.id} item={place.item} pathname={pathname} /> : null
  }
  const { resource, screen, id } = place
  const screenKey = resource.parent === undefined ? resource.key : `${resource.key}:${String(resource.parent.id)}`
  return (
    <ResourceOwnScreen key={screenKey} resource={resource} screen={screen} id={id} screens={nav.screensOf(resource)}>
      <ResourcePage resource={resource} form={form} />
    </ResourceOwnScreen>
  )
}

export { NavForbidden, NavGuard, NavNotFound, NavScreen }
export type { NavForbiddenProps, NavGuardProps, NavNotFoundProps, NavScreenProps }
