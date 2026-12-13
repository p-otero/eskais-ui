"use client"

import type { Option } from "@eskais/app-sdk"
import { useQuery } from "@tanstack/react-query"

type FieldOptions = readonly Option[] | (() => Promise<readonly Option[]>) | undefined

const noOptions: readonly Option[] = []
const loaders = new WeakMap<object, number>()
let nextLoader = 0

function loaderId(load: object) {
  const known = loaders.get(load)
  if (known !== undefined) return known
  nextLoader += 1
  loaders.set(load, nextLoader)
  return nextLoader
}

/**
 * A field's options: the static list as it is, or a loader's answer, read once per loader and cached with the app's
 * queries. An empty list while it loads or when it fails.
 */
function useFieldOptions(options: FieldOptions): { options: readonly Option[]; isLoading: boolean } {
  const load = typeof options === "function" ? options : undefined
  const result = useQuery({
    queryKey: ["eskais", "field-options", load ? loaderId(load) : 0],
    queryFn: () => (load ? load() : Promise.resolve(noOptions)),
    enabled: load !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  })
  if (typeof options === "function") return { options: result.data ?? noOptions, isLoading: result.isPending }
  return { options: options ?? noOptions, isLoading: false }
}

export { useFieldOptions }
