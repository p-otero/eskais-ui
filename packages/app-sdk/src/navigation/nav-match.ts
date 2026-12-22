import { NavMatch, type ResourceAction } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { allowedDecision, type Decision } from "../core/decision.ts"
import {
  canContextOf,
  canDecision,
  withheldDecision,
  type CanAnswer,
  type CanContext,
} from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { NavItem } from "./nav.ts"

/** Who sees a nav item: a resource's verb asks the resource's `can`; a function answers as an action's does. */
export type NavCan = ResourceAction | ((context: CanContext) => CanAnswer)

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

export function checkWith(item: NavItem, asking: Session | undefined, notAllowed = ""): Decision {
  const can = item.can
  if (can === undefined) return allowedDecision()
  const withheld = withheldDecision(asking)
  if (withheld !== undefined) return withheld
  if (isFunction(can)) {
    const answer = can(canContextOf(asking))
    return canDecision(answer, { notAllowed, rule: `${item.id}:can`, hidden: notAllowed })
  }
  return item.resource ? item.resource.check(can, undefined, { session: asking, notAllowed }) : allowedDecision()
}
