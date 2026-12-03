import { NavMatch, ResourceAction, ResourceScreen } from "./constants.ts"
import { isFunction, isRecord, isString } from "./guards.ts"
import type { PreferencesStore } from "./preferences.ts"
import { firstRefusal, refuse, toAllowed, type Allowed, type Refusal } from "./refusal.ts"
import type { AnyResource, ToneName } from "./resource.ts"
import type { RouterAdapter } from "./router.ts"
import type { Session } from "./session.ts"

/** A live count from a resource's cache: refreshed whenever the resource changes. */
export type NavCount = {
  readonly resource: AnyResource
  readonly filter: Record<string, unknown>
  readonly tone?: ToneName
  /** Polls every so many ms besides; off by default. */
  readonly refresh?: number
}

/** A count of your own, or a fixed mark (a React node in the blocks). */
export type NavBadge = NavCount | { count: () => Promise<number>; refresh?: number; tone?: ToneName } | string | number

export type NavItem = {
  id: string
  label: string
  to: string
  /** An icon component. */
  icon?: unknown
  /** `NavMatch.prefix` by default: `/customers/7` keeps Customers current. */
  match?: NavMatch | ((pathname: string) => boolean)
  children?: readonly NavItem[]
  badge?: NavBadge
  /** Without permission the item doesn't show. A string asks the session's `can`. */
  can?: ResourceAction | string | (() => boolean | Refusal)
  /** `"g c"`. */
  shortcut?: string
  keywords?: readonly string[]
  mobile?: boolean | { order: number }
  placements?: readonly string[]
  /** The breadcrumb for a route under this item, like a record's name. */
  crumb?: (params: Record<string, string>) => string | Promise<string>
  /** The resource the item lists, set by `navItem`. */
  resource?: AnyResource
}

export type NavGroup = { group: string; label?: string; collapsible?: boolean; items: readonly NavItem[] }

/** One step of the breadcrumb: a page, or a record (its title loads from the resource), or a record's screen. */
export type TrailEntry = {
  id: string
  label: string
  to: string
  item?: NavItem
  record?: { resource: AnyResource; id: string }
  screen?: typeof ResourceScreen.create | typeof ResourceScreen.edit
}

export type NavRouteBuilder<Route> = (nav: Nav<Route>) => Route[]

export type NavOptions<Route = unknown> = {
  router: RouterAdapter
  items: readonly (NavGroup | NavItem)[]
  session?: Session
  /** Favourites, recents and folded groups. */
  preferences?: PreferencesStore
  /** `document.title` from the trail. */
  title?: (trail: readonly TrailEntry[]) => string
  /** Builds `nav.routes()`: `tanstackRoutes({ parent: () => rootRoute })` from the `resource-routes` item. */
  routes?: NavRouteBuilder<Route>
  /** How many recent pages to keep. Default 5. */
  recents?: number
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
  /** Groups as declared; loose items form groups of their own, without a label. */
  groups(): readonly NavGroup[]
  /** The groups with only what the session may see. */
  visibleGroups(): readonly NavGroup[]
  /** Every item, children included, in order. */
  items(): readonly NavItem[]
  visibleItems(): readonly NavItem[]
  find(id: string): NavItem | undefined
  /** Whether the session may see an item: `true`, or a refusal with why. */
  check(item: NavItem): Allowed
  /** Whether `navigate(id)` would go: unknown ids and hidden items refuse with why. */
  checkNavigate(id: string): Allowed
  navigate(id: string, options?: { replace?: boolean }): void
  /** The current item: the one whose `to` matches the pathname best. */
  current(pathname?: string): NavItem | undefined
  trail(pathname?: string): readonly TrailEntry[]
  documentTitle(pathname?: string): string | undefined
  /** The resources the manifest lists, for routes and search. */
  resources(): readonly AnyResource[]
  routes(): Route[]
  getSnapshot(): NavSnapshot
  subscribe(listener: () => void): () => void
  isFavorite(id: string): boolean
  pin(id: string): Allowed
  unpin(id: string): Allowed
  isCollapsed(group: string): boolean
  setCollapsed(group: string, collapsed: boolean): void
  /** Restores favourites and folded groups, and records recents while the router moves. Returns the cleanup. */
  attach(): () => void
}

/** An item for a resource: label, icon, path, permission, breadcrumb and search come from it. */
export function navItem(resource: AnyResource, overrides: Partial<NavItem> = {}): NavItem {
  return {
    id: resource.key,
    label: resource.label(2),
    to: resource.paths.list(),
    icon: resource.icon,
    can: ResourceAction.list,
    resource,
    ...overrides,
  }
}

/** A live count of a resource's rows that match `filter`, refreshed with the resource's cache. */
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

const readIds = (value: unknown) => (Array.isArray(value) ? value.filter(isString) : [])

/**
 * The navigation manifest: one list of pages feeds the sidebar, the mobile bar, the breadcrumb, ⌘K and the page's
 * title. Items the session can't see disappear; favourites, recents and folded groups persist.
 */
export function defineNav<Route = unknown>(options: NavOptions<Route>): Nav<Route> {
  const { router, session, preferences } = options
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

  function check(item: NavItem): Allowed {
    const can = item.can
    if (can === undefined) return true
    if (isFunction(can)) return toAllowed(can(), "")
    if (item.resource && can === ResourceAction.list)
      return item.resource.check(ResourceAction.list, undefined, session)
    return toAllowed(session?.can(can), "")
  }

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

  function recordRecent() {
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
    checkNavigate,
    navigate(id, navigateOptions) {
      const item = find(id)
      if (!item || checkNavigate(id) !== true) return
      router.navigate(item.to, navigateOptions)
    },
    current,
    trail,
    documentTitle(given) {
      const entries = trail(given)
      if (options.title) return options.title(entries)
      const last = entries.at(-1)?.label
      return last === undefined || last === "" ? undefined : last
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
    setCollapsed(group, collapsed) {
      const next = collapsed
        ? unique([...snapshot.collapsed, group])
        : snapshot.collapsed.filter((entry) => entry !== group)
      if (
        next.length === snapshot.collapsed.length &&
        next.every((entry, index) => entry === snapshot.collapsed[index])
      )
        return
      write({ collapsed: next })
      persist("collapsed")
    },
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
        })
      }
      recordRecent()
      const unsubscribe = router.subscribe(recordRecent)
      return () => {
        active = false
        unsubscribe()
      }
    },
  }
  return nav
}
