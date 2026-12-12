"use client"

import {
  isCommand,
  isNavCount,
  queryRoot,
  refusalReason,
  resolveText,
  sessionScope,
  type Command,
  type Locale,
  type Nav,
  type NavBadge,
  type NavCount,
  type NavItem,
  type Search,
} from "@eskais/app-sdk"
import { useDataLayer, useDocumentTitle, useNav, useResourceCount } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavCommandGroups, NavShortcuts, useNavCommand } from "@/components/ui/nav-command"
import { navAgent, type NavHandle, type NavPage } from "@/components/ui/nav-primitive"
import type { AnyAction } from "@/components/ui/resource-actions"
import { isIcon } from "@/components/ui/resource-kit"
import { Shell } from "@/components/ui/shell"
import type { ShellRoute, ShellRouteGroup } from "@/components/ui/shell-routes"

const { Root: NavRoot } = createParts(navAgent, { root: "span" })

const noCommands: readonly (AnyAction | Command)[] = []
const isOwnAction = (entry: AnyAction | Command): entry is AnyAction => !isCommand(entry)
const favoritesGroup = "$favorites"
const favoritePrefix = "favorite:"

function formatCount(value: number | undefined, locale: string | undefined) {
  return value === undefined || value === 0 ? null : new Intl.NumberFormat(locale).format(value)
}

function ResourceCountBadge({ badge, locale }: { badge: NavCount; locale: string | undefined }) {
  const { count } = useResourceCount(badge.resource, badge.filter, { refresh: { interval: badge.refresh ?? false } })
  return formatCount(count, locale)
}

function OwnCountBadge({
  id,
  count,
  refresh,
  locale,
}: {
  id: string
  count: () => Promise<number>
  refresh?: number | undefined
  locale: string | undefined
}) {
  const { session } = useDataLayer()
  const { data } = useQuery({
    queryKey: [queryRoot, "nav-badge", id, sessionScope(session)],
    queryFn: () => count(),
    ...(refresh === undefined ? {} : { refetchInterval: refresh }),
  })
  return formatCount(data, locale)
}

function CountBadge({ id, badge, locale }: { id: string; badge: NavBadge; locale: string | undefined }) {
  if (typeof badge === "string" || typeof badge === "number") return badge
  if (isNavCount(badge)) return <ResourceCountBadge badge={badge} locale={locale} />
  return <OwnCountBadge id={id} count={badge.count} refresh={badge.refresh} locale={locale} />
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
  "routes" | "groups" | "currentHref" | "onNavigate" | "commandGroups" | "onCommand" | "searchQuery" | "searchStatus"
> & {
  nav: Nav<Route>
  actions?: ReactNode
  /** The palette's global actions (`defineAction` with no target) and app commands (`defineCommand`). */
  commands?: readonly (AnyAction | Command)[]
  /** `defineSearch`: the palette also finds its records as you type. */
  search?: Search
  account?: ReactNode
  /** Sets `document.title` from the trail. `false` where the framework titles pages, as Next.js metadata does. */
  documentTitle?: boolean
}

/**
 * The app's `Shell` from the navigation manifest. Agents `navigate`, `pin` and `unpin` by id and read `pages`,
 * through the "Pages" group.
 */
function NavShell<Route>({
  nav,
  actions,
  commands: given = noCommands,
  search,
  account,
  labels,
  documentTitle = true,
  onSearchQueryChange,
  children,
  ...shell
}: NavShellProps<Route>) {
  const { labels: text, localeCode: locale, i18n } = useDataLayer()
  const state = useNav(nav)
  useDocumentTitle(nav, state.location.pathname, { enabled: documentTitle })
  const [query, setQuery] = useState("")
  const [ownActions, ownCommands] = useMemo(() => [given.filter(isOwnAction), given.filter(isCommand)], [given])
  const command = useNavCommand(nav, ownActions, { commands: ownCommands, search, query })
  const groups: ShellRouteGroup[] = []
  const routes: ShellRoute[] = []
  const favorites = state.favorites.flatMap((id) => {
    const item = state.items.find((entry) => entry.id === id)
    return item ? [item] : []
  })
  const route = (item: NavItem, group: string, id?: string): ShellRoute => ({
    id: id ?? item.id,
    label: resolveText(item.label, i18n),
    ...(item.shortLabel === undefined ? {} : { shortLabel: resolveText(item.shortLabel, i18n) }),
    href: state.router.href(item.to),
    group,
    ...(isIcon(item.icon) ? { icon: item.icon } : {}),
    ...(item.mobile === undefined ? {} : { mobile: item.mobile }),
    ...(item.keywords ? { keywords: item.keywords } : {}),
    ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
    ...(item.placements ? { placements: item.placements.filter(isPlacement) } : {}),
    ...(item.badge === undefined ? {} : { badge: <CountBadge id={item.id} badge={item.badge} locale={locale} /> }),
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
            open: !state.collapsed.includes(group.group),
            onOpenChange: (open: boolean) => {
              nav.setCollapsed(group.group, !open)
            },
          }
        : {}),
    })
    for (const item of group.items) routes.push(route(item, group.group))
  }
  const current = state.current?.id
  const handle = useMemo<NavHandle>(
    () => ({
      refusal: text.refusal,
      navigate: (id) => refusalReason(nav.navigate(id)),
      pin: (id) => refusalReason(nav.pin(id)),
      unpin: (id) => refusalReason(nav.unpin(id)),
      pages: () => nav.visibleGroups().flatMap((group) => pagesOf(group.items, i18n)),
    }),
    [nav, i18n, text.refusal],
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
      commandGroups={
        <NavCommandGroups
          nav={nav}
          actions={ownActions}
          commands={ownCommands}
          results={command.searched.results}
          query={query}
          pages={false}
        />
      }
      onSearchQueryChange={(next, details) => {
        setQuery(next)
        onSearchQueryChange?.(next, details)
      }}
      searchStatus={search === undefined ? undefined : { status: command.status, text: command.statusText }}
      onCommand={(value, details) => command.run(value, details)}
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
      <NavShortcuts nav={nav} actions={ownActions} commands={ownCommands} run={command.run} />
    </Shell>
  )
}

const placements = ["sidebar", "mobile", "more", "palette"] as const

function isPlacement(value: string): value is (typeof placements)[number] {
  return placements.some((placement) => placement === value)
}

export { NavShell }
export type { NavShellProps }
