"use client"

import {
  DecisionKind,
  resolveText,
  type Decision,
  type Locale,
  type Nav,
  type NavBadge,
  type NavCount,
  type NavItem,
} from "@eskais/app-sdk"
import { isCommand, isNavCount, queryRoot, whenKnown } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { sessionScope } from "@eskais/app-sdk"
import { type Command, type Search } from "@eskais/app-sdk/features"
import { useDataLayer, useDocumentTitle, useLabels, useNav, useResourceCount } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import type { NavCommandGroupsProps } from "@/components/ui/nav-command-groups"
import { NavShortcuts, useNavCommand } from "@/components/ui/nav-command-run"
import { navAgent, type NavHandle, type NavPage } from "@/components/ui/nav-primitive"
import type { AnyAction } from "@/components/ui/resource-actions"
import { isIcon } from "@/components/ui/resource-kit"
import { Shell } from "@/components/ui/shell"
import type { ShellRoute, ShellRouteGroup } from "@/components/ui/shell-routes"
import { ShellSearchPartsContext } from "@/components/ui/shell-search"
import { LoadStart, lazyModule, useLazyModule } from "@/components/ui/use-lazy-module"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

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
    queryFn: ({ signal }) => whenKnown(session, signal, count),
    ...(refresh === undefined ? {} : { refetchInterval: refresh }),
  })
  return formatCount(data, locale)
}

function CountBadge({ id, badge, locale }: { id: string; badge: NavBadge; locale: string | undefined }) {
  if (typeof badge === "string" || typeof badge === "number") return badge
  if (isNavCount(badge)) return <ResourceCountBadge badge={badge} locale={locale} />
  return <OwnCountBadge id={id} count={badge.count} refresh={badge.refresh} locale={locale} />
}

function pagesOf(items: readonly NavItem[], locale: Locale | undefined): NavPage[] {
  return items.map((item) => ({
    id: item.id,
    label: resolveText(item.label, locale),
    to: item.to,
    ...(item.children ? { children: pagesOf(item.children, locale) } : {}),
  }))
}

// Perf: the palette's groups draw only inside the open palette, so they load with its list.
const groupsPart = lazyModule(() => import("@/components/ui/nav-command-groups"), { start: LoadStart.idle })
const paletteParts = [groupsPart]

function NavCommandGroups<Route>(props: NavCommandGroupsProps<Route>) {
  const loaded = useLazyModule(groupsPart, { inHtml: false })
  return loaded ? <loaded.NavCommandGroups {...props} /> : null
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
  const { localeCode, locale } = useDataLayer()
  const text = useLabels(dataLabelsOf)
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
    label: resolveText(item.label, locale),
    ...(item.shortLabel === undefined ? {} : { shortLabel: resolveText(item.shortLabel, locale) }),
    href: state.router.href(item.to),
    group,
    ...(isIcon(item.icon) ? { icon: item.icon } : {}),
    ...(item.mobile === undefined ? {} : { mobile: item.mobile }),
    ...(item.keywords ? { keywords: item.keywords } : {}),
    ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
    ...(item.placements ? { placements: item.placements.filter(isPlacement) } : {}),
    ...(item.badge === undefined ? {} : { badge: <CountBadge id={item.id} badge={item.badge} locale={localeCode} /> }),
  })
  if (favorites.length > 0) {
    groups.push({ id: favoritesGroup, label: text.favorites })
    for (const item of favorites)
      routes.push({ ...route(item, favoritesGroup, `${favoritePrefix}${item.id}`), placements: ["sidebar"] })
  }
  for (const group of nav.visibleGroups()) {
    groups.push({
      id: group.group,
      label: resolveText(group.label, locale) ?? "",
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
      navigate: (id) => decisionReason(nav.navigate(id)),
      pin: (id) => decisionReason(nav.pin(id)),
      unpin: (id) => decisionReason(nav.unpin(id)),
      pages: () => nav.visibleGroups().flatMap((group) => pagesOf(group.items, locale)),
    }),
    [nav, locale, text.refusal],
  )
  return (
    <ShellSearchPartsContext value={paletteParts}>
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
        labels={{ goTo: text.goTo, failed: text.failed, retry: text.retry, ...labels }}
      >
        <NavRoot handle={handle} aria-label={text.pages} className="sr-only" />
        {children}
        {command.dialogs}
        <NavDialogs />
        <NavShortcuts nav={nav} actions={ownActions} commands={ownCommands} run={command.run} />
      </Shell>
    </ShellSearchPartsContext>
  )
}

const placements = ["sidebar", "mobile", "more", "palette"] as const

function isPlacement(value: string): value is (typeof placements)[number] {
  return placements.some((placement) => placement === value)
}

export { NavShell }
export type { NavShellProps }
