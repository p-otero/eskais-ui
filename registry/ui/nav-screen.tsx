"use client"

import { ResourceFormMode, ResourceScreen, isRefusal, type AnyResource, type Nav } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { Fragment, useCallback, useSyncExternalStore, type ReactNode } from "react"

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { isScreen } from "@/components/ui/resource-kit"
import { ResourcePage } from "@/components/ui/resource-page"

type NavScreenProps<Route> = {
  nav: Nav<Route>
  /** Where create and edit happen. Default `ResourceFormMode.page`: `/customers/new` and `/customers/7/edit`. */
  form?: ResourceFormMode | false
  /** What shows on a path no resource of the manifest has; `NavNotFound` by default. */
  fallback?: ReactNode
  /** What shows on a path the session may not open; `NavForbidden` with the reason by default. */
  forbidden?: (reason: string) => ReactNode
  /**
   * A resource's list screen of your own, by its key, over the block's: `{ customers: <CustomersList /> }`, a
   * `ResourcePage` with an importer or more export formats. Unlike the resource's `routes.list`, it keeps the
   * resource's module from importing the screen.
   */
  lists?: Readonly<Record<string, ReactNode>>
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
  const { labels } = useDataLayer()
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
  const labels = useLabels(resource)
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
  const { session, labels } = useDataLayer()
  const current = useRouterPath(nav)
  const allowed = nav.checkPath(given ?? current, { session, notAllowed: labels.notAllowed })
  if (!isRefusal(allowed)) return children
  return forbidden ? (
    forbidden(allowed.reason)
  ) : (
    <NavForbidden reason={allowed.reason} {...(headingLevel === undefined ? {} : { headingLevel })} />
  )
}

/**
 * The current path's screen from the manifest: a resource's list, `new`, record or `edit` (nested under the parent for
 * a `scope`), or its `routes`' own screen, for one catch-all route (Next.js `app/[[...path]]/page.tsx`). A screen the
 * session may not open shows `NavForbidden`, and a path no resource has `NavNotFound`.
 */
function NavScreen<Route>({ nav, form = ResourceFormMode.page, fallback, forbidden, lists }: NavScreenProps<Route>) {
  const { session, labels } = useDataLayer()
  const pathname = useRouterPath(nav)
  const found = nav.resources().find((entry) => entry.match(pathname) !== undefined)
  const match = found?.match(pathname)
  if (!found || !match) return fallback === undefined ? <NavNotFound /> : fallback
  const scope = found.scope
  const resource = scope && match.parent !== undefined ? found.at(scope.parent().parseId(match.parent)) : found
  const screenKey = match.parent === undefined ? resource.key : `${resource.key}:${match.parent}`
  const allowed = nav.checkPath(pathname, { session, notAllowed: labels.notAllowed })
  if (isRefusal(allowed)) return forbidden ? forbidden(allowed.reason) : <NavForbidden reason={allowed.reason} />
  const ownList = lists?.[resource.key]
  if (match.screen === ResourceScreen.list && ownList !== undefined)
    return <Fragment key={screenKey}>{ownList}</Fragment>
  const OwnList = resource.screens.list
  if (match.screen === ResourceScreen.list && isScreen<Record<never, never>>(OwnList))
    return <OwnList key={screenKey} />
  return <ResourcePage key={screenKey} resource={resource} form={form} />
}

export { NavForbidden, NavGuard, NavNotFound, NavScreen }
export type { NavForbiddenProps, NavGuardProps, NavNotFoundProps, NavScreenProps }
