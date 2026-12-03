import { ResourceScreen } from "../core/constants.ts"
import type { Nav } from "../navigation/nav.ts"
import type { AnyResource } from "../resource/resource.ts"

/** The screen a path shows: one of a resource's four, with the record's id on a detail or edit path. */
export type NextScreen = {
  resource: AnyResource
  screen: ResourceScreen
  /** The id as the resource parses it (a number for numeric ids). */
  id: unknown
  /** The path inside the app, without the mount `base`: `/customers/7/edit`. */
  pathname: string
  /** A record's `hasMany` tab on its path, `orders` in `/customers/7/orders`. */
  tab?: string
}

export type RouteParams = Record<string, string | readonly string[] | undefined>

function trimBase(base: string | undefined) {
  return (base ?? "").replace(/\/+$/u, "")
}

export function isSegments(value: string | readonly string[] | undefined): value is readonly string[] {
  return Array.isArray(value)
}

function decoded(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * The path a catch-all route's params stand for: the first array param (`[[...path]]`, `[[...slug]]`) joined under
 * `prefix`. An empty optional catch-all is no param at all, so the path is the prefix itself.
 */
export function pathOfParams(params: RouteParams, prefix = ""): string {
  const segments = Object.values(params).find(isSegments) ?? []
  const joined = segments.map((segment) => encodeURIComponent(decoded(segment))).join("/")
  const path = `${trimBase(prefix)}/${joined}`.replace(/\/+$/u, "")
  return path === "" ? "/" : path
}

export function resourceScreen(resource: AnyResource, pathname: string): NextScreen | undefined {
  const match = resource.match(pathname)
  if (!match) return undefined
  const id: unknown = match.id === undefined ? undefined : resource.parseId(match.id)
  return { resource, screen: match.screen, id, pathname, ...(match.tab === undefined ? {} : { tab: match.tab }) }
}

/** The resource screen of the manifest a path shows, or undefined when no resource of it has that path. */
export function navScreen<Route>(nav: Nav<Route>, pathname: string): NextScreen | undefined {
  for (const resource of nav.resources()) {
    const screen = resourceScreen(resource, pathname)
    if (screen) return screen
  }
  return undefined
}

export function isRecordScreen(screen: NextScreen): boolean {
  return screen.screen === ResourceScreen.detail || screen.screen === ResourceScreen.edit
}
