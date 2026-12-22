import { ScreenKind } from "../core/constants.ts"
import type { ResourceMatch } from "./resource-types.ts"

/** A path's part without the slashes around it. */
export function segment(value: string): string {
  return value.replace(/^\/+|\/+$/gu, "")
}

const partsOf = (path: string) => path.split("/").filter(Boolean)

const startsWith = (parts: readonly string[], base: readonly string[]) =>
  base.every((part, index) => parts[index] === part)

/** Which of a resource's screens a path asks for, `undefined` when it's none of them. */
export function resourceMatcher({
  routes,
  scope,
  single,
  hasTab,
}: {
  readonly routes: { readonly base: string; readonly create: string; readonly edit: string }
  readonly scope: { parent: () => { readonly routes: { readonly base: string } } } | undefined
  /** A service that lists nothing: its base is its one record. */
  readonly single: boolean
  readonly hasTab: (tab: string) => boolean
}): (pathname: string) => ResourceMatch | undefined {
  function matchUnder(parts: readonly string[]): ResourceMatch | undefined {
    const baseParts = partsOf(routes.base)
    if (!startsWith(parts, baseParts)) return undefined
    const [first, second, ...extra] = parts.slice(baseParts.length)
    if (extra.length > 0) return undefined
    if (first === undefined) return single ? { screen: ScreenKind.detail, id: "" } : { screen: ScreenKind.list }
    if (single && first === routes.edit && second === undefined) return { screen: ScreenKind.edit, id: "" }
    if (first === routes.create && second === undefined) return { screen: ScreenKind.create }
    if (second === undefined) return { screen: ScreenKind.detail, id: decodeURIComponent(first) }
    if (second === routes.edit) return { screen: ScreenKind.edit, id: decodeURIComponent(first) }
    const tab = decodeURIComponent(second)
    return hasTab(tab) ? { screen: ScreenKind.detail, id: decodeURIComponent(first), tab } : undefined
  }

  return (pathname) => {
    const parts = partsOf(pathname)
    if (!scope) return matchUnder(parts)
    const parentParts = partsOf(scope.parent().routes.base)
    if (!startsWith(parts, parentParts)) return undefined
    const parentId = parts[parentParts.length]
    if (parentId === undefined) return undefined
    const found = matchUnder(parts.slice(parentParts.length + 1))
    return found ? { ...found, parent: decodeURIComponent(parentId) } : undefined
  }
}
