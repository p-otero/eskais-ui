"use client"

import {
  isNavCount,
  resolveText,
  type Locale,
  type Nav,
  type NavBadge,
  type NavCount,
  type NavItem,
} from "@eskais/app-sdk"
import { useDataLayer, useDocumentTitle, useNav, useResourceCount } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, type ComponentProps, type ComponentType, type ReactNode } from "react"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavCommandGroups, NavShortcuts, useNavCommand } from "@/components/ui/nav-command"
import { navAgent, type NavHandle, type NavPage } from "@/components/ui/nav-primitive"
import type { AnyAction } from "@/components/ui/resource-actions"
import { reasonOf } from "@/components/ui/resource-kit"
import { Shell } from "@/components/ui/shell"
import type { ShellRoute, ShellRouteGroup } from "@/components/ui/shell-routes"

const { Root: NavRoot } = createParts(navAgent, { root: "span" })

const noCommands: readonly AnyAction[] = []
const favoritesGroup = "$favorites"
const favoritePrefix = "favorite:"

function isIcon(value: unknown): value is ComponentType<{ className?: string }> {
  return typeof value === "function" || (typeof value === "object" && value !== null && "$$typeof" in value)
}

function formatCount(value: number | undefined, locale: string | undefined) {
  return value === undefined || value === 0 ? null : new Intl.NumberFormat(locale).format(value)
}

function ResourceCountBadge({ badge, locale }: { badge: NavCount; locale: string | undefined }) {
  const { count } = useResourceCount(badge.resource, badge.filter, { refetchInterval: badge.refresh })
  return formatCount(count, locale)
}

function OwnCountBadge({
  count,
  refresh,
  locale,
}: {
  count: () => Promise<number>
  refresh?: number | undefined
  locale: string | undefined
}) {
  const { data } = useQuery({
    queryKey: ["app-sdk", "nav-badge", count],
    queryFn: () => count(),
    ...(refresh === undefined ? {} : { refetchInterval: refresh }),
  })
  return formatCount(data, locale)
}

function CountBadge({ badge, locale }: { badge: NavBadge; locale: string | undefined }) {
  if (typeof badge === "string" || typeof badge === "number") return badge
  if (isNavCount(badge)) return <ResourceCountBadge badge={badge} locale={locale} />
  return <OwnCountBadge count={badge.count} refresh={badge.refresh} locale={locale} />
}

function pagesOf(items: readonly NavItem[], i18n: Locale | undefined): NavPage[] {
  return items.map((item) => ({
    id: item.id,
    label: resolveText(item.label, i18n),
    to: item.to,
    ...(item.children ? { children: pagesOf(item.children, i18n) } : {}),
  }))
}

type NavShellProps<Route> = Omit<
  ComponentProps<typeof Shell>,
  "routes" | "groups" | "currentHref" | "onNavigate" | "commandGroups" | "onCommand"
> & {
  nav: Nav<Route>
  actions?: ReactNode
  commands?: readonly AnyAction[]
  account?: ReactNode
  /** Sets `document.title` from the trail. `false` where the framework titles pages, as Next.js metadata does. */
  documentTitle?: boolean
}

/**
 * The app's frame from the navigation manifest: `Shell` with the sidebar's groups, the bottom bar, favourites first,
 * live counts beside items, `document.title`, and the palette's favourites, recents and actions. Agents `navigate`,
 * `pin` and `unpin` by id and read `pages`, through the "Pages" group.
 */
function NavShell<Route>({
  nav,
  actions,
  commands = noCommands,
  account,
  labels,
  documentTitle = true,
  children,
  ...shell
}: NavShellProps<Route>) {
  const { labels: text, locale, i18n } = useDataLayer()
  const state = useNav(nav)
  useDocumentTitle(nav, state.location.pathname, documentTitle)
  const command = useNavCommand(nav, commands)
  const groups: ShellRouteGroup[] = []
  const routes: ShellRoute[] = []
  const favorites = state.snapshot.favorites.flatMap((id) => {
    const item = state.items.find((entry) => entry.id === id)
    return item ? [item] : []
  })
  const route = (item: NavItem, group: string, id?: string): ShellRoute => ({
    id: id ?? item.id,
    label: resolveText(item.label, i18n),
    href: nav.router.href(item.to),
    group,
    ...(isIcon(item.icon) ? { icon: item.icon } : {}),
    ...(item.mobile === undefined ? {} : { mobile: item.mobile }),
    ...(item.keywords ? { keywords: item.keywords } : {}),
    ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
    ...(item.placements ? { placements: item.placements.filter(isPlacement) } : {}),
    ...(item.badge === undefined ? {} : { badge: <CountBadge badge={item.badge} locale={locale} /> }),
  })
  if (favorites.length > 0) {
    groups.push({ id: favoritesGroup, label: text.favorites })
    for (const item of favorites)
      routes.push({ ...route(item, favoritesGroup, `${favoritePrefix}${item.id}`), placements: ["sidebar"] })
  }
  for (const group of nav.visibleGroups()) {
    groups.push({
      id: group.group,
      label: resolveText(group.label, i18n) ?? "",
      ...(group.collapsible === true
        ? {
            collapsible: true,
            open: !state.snapshot.collapsed.includes(group.group),
            onOpenChange: (open: boolean) => nav.setCollapsed(group.group, !open),
          }
        : {}),
    })
    for (const item of group.items) routes.push(route(item, group.group))
  }
  const current = state.current?.id
  const handle = useMemo<NavHandle>(
    () => ({
      navigate(id) {
        const why = reasonOf(nav.checkNavigate(id))
        if (why === undefined) nav.navigate(id)
        return why
      },
      pin: (id) => reasonOf(nav.pin(id)),
      unpin: (id) => reasonOf(nav.unpin(id)),
      pages: () => nav.visibleGroups().flatMap((group) => pagesOf(group.items, i18n)),
    }),
    [nav, i18n],
  )
  return (
    <Shell
      {...shell}
      routes={routes}
      groups={groups}
      currentHref={(_href, entry) => entry.id === current || entry.id === `${favoritePrefix}${current ?? ""}`}
      onNavigate={(_href, entry) =>
        nav.navigate(entry.id.startsWith(favoritePrefix) ? entry.id.slice(favoritePrefix.length) : entry.id)
      }
      commandGroups={<NavCommandGroups nav={nav} actions={commands} pages={false} />}
      onCommand={(value) => command.run(value)}
      actions={
        <>
          {actions}
          {account}
        </>
      }
      labels={{ goTo: text.goTo, ...labels }}
    >
      <NavRoot handle={handle} aria-label={text.pages} data-slot="nav-agent" className="sr-only" />
      {children}
      {command.dialogs}
      <NavDialogs />
      <NavShortcuts nav={nav} actions={commands} run={command.run} />
    </Shell>
  )
}

const placements = ["sidebar", "mobile", "more", "palette"] as const

function isPlacement(value: string): value is (typeof placements)[number] {
  return placements.some((placement) => placement === value)
}

export { NavShell }
export type { NavShellProps }
