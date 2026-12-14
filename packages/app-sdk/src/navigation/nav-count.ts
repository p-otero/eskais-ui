import { isRecord } from "../core/guards.ts"
import type { AnyResource, ToneName } from "../resource/resource.ts"

export type NavCount = {
  readonly resource: AnyResource
  readonly filter: Record<string, unknown>
  readonly tone?: ToneName
  /** In ms; off by default. */
  readonly refresh?: number
}

export type NavBadge = NavCount | { count: () => Promise<number>; refresh?: number; tone?: ToneName } | string | number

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
