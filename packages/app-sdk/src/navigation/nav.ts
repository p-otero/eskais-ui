import { ownText, packageEnglish } from "../i18n/current-locale.ts"
import { goToEn, refusalsEn } from "../i18n/catalog-en-parts.ts"
import { NavMatch, ScreenKind } from "../core/constants.ts"
import type { AttachContext, CheckContext } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import { RefusalSubject, refuseUnknown } from "../core/refusal.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed } from "../core/decision.ts"
import type { AnyResource, Resource, ResourceScreens, ScreenComponent } from "../resource/resource.ts"
import { scopedUnder } from "../resource/scope.ts"
import { memoryRouter, type RouterAdapter } from "./router.ts"
import type { Session } from "../session/session.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { NavBadge } from "./nav-count.ts"
import { entriesOf, shortcutsOf, type ShortcutDef, type Shortcuts } from "./define-shortcuts.ts"
import { checkWith, flatten, matches, pathOf, unique, type NavCan } from "./nav-match.ts"
import { pageItem, resourcePlace, screensIn, screenUse, type AnyResourceScreens, type NavPlace } from "./nav-places.ts"
import type { Shortcut } from "./shortcut-keys.ts"
import type { RegisteredIcon } from "../permissions/permissions.ts"

const english = { goTo: goToEn, refusals: refusalsEn }

export type NavItem = {
  id: string
  label: Text
  /** A shorter name for the bottom bar and its More, like "Orders" for "Purchase orders"; the palette matches it. */
  shortLabel?: Text
  to: string
  icon?: RegisteredIcon | undefined
  /** `NavMatch.prefix` by default. */
  match?: NavMatch | ((pathname: string) => boolean)
  children?: readonly NavItem[]
  badge?: NavBadge
  /** Hidden without permission. */
  can?: NavCan
  shortcut?: Shortcut
  keywords?: readonly string[]
  mobile?: boolean | { order: number }
  /** Where it shows: `sidebar`, `mobile`, `more` and `palette`. `[]` is a page off every menu, with its `screens`. */
  placements?: readonly string[]
  resource?: AnyResource
  /** Components of the app's own in place of the resource's screens (`navItem` types them), over its `routes`. */
  screens?: AnyResourceScreens
  /**
   * A page that belongs to no resource, like Today: `NavScreen`, `navPage` and `tanstackRoutes` show it at `to`, under
   * the item's `can` and title. With a `match`, it also has the paths that matches.
   */
  screen?: ScreenComponent<NavPageProps>
}

/** What an item's `screen` gets. */
export type NavPageProps = {
  item: NavItem
  /** Without the mount `base`: the rest of the path for an item with a `match`. */
  pathname: string
}

/** Whether a `collapsible` group is folded is kept in `preferences`; it opens when the current page is in it. */
export type NavGroup = { group: string; label?: Text; collapsible?: boolean; items: readonly NavItem[] }

export type TrailEntry = {
  id: string
  label: Text
  to: string
  item?: NavItem
  record?: { resource: AnyResource; id: string }
  screen?: typeof ScreenKind.create | typeof ScreenKind.edit
}

export type NavRouteBuilder<Route> = (nav: Nav<Route>) => Route[]

export type NavOptions<Route = unknown> = {
  /**
   * For a nav used outside React. Leave it out in a definition shared with server code: `nav.attach({ router })` binds
   * one while attached, and `useNav` attaches the `DataLayer`'s.
   */
  router?: RouterAdapter
  items: readonly (NavGroup | NavItem)[]
  preferences?: PreferencesStore
  title?: (trail: readonly TrailEntry[], locale: Locale | undefined) => string
  routes?: NavRouteBuilder<Route>
  /** Default 5. */
  recents?: number
  /** `nav.shortcuts()` puts the pages' own before them. */
  shortcuts?: Shortcuts | readonly ShortcutDef[]
}

export type NavSnapshot = {
  favorites: readonly string[]
  recents: readonly string[]
  collapsed: readonly string[]
}

export type Nav<Route = unknown> = {
  /** The attached router, else the options' one, else a memory router. */
  readonly router: RouterAdapter
  /** The attached session. */
  readonly session: Session | undefined
  readonly options: NavOptions<Route>
  groups(): readonly NavGroup[]
  /** The groups with the items the session may open; the nav's session by default. */
  visibleGroups(context?: CheckContext): readonly NavGroup[]
  items(): readonly NavItem[]
  /** The items the session may open; the nav's session by default. */
  visibleItems(context?: CheckContext): readonly NavItem[]
  find(id: string): NavItem | undefined
  /** The item's `can`; the nav's session by default. */
  check(item: NavItem, context?: CheckContext): Decision
  /** A resource's screen asks for its use, any other page its item's `can`. The nav's session by default. */
  checkPath(pathname?: string, context?: CheckContext): Decision
  /** Whether the session may open the page; the nav's session by default. */
  checkNavigate(id: string, context?: CheckContext): Decision
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(id: string, options?: { replace?: boolean }): Decision
  current(pathname?: string): NavItem | undefined
  trail(pathname?: string): readonly TrailEntry[]
  documentTitle(pathname?: string, locale?: Locale): string | undefined
  /**
   * What the manifest has at a path: an item's own `screen`, else a resource's screen. `undefined` for a path it
   * doesn't have.
   */
  placeAt(pathname?: string): NavPlace | undefined
  /** The resource's own components: its item's `screens` over its `routes`'. */
  screensOf(resource: AnyResource): AnyResourceScreens
  /** The items' resources, after the resources with a `scope` under them, whose nested paths come first. */
  resources(): readonly AnyResource[]
  routes(): Route[]
  getSnapshot(): NavSnapshot
  subscribe(listener: () => void): () => void
  isFavorite(id: string): boolean
  pin(id: string): Decision
  unpin(id: string): Decision
  isCollapsed(group: string): boolean
  /** Refuses a group that doesn't exist or isn't `collapsible`. */
  setCollapsed(group: string, collapsed: boolean): Decision
  groupOf(id: string): NavGroup | undefined
  /**
   * Loads the favorites, recents and folded groups, and records each page `router` shows. While attached, the nav's
   * `router` and `session` are the context's. Returns the detach.
   */
  attach(context?: AttachContext): () => void
  /**
   * Each page the session may open with a `shortcut` (grouped as the catalog's `goTo`, kept out of the palette), then
   * the manifest's own, run under this nav's router.
   */
  shortcuts(): Shortcuts
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: a nav of any route type, for what only reads its items.
export type AnyNav = Nav<any>

/** `screens` gives components of the app's own for its list, record, create and edit pages, typed for its records. */
export function navItem<T, Id, F>(
  resource: Resource<T, Id, F>,
  overrides: Omit<Partial<NavItem>, "screens"> & { screens?: ResourceScreens<T, Id, F> } = {},
): NavItem {
  return {
    id: resource.key,
    label: (_t, locale) => resource.in(locale).label(2),
    to: resource.paths.list(),
    icon: resource.icon,
    can: screenUse(resource.match(resource.paths.list())?.screen ?? ScreenKind.list),
    resource,
    ...(resource.shortcuts.list === undefined ? {} : { shortcut: resource.shortcuts.list }),
    ...overrides,
  }
}

const isGroup = (entry: NavGroup | NavItem): entry is NavGroup => "group" in entry

const goToGroup: Text = (t, locale) => {
  if (locale === undefined) return ""
  return locale === packageEnglish ? ownText(english, "goTo") : t("goTo")
}

const noRouteBuilder =
  "nav.routes() needs a route builder: defineNav({ routes: tanstackRoutes({ parent: () => rootRoute }) })."

const readIds = (value: unknown) => (Array.isArray(value) ? value.filter(isString) : [])

type Binding = { router: RouterAdapter | undefined; session: Session | undefined }

export function defineNav<Route = unknown>(options: NavOptions<Route>): Nav<Route> {
  const { preferences } = options
  const ownRouter = options.router ?? memoryRouter()
  const bindings: Binding[] = []
  const bound = <K extends keyof Binding>(key: K) => bindings.findLast((binding) => binding[key] !== undefined)?.[key]
  const routerNow = () => bound("router") ?? ownRouter
  const sessionNow = () => bound("session")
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

  const check = (item: NavItem, context: CheckContext = {}) =>
    checkWith(item, context.session ?? sessionNow(), context.notAllowed)

  const visible = (items: readonly NavItem[], context: CheckContext = {}): NavItem[] =>
    items
      .filter((item) => isAllowed(check(item, context)))
      .map((item) => (item.children ? { ...item, children: visible(item.children, context) } : item))

  const allItems = () => flatten(groups().flatMap((group) => group.items))
  const find = (id: string) => allItems().find((item) => item.id === id)
  const pathname = (given?: string) => given ?? routerNow().location().pathname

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
    const roots = groups().flatMap((group) => group.items)
    return walk(roots, []) ?? [target]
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
    if (!resource || !match || match.screen === ScreenKind.list) return entries
    if (match.screen === ScreenKind.create)
      return [
        ...entries,
        { id: `${item.id}:new`, label: "", to: resource.paths.create(), item, screen: ScreenKind.create },
      ]
    const id = match.id ?? ""
    const parsed: unknown = resource.parseId(id)
    const record: TrailEntry = {
      id: `${item.id}:${id}`,
      label: id,
      to: resource.paths.detail(parsed),
      record: { resource, id },
    }
    if (match.screen === ScreenKind.edit)
      return [
        ...entries,
        record,
        { id: `${item.id}:${id}:edit`, label: "", to: resource.paths.edit(parsed), item, screen: ScreenKind.edit },
      ]
    return [...entries, record]
  }

  function groupOf(id: string) {
    return groups().find((group) => flatten(group.items).some((item) => item.id === id))
  }

  function setCollapsed(group: string, collapsed: boolean): Decision {
    const found = groups().find((entry) => entry.group === group)
    if (!found) return refuseUnknown(RefusalSubject.navGroup, group)
    if (found.collapsible !== true) return deniedDecision(ownText(english, "refusals.groupFixed", { name: group }))
    const next = collapsed
      ? unique([...snapshot.collapsed, group])
      : snapshot.collapsed.filter((entry) => entry !== group)
    if (next.length === snapshot.collapsed.length && next.every((entry, index) => entry === snapshot.collapsed[index]))
      return allowedDecision()
    write({ collapsed: next })
    persist("collapsed")
    return allowedDecision()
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

  function checkNavigate(id: string, context?: CheckContext): Decision {
    const item = find(id)
    if (!item) return refuseUnknown(RefusalSubject.page, id)
    return check(item, context)
  }

  function resourcesAndScoped() {
    const found = [...new Set(allItems().flatMap((item) => (item.resource ? [item.resource] : [])))]
    const scoped = found.flatMap((resource) => scopedUnder(resource)).filter((resource) => !found.includes(resource))
    const nested = found.filter((resource) => resource.scope !== undefined)
    return [...scoped, ...nested, ...found.filter((resource) => resource.scope === undefined)]
  }

  function placeAt(given?: string): NavPlace | undefined {
    const path = pathname(given)
    const item = pageItem(allItems(), path)
    if (item) return { item, pathname: path }
    for (const resource of resourcesAndScoped()) {
      const place = resourcePlace(resource, path)
      if (place) return place
    }
    return undefined
  }

  const nav: Nav<Route> = {
    get router() {
      return routerNow()
    },
    get session() {
      return sessionNow()
    },
    options,
    groups,
    visibleGroups: (context) =>
      groups()
        .map((group) => ({ ...group, items: visible(group.items, context) }))
        .filter((group) => group.items.length > 0),
    items: allItems,
    visibleItems: (context) =>
      flatten(
        visible(
          groups().flatMap((group) => group.items),
          context,
        ),
      ),
    find,
    check,
    checkPath(given, { session: asking = sessionNow(), notAllowed = "" } = {}) {
      const path = pathname(given)
      const place = placeAt(path)
      if (place?.resource)
        return place.resource.check(screenUse(place.screen), undefined, { session: asking, notAllowed })
      const item = place?.item ?? current(path)
      return item ? checkWith(item, asking, notAllowed) : allowedDecision()
    },
    checkNavigate,
    navigate(id, navigateOptions) {
      const allowed = checkNavigate(id)
      const item = find(id)
      if (isAllowed(allowed) && item) routerNow().navigate(item.to, navigateOptions)
      return allowed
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
    placeAt,
    screensOf: (resource) => screensIn(allItems(), resource),
    resources: resourcesAndScoped,
    routes() {
      if (!options.routes) throw new Error(noRouteBuilder)
      return options.routes(nav)
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    isFavorite: (id) => snapshot.favorites.includes(id),
    pin(id) {
      const allowed = checkNavigate(id)
      if (!isAllowed(allowed)) return allowed
      if (!snapshot.favorites.includes(id)) {
        write({ favorites: [...snapshot.favorites, id] })
        persist("favorites")
      }
      return allowedDecision()
    },
    unpin(id) {
      if (!find(id)) return refuseUnknown(RefusalSubject.page, id)
      if (snapshot.favorites.includes(id)) {
        write({ favorites: snapshot.favorites.filter((entry) => entry !== id) })
        persist("favorites")
      }
      return allowedDecision()
    },
    isCollapsed: (group) => snapshot.collapsed.includes(group),
    setCollapsed,
    groupOf,
    attach(context = {}) {
      const binding: Binding = { router: context.router, session: context.session }
      bindings.push(binding)
      if (binding.router !== undefined || binding.session !== undefined) write({})
      const router = routerNow()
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
        bindings.splice(bindings.indexOf(binding), 1)
        if (binding.router !== undefined || binding.session !== undefined) write({})
      }
    },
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
                can: (session) => checkNavigate(item.id, { session }),
                run: () => nav.navigate(item.id),
              },
            ],
      )
      const own = options.shortcuts ?? []
      const entries = [...pages, ...entriesOf(own)].map(({ can, ...entry }) => ({
        ...entry,
        ...(can ? { can: (session: Session | undefined) => can(session ?? sessionNow()) } : {}),
        run: (context: Parameters<ShortcutDef["run"]>[0]) =>
          entry.run({ ...context, router: context.router ?? routerNow() }),
      }))
      return shortcutsOf(entries)
    },
  }
  return nav
}
