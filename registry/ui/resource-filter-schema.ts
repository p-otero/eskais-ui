"use client"

import {
  FilterKind,
  searchKey,
  type AnyResource,
  type DataLabels,
  type Option,
  type ResolvedFilter,
} from "@eskais/app-sdk"
import { resourceOptionsQuery, useDataLayer } from "@eskais/app-sdk/react"
import { useQueries } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import { defineFilters, remoteOption, type FilterField, type FilterSchema } from "@/lib/filter-schema"

type LoadedOptions = Readonly<Record<string, readonly Option[]>>

/** A resource's filters as a block's `FilterSchema`; `loaded` holds the rows of resource filters with tokens. */
function filterSchemaOf(
  resource: AnyResource,
  labels: DataLabels,
  session?: Parameters<AnyResource["sourceFor"]>[0],
  loaded: LoadedOptions = {},
): FilterSchema {
  const fields: Record<string, FilterField> = {}
  if (resource.searchable) fields[searchKey] = { kind: "text", label: labels.search(resource.label(2)) }
  for (const filter of resource.filters()) fields[filter.key] = filterField(filter, session, loaded[filter.key])
  if (resource.softDelete)
    fields.deleted = { kind: "boolean", label: labels.showDeleted, trueLabel: labels.yes, falseLabel: labels.no }
  return defineFilters(fields)
}

const tokenResource = (filter: ResolvedFilter) =>
  filter.kind === FilterKind.resource && filter.tokens !== undefined ? filter.resource?.() : undefined

function tokenReads(resource: AnyResource) {
  return resource.filters().flatMap((filter) => {
    const target = tokenResource(filter)
    return target ? [{ key: filter.key, target }] : []
  })
}

function useLoadedOptions(resource: AnyResource): LoadedOptions {
  const layer = useDataLayer()
  const combine = useCallback(
    (results: readonly { data?: { rows: readonly unknown[] } | undefined }[]): LoadedOptions =>
      Object.fromEntries(
        tokenReads(resource).map(({ key, target }, index) => [
          key,
          (results[index]?.data?.rows ?? []).map((row) => ({
            value: target.idKey(target.idOf(row)),
            label: target.title(row),
          })),
        ]),
      ),
    [resource],
  )
  return useQueries({
    queries: tokenReads(resource).map(({ target }) => resourceOptionsQuery(target, {}, layer)),
    combine,
  })
}

/** A block's filters, with the options of resource filters that have tokens once their rows load. */
function useFilterSchema(resource: AnyResource): FilterSchema {
  const { labels, session } = useDataLayer()
  const loaded = useLoadedOptions(resource)
  return useMemo(() => filterSchemaOf(resource, labels, session, loaded), [resource, labels, session, loaded])
}

function filterField(
  filter: ResolvedFilter,
  session?: Parameters<AnyResource["sourceFor"]>[0],
  loaded: readonly Option[] = [],
): FilterField {
  const { label } = filter
  const all = filter.allLabel === undefined ? {} : { allLabel: filter.allLabel }
  const tokens = filter.tokens ?? []
  switch (filter.kind) {
    case FilterKind.select:
      return { kind: "options", label, options: [...tokens, ...(filter.options ?? [])], ...all }
    case FilterKind.multiSelect:
      return { kind: "options", label, options: [...tokens, ...(filter.options ?? [])], multiple: true }
    case FilterKind.boolean:
      return { kind: "boolean", label, ...all }
    case FilterKind.checkbox:
      return { kind: "boolean", label, checkbox: true }
    case FilterKind.dateRange:
      return { kind: "dateRange", label }
    case FilterKind.numberRange:
      return { kind: "number", label, operators: ["between", "gte", "lte"] }
    case FilterKind.resource: {
      const target = filter.resource?.()
      if (!target) return { kind: "text", label, search: { fields: [filter.key], op: "eq" } }
      if (filter.tokens) return { kind: "options", label, options: [...tokens, ...loaded], ...all }
      return remoteOption({
        ...all,
        label,
        source: target.sourceFor(session),
        getLabel: (row: unknown) => target.title(row),
      })
    }
    default:
      return { kind: "text", label, search: { fields: [filter.key], op: "contains" } }
  }
}

export { filterSchemaOf, useFilterSchema }
export type { LoadedOptions }
