"use client"

import { Operation, sessionScope } from "@eskais/app-sdk"
import { type Option, type OptionsLoader } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"

type FieldOptions = readonly Option[] | OptionsLoader | undefined

const noOptions: readonly Option[] = []
const noChoices = { options: noOptions, numeric: false } as const
type Loaded = Awaited<ReturnType<OptionsLoader>>

const choicesOf = (loaded: Loaded) => ({
  options: loaded.map(({ value, label }) => ({ value: String(value), label })),
  numeric: loaded.some(({ value }) => typeof value === "number"),
})

const loaders = new WeakMap<object, number>()
let nextLoader = 0

function loaderId(load: object) {
  const known = loaders.get(load)
  if (known !== undefined) return known
  nextLoader += 1
  loaders.set(load, nextLoader)
  return nextLoader
}

type FieldChoices = {
  options: readonly Option[]
  /** The loader answers numbers, which the record keeps; a control offers their text. */
  numeric: boolean
  isLoading: boolean
}

/**
 * A field's options: the static list as it is, or a loader's answer, read once per loader and session and cached with
 * the app's queries. An empty list while it loads or when it fails.
 */
function useFieldOptions(options: FieldOptions): FieldChoices {
  const { errors, session } = useDataLayer()
  const load = typeof options === "function" ? options : undefined
  const { data = noChoices, isPending } = useQuery({
    select: choicesOf,
    queryKey: ["eskais", "field-options", load ? loaderId(load) : 0, sessionScope(session)],
    queryFn: ({ signal }) =>
      load ? errors.run(load, { operation: Operation.query, signal, session }) : Promise.resolve<Loaded>(noOptions),
    enabled: load !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  })
  if (typeof options !== "function") return { options: options ?? noOptions, numeric: false, isLoading: false }
  return { ...data, isLoading: isPending }
}

export { useFieldOptions }
