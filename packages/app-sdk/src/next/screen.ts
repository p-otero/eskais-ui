import { ResourceScreen } from "../core/constants.ts"
import type { Nav } from "../navigation/nav.ts"
import { resourcePlace, type ResourcePlace } from "../navigation/nav-places.ts"
import type { AnyResource } from "../resource/resource.ts"

export type NextScreen = ResourcePlace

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

/** Joins the first array param under `prefix`; an empty optional catch-all gives `prefix` itself. */
export function pathOfParams(params: RouteParams, prefix = ""): string {
  const segments = Object.values(params).find(isSegments) ?? []
  const joined = segments.map((segment) => encodeURIComponent(decoded(segment))).join("/")
  const path = `${trimBase(prefix)}/${joined}`.replace(/\/+$/u, "")
  return path === "" ? "/" : path
}

export function resourceScreen(resource: AnyResource, pathname: string): NextScreen | undefined {
  return resourcePlace(resource, pathname)
}

/** `undefined` when no resource of the manifest has that path; `nav.placeAt` also finds the app's own pages. */
export function navScreen<Route>(nav: Nav<Route>, pathname: string): NextScreen | undefined {
  const place = nav.placeAt(pathname)
  return place?.resource ? place : undefined
}

export function isRecordScreen(screen: NextScreen): boolean {
  return screen.screen === ResourceScreen.detail || screen.screen === ResourceScreen.edit
}
