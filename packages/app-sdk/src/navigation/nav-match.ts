import { NavMatch, ResourceAction } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { toAllowed, type Allowed } from "../core/refusal.ts"
import { refusalIn } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import type { NavItem } from "./nav.ts"

export function flatten(items: readonly NavItem[]): NavItem[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])])
}

export function trimSlash(path: string) {
  return path.length > 1 ? path.replace(/\/+$/u, "") : path
}

export function pathOf(to: string) {
  const at = to.search(/[?#]/u)
  return trimSlash(at === -1 ? to : to.slice(0, at))
}

export function matches(item: NavItem, pathname: string) {
  if (isFunction(item.match)) return item.match(pathname)
  const target = pathOf(item.to)
  const path = trimSlash(pathname)
  if (item.match === NavMatch.exact) return path === target
  return path === target || (target === "/" ? false : path.startsWith(`${target}/`))
}

export const unique = (ids: readonly string[]) => [...new Set(ids)]

export function checkWith(item: NavItem, asking: Session | undefined, notAllowed = ""): Allowed {
  const can = item.can
  if (can === undefined) return true
  if (isFunction(can)) return toAllowed(refusalIn(can(asking)), notAllowed)
  if (item.resource && can === ResourceAction.list)
    return item.resource.check(ResourceAction.list, undefined, { session: asking, notAllowed })
  return toAllowed(asking?.can(can), notAllowed)
}
