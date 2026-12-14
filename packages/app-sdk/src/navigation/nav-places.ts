import { NavMatch, ResourceAction, ResourceScreen } from "../core/constants.ts"
import type { AnyResource, ResourceScreens } from "../resource/resource.ts"
import type { NavItem } from "./nav.ts"
import { matches, pathOf, trimSlash } from "./nav-match.ts"

/** A resource's screen at a path. */
export type ResourcePlace = {
  /** Bound to the parent record in the path for a resource with a `scope`. */
  resource: AnyResource
  screen: ResourceScreen
  /** As the resource parses it: a number for numeric ids. */
  id: unknown
  /** Without the mount `base`. */
  pathname: string
  /** The `hasMany` tab segment: `orders` in `/customers/7/orders`. */
  tab?: string
}

/** A page of the app's own: an item with a `screen`. */
export type PagePlace = { item: NavItem; pathname: string; resource?: undefined }

export type NavPlace = ResourcePlace | PagePlace

export function resourcePlace(resource: AnyResource, pathname: string): ResourcePlace | undefined {
  const match = resource.match(pathname)
  if (!match) return undefined
  const scope = resource.scope
  const shown = scope && match.parent !== undefined ? resource.at(scope.parent().parseId(match.parent)) : resource
  const id: unknown = match.id === undefined ? undefined : shown.parseId(match.id)
  return {
    resource: shown,
    screen: match.screen,
    id,
    pathname,
    ...(match.tab === undefined ? {} : { tab: match.tab }),
  }
}

/** Without a `match` of its own, a page is at its exact path: what's under it isn't a page until the app says so. */
export function pageItem(items: readonly NavItem[], pathname: string): NavItem | undefined {
  let best: NavItem | undefined
  for (const item of items) {
    if (item.screen === undefined) continue
    const shown =
      item.match === undefined || item.match === NavMatch.exact
        ? trimSlash(pathname) === pathOf(item.to)
        : matches(item, pathname)
    if (shown && (!best || pathOf(item.to).length > pathOf(best.to).length)) best = item
  }
  return best
}

// oxlint-disable-next-line typescript/no-explicit-any -- the screens of any resource; each is called with that resource's own rows
export type AnyResourceScreens = ResourceScreens<any, any, any>

export function screensIn(items: readonly NavItem[], resource: AnyResource): AnyResourceScreens {
  const screens: AnyResourceScreens = { ...resource.screens }
  for (const item of items) if (item.resource?.key === resource.key) Object.assign(screens, item.screens)
  return screens
}

const screenUses = {
  [ResourceScreen.list]: ResourceAction.list,
  [ResourceScreen.create]: ResourceAction.create,
  [ResourceScreen.detail]: ResourceAction.get,
  [ResourceScreen.edit]: ResourceAction.update,
} as const satisfies Record<ResourceScreen, ResourceAction>

export function screenUse(screen: ResourceScreen): ResourceAction {
  return screenUses[screen]
}
