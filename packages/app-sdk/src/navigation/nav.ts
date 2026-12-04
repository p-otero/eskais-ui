import { NavMatch, ResourceAction, ResourceScreen } from "../core/constants.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import { firstRefusal, refuse, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import type { AnyResource, ToneName } from "../resource/resource.ts"
import { memoryRouter, type RouterAdapter } from "./router.ts"
import type { Session } from "../session/session.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { entriesOf, shortcutsOf, type ShortcutDef, type Shortcuts } from "./define-shortcuts.ts"

export type NavCount = {
  readonly resource: AnyResource
  readonly filter: Record<string, unknown>
  readonly tone?: ToneName
  /** Polls every so many ms besides; off by default. */
  readonly refresh?: number
}

export type NavBadge = NavCount | { count: () => Promise<number>; refresh?: number; tone?: ToneName } | string | number

export type NavItem = {
  id: string
  /** Shown with `resolveText(item.label, locale)`; `navItem` gives the resource's name in the locale. */
  label: Text
  to: string
  icon?: unknown
  /** `NavMatch.prefix` by default: `/customers/7` keeps Customers current. */
  match?: NavMatch | ((pathname: string) => boolean)
  children?: readonly NavItem[]
  badge?: NavBadge
  /** Without permission the item doesn't show. A string asks the session's `can`. */
  can?: ResourceAction | string | (() => boolean | Refusal)
  shortcut?: string
  keywords?: readonly string[]
  mobile?: boolean | { order: number }
  placements?: readonly string[]
  crumb?: (params: Record<string, string>) => string | Promise<string>
  resource?: AnyResource
}

/**
 * A section of the sidebar. A `collapsible` one folds under its label; whether it's folded is kept in `preferences`,
 * and it opens by itself when the current page is in it.
 */
export type NavGroup = { group: string; label?: Text; collapsible?: boolean; items: readonly NavItem[] }

export type TrailEntry = {
  id: string
  label: Text
  to: string
  item?: NavItem
  record?: { resource: AnyResource; id: string }
  screen?: typeof ResourceScreen.create | typeof ResourceScreen.edit
}

export type NavRouteBuilder<Route> = (nav: Nav<Route>) => Route[]

export type NavOptions<Route = unknown> = {
  /**
   * Where the app's paths live. Leave it out in a definition shared with server code (Next.js), where the router only
   * exists in a client component, and bind one there with `nav.withRouter(router)` or `useRoutedNav(nav)`.
   */
  router?: RouterAdapter
  items: readonly (NavGroup | NavItem)[]
  session?: Session
  preferences?: PreferencesStore
  title?: (trail: readonly TrailEntry[], locale: Locale | undefined) => string
  /** Builds `nav.routes()`: `tanstackRoutes({ parent: () => rootRoute })` from the `resource-routes` item. */
  routes?: NavRouteBuilder<Route>
  /** How many recent pages to keep. Default 5. */
  recents?: number
  /** The app's own shortcuts, from `defineShortcuts`; `nav.shortcuts()` puts the pages' before them. */
  shortcuts?: Shortcuts | readonly ShortcutDef[]
}

export type NavSnapshot = {
  favorites: readonly string[]
  recents: readonly string[]
  collapsed: readonly string[]
}

export type Nav<Route = unknown> = {
  readonly router: RouterAdapter
  readonly session: Session | undefined
  readonly options: NavOptions<Route>
  groups(): readonly NavGroup[]
  visibleGroups(): readonly NavGroup[]
  items(): readonly NavItem[]
  visibleItems(): readonly NavItem[]
  find(id: string): NavItem | undefined
  check(item: NavItem): Allowed
  /**
   * Whether the session may open a path: a resource's screen asks for its use (`list`, `create`, `get`, `update`),
   * any other page for its item's `can`. The nav's session by default; a route guard passes the `DataLayer`'s.
   */
  checkPath(pathname?: string, session?: Session, notAllowed?: string): Allowed
  checkNavigate(id: string): Allowed
  navigate(id: string, options?: { replace?: boolean }): void
  current(pathname?: string): NavItem | undefined
  trail(pathname?: string): readonly TrailEntry[]
  documentTitle(pathname?: string, locale?: Locale): string | undefined
  resources(): readonly AnyResource[]
  routes(): Route[]
  getSnapshot(): NavSnapshot
  subscribe(listener: () => void): () => void
  isFavorite(id: string): boolean
  pin(id: string): Allowed
  unpin(id: string): Allowed
  isCollapsed(group: string): boolean
  setCollapsed(group: string, collapsed: boolean): void
  /** The group an item is in, nested items included. */
  groupOf(id: string): NavGroup | undefined
  attach(): () => void
  /** The same manifest over another router, with its own favorites and recents. */
  withRouter(router: RouterAdapter): Nav<Route>
  /**
   * Every shortcut: each page the session may open with a `shortcut` (grouped as the catalog's `goTo`, kept out of
   * the palette, which lists pages already), then the manifest's own `shortcuts`, run under this nav's router.
   */
  shortcuts(): Shortcuts
}

const screenUses = {
  [ResourceScreen.list]: ResourceAction.list,
  [ResourceScreen.create]: ResourceAction.create,
  [ResourceScreen.detail]: ResourceAction.get,
  [ResourceScreen.edit]: ResourceAction.update,
} as const satisfies Record<ResourceScreen, ResourceAction>

/** The use a resource's screen needs: its list `list`, `new` `create`, a record `get` and its edit `update`. */
export function screenUse(screen: ResourceScreen): ResourceAction {
  return screenUses[screen]
}

export function navItem(resource: AnyResource, overrides: Partial<NavItem> = {}): NavItem {
  return {
    id: resource.key,
    label: (_t, locale) => resource.in(locale).label(2),
    to: resource.paths.list(),
    icon: resource.icon,
    can: ResourceAction.list,
    resource,
    ...(resource.shortcuts.list === undefined ? {} : { shortcut: resource.shortcuts.list }),
    ...overrides,
  }
}

export function count(
  resource: AnyResource,
  filter: Record<string, unknown> = {},
  options: { tone?: ToneName; refresh?: number } = {},
): NavCount {
  return { resource, filter, ...options }
}

export function isNavCount(badge: unknown): badge is NavCount {
  return isRecord(badge) && "resource" in badge && "filter" in badge
}

function isGroup(entry: NavGroup | NavItem): entry is NavGroup {
  return "group" in entry
}

function flatten(items: readonly NavItem[]): NavItem[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])])
}

function trimSlash(path: string) {
  return path.length > 1 ? path.replace(/\/+$/u, "") : path
}

function pathOf(to: string) {
  const at = to.search(/[?#]/u)
  return trimSlash(at === -1 ? to : to.slice(0, at))
}

function matches(item: NavItem, pathname: string) {
  if (isFunction(item.match)) return item.match(pathname)
  const target = pathOf(item.to)
  const path = trimSlash(pathname)
  if (item.match === NavMatch.exact) return path === target
  return path === target || (target === "/" ? false : path.startsWith(`${target}/`))
}

const unique = (ids: readonly string[]) => [...new Set(ids)]

function checkWith(item: NavItem, asking: Session | undefined, notAllowed = ""): Allowed {
  const can = item.can
  if (can === undefined) return true
  if (isFunction(can)) return toAllowed(can(), notAllowed)
  if (item.resource && can === ResourceAction.list)
    return item.resource.check(ResourceAction.list, undefined, asking, notAllowed)
  return toAllowed(asking?.can(can), notAllowed)
}

const goToGroup: Text = (t, locale) => (locale === undefined ? "" : t("goTo"))

const readIds = (value: unknown) => (Array.isArray(value) ? value.filter(isString) : [])

export function defineNav<Route = unknown>(options: NavOptions<Route>): Nav<Route> {
  const { session, preferences } = options
  const router = options.router ?? memoryRouter()
  const limit = options.recents ?? 5
  let snapshot: NavSnapshot = { favorites: [], recents: [], collapsed: [] }
  const listeners = new Set<() => void>()
  const write = (next: Partial<NavSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }
  const persist = (key: keyof NavSnapshot) => void preferences?.set(`nav:${key}`, snapshot[key])

  const groups = (): NavGroup[] => {
    const result: NavGroup[] = []
    let loose: NavItem[] = []
    const flush = () => {
      if (loose.length > 0) result.push({ group: `items-${String(result.length)}`, items: loose })
      loose = []
    }
    for (const entry of options.items) {
      if (isGroup(entry)) {
        flush()
        result.push(entry)
      } else loose.push(entry)
    }
    flush()
    return result
  }

  const check = (item: NavItem) => checkWith(item, session)

  const visible = (items: readonly NavItem[]): NavItem[] =>
    items
      .filter((item) => check(item) === true)
      .map((item) => (item.children ? { ...item, children: visible(item.children) } : item))

  const allItems = () => flatten(groups().flatMap((group) => group.items))
  const find = (id: string) => allItems().find((item) => item.id === id)
  const pathname = (given?: string) => given ?? router.location().pathname

  function current(given?: string) {
    const path = pathname(given)
    let best: NavItem | undefined
    for (const item of allItems()) {
      if (!matches(item, path)) continue
      if (!best || pathOf(item.to).length > pathOf(best.to).length) best = item
    }
    return best
  }

  function parents(target: NavItem): NavItem[] {
    const walk = (items: readonly NavItem[], chain: NavItem[]): NavItem[] | undefined => {
      for (const item of items) {
        if (item === target) return [...chain, item]
        const found = walk(item.children ?? [], [...chain, item])
        if (found) return found
      }
      return undefined
    }
    return (
      walk(
        groups().flatMap((group) => group.items),
        [],
      ) ?? [target]
    )
  }

  function trail(given?: string): TrailEntry[] {
    const path = pathname(given)
    const item = current(path)
    if (!item) return []
    const entries: TrailEntry[] = parents(item).map((entry) => ({
      id: entry.id,
      label: entry.label,
      to: entry.to,
      item: entry,
    }))
    const resource = item.resource
    const match = resource?.match(path)
    if (!resource || !match || match.screen === ResourceScreen.list) return entries
    if (match.screen === ResourceScreen.create)
      return [
        ...entries,
        { id: `${item.id}:new`, label: "", to: resource.paths.create(), item, screen: ResourceScreen.create },
      ]
    const id = match.id ?? ""
    const parsed: unknown = resource.parseId(id)
    const record: TrailEntry = {
      id: `${item.id}:${id}`,
      label: id,
      to: resource.paths.detail(parsed),
      record: { resource, id },
    }
    if (match.screen === ResourceScreen.edit)
      return [
        ...entries,
        record,
        { id: `${item.id}:${id}:edit`, label: "", to: resource.paths.edit(parsed), item, screen: ResourceScreen.edit },
      ]
    return [...entries, record]
  }

  function groupOf(id: string) {
    return groups().find((group) => flatten(group.items).some((item) => item.id === id))
  }

  function setCollapsed(group: string, collapsed: boolean) {
    const next = collapsed
      ? unique([...snapshot.collapsed, group])
      : snapshot.collapsed.filter((entry) => entry !== group)
    if (next.length === snapshot.collapsed.length && next.every((entry, index) => entry === snapshot.collapsed[index]))
      return
    write({ collapsed: next })
    persist("collapsed")
  }

  function openCurrent() {
    const item = current()
    const group = item ? groupOf(item.id) : undefined
    if (group?.collapsible === true && snapshot.collapsed.includes(group.group)) setCollapsed(group.group, false)
  }

  function recordRecent() {
    openCurrent()
    const item = current()
    if (!item || snapshot.recents[0] === item.id) return
    write({ recents: [item.id, ...snapshot.recents.filter((entry) => entry !== item.id)].slice(0, limit) })
    persist("recents")
  }

  function checkNavigate(id: string): Allowed {
    const item = find(id)
    if (!item) return refuse(`no page named "${id}"`)
    const allowed = check(item)
    return allowed === true ? true : firstRefusal(allowed)
  }

  const nav: Nav<Route> = {
    router,
    session,
    options,
    groups,
    visibleGroups: () =>
      groups()
        .map((group) => ({ ...group, items: visible(group.items) }))
        .filter((group) => group.items.length > 0),
    items: allItems,
    visibleItems: () => flatten(visible(groups().flatMap((group) => group.items))),
    find,
    check,
    checkPath(given, asking = session, notAllowed = "") {
      const path = pathname(given)
      for (const item of allItems()) {
        const match = item.resource?.match(path)
        if (item.resource && match) return item.resource.check(screenUse(match.screen), undefined, asking, notAllowed)
      }
      const item = current(path)
      return item ? checkWith(item, asking, notAllowed) : true
    },
    checkNavigate,
    navigate(id, navigateOptions) {
      const item = find(id)
      if (!item || checkNavigate(id) !== true) return
      router.navigate(item.to, navigateOptions)
    },
    current,
    trail,
    documentTitle(given, locale) {
      const entries = trail(given)
      if (options.title) return options.title(entries, locale)
      const last = entries.at(-1)?.label
      const text = last === undefined ? undefined : resolveText(last, locale)
      return text === undefined || text === "" ? undefined : text
    },
    resources() {
      const found = allItems().flatMap((item) => (item.resource ? [item.resource] : []))
      return [...new Set(found)]
    },
    routes() {
      if (!options.routes)
        throw new Error(
          "nav.routes() needs a route builder: defineNav({ routes: tanstackRoutes({ parent: () => rootRoute }) }).",
        )
      return options.routes(nav)
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isFavorite: (id) => snapshot.favorites.includes(id),
    pin(id) {
      const allowed = checkNavigate(id)
      if (allowed !== true) return allowed
      if (!snapshot.favorites.includes(id)) {
        write({ favorites: [...snapshot.favorites, id] })
        persist("favorites")
      }
      return true
    },
    unpin(id) {
      if (!find(id)) return refuse(`no page named "${id}"`)
      if (snapshot.favorites.includes(id)) {
        write({ favorites: snapshot.favorites.filter((entry) => entry !== id) })
        persist("favorites")
      }
      return true
    },
    isCollapsed: (group) => snapshot.collapsed.includes(group),
    setCollapsed,
    groupOf,
    attach() {
      let active = true
      if (preferences) {
        void Promise.all([
          preferences.get("nav:favorites"),
          preferences.get("nav:recents"),
          preferences.get("nav:collapsed"),
        ]).then(([favorites, recents, collapsed]) => {
          if (!active) return
          write({ favorites: readIds(favorites), recents: readIds(recents), collapsed: readIds(collapsed) })
          openCurrent()
        })
      }
      recordRecent()
      const unsubscribe = router.subscribe(recordRecent)
      return () => {
        active = false
        unsubscribe()
      }
    },
    withRouter: (next) => defineNav({ ...options, router: next }),
    shortcuts() {
      const pages: ShortcutDef[] = flatten(visible(groups().flatMap((group) => group.items))).flatMap((item) =>
        item.shortcut === undefined
          ? []
          : [
              {
                id: item.id,
                keys: item.shortcut,
                label: item.label,
                group: goToGroup,
                palette: false,
                when: () => checkNavigate(item.id),
                run: () => nav.navigate(item.id),
              },
            ],
      )
      const own = options.shortcuts ?? []
      const entries = [...pages, ...entriesOf(own)].map((entry) => ({
        ...entry,
        run: (context: Parameters<ShortcutDef["run"]>[0]) =>
          entry.run({ ...context, router: context.router ?? router }),
      }))
      return shortcutsOf(entries)
    },
  }
  return nav
}
