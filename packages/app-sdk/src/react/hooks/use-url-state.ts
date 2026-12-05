"use client"

import { useMemo, useSyncExternalStore } from "react"

import { isFunction } from "../../core/guards.ts"
import { joinPath, type RouterAdapter } from "../../navigation/router.ts"
import { defineUrlState, type UrlStateOptions } from "../../navigation/url-state.ts"
import type { StandardSchema } from "../../resource/schema.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseUrlStateOptions<Values = Record<string, unknown>> = UrlStateOptions<Values> & {
  /** Adds a history entry per change, so Back undoes it. Default false: a change replaces the entry. */
  push?: boolean
}

export type SetUrlState<Values> = (next: Partial<Values> | ((current: Values) => Partial<Values>)) => void

function routerOf(router: RouterAdapter | undefined): RouterAdapter {
  if (!router)
    throw new Error("useUrlState needs a <DataLayer router={…}>: hashRouter(), tanstackRouter() or useNextRouter().")
  return router
}

/**
 * Reads the `DataLayer`'s router, so a server render of the same search params matches. A set merges into the values
 * and replaces the history entry unless `push`.
 */
export function useUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options: UseUrlStateOptions<NoInfer<Values>> = {},
): readonly [Values, SetUrlState<Values>] {
  const router = routerOf(useDataLayer().router)
  const { key, introspect, params, push = false } = options
  const state = useMemo(
    () =>
      defineUrlState(schema, {
        ...(key === undefined ? {} : { key }),
        ...(introspect ? { introspect } : {}),
        ...(params ? { params } : {}),
      }),
    [schema, key, introspect, params],
  )
  const location = useSyncExternalStore(router.subscribe, router.location, router.location)
  const values = useMemo(() => state.parse(location.search), [state, location.search])
  const set: SetUrlState<Values> = (next) => {
    const current = router.location()
    const before = state.parse(current.search)
    const patch = isFunction(next) ? next(before) : next
    const search = state.write({ ...before, ...patch }, current.search)
    if (search === current.search) return
    router.navigate(joinPath({ pathname: current.pathname, search }), { replace: !push })
  }
  return [values, set] as const
}
