"use client"

import {
  FilterKind,
  format,
  type AnyResource,
  type DataLabels,
  type Locale,
  type Option,
  type ResolvedFilter,
  type Session,
} from "@eskais/app-sdk"
import { filterAmount, relatedTitleOf, searchKey } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { resourceOptionsQuery } from "@eskais/app-sdk/blocks/react"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { useQueries } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import { filterControlOf } from "@/components/ui/field-parts"
import { resolveFormMessage } from "@/components/ui/form-messages"
import { permitted } from "@/components/ui/resource-kit"
import { defineFilters, remoteOption, type FilterField, type FilterSchema, type NumberUnit } from "@/lib/filter-schema"

type LoadedOptions = Readonly<Record<string, readonly Option[]>>

/** A resource's filters as a block's `FilterSchema`; `loaded` holds the rows of resource filters with tokens. */
function filterSchemaOf(
  resource: AnyResource,
  labels: DataLabels,
  session?: Session,
  loaded: LoadedOptions = {},
): FilterSchema {
  const fields: Record<string, FilterField> = {}
  if (resource.searchable) fields[searchKey] = { kind: "text", label: labels.search(resource.label(2)) }
  for (const filter of permitted(resource.filters(), session))
    fields[filter.key] = {
      ...filterField(filter, session, loaded[filter.key], amountUnit(filter, labels, resource.locale), resource.locale),
      control: filterControlOf(filter.ui),
    }
  if (resource.softDelete)
    fields.deleted = { kind: "boolean", label: labels.showDeleted, trueLabel: labels.yes, falseLabel: labels.no }
  return defineFilters(fields)
}

const tokenResource = (filter: ResolvedFilter) =>
  filter.kind === FilterKind.resource && filter.tokens !== undefined ? filter.resource?.() : undefined

const relationOf = ({ relation }: ResolvedFilter, target: AnyResource) => relation ?? { target: () => target }

function tokenReads(resource: AnyResource, session: Session | undefined) {
  return permitted(resource.filters(), session).flatMap((filter) => {
    const target = tokenResource(filter)
    return target ? [{ key: filter.key, target, relation: relationOf(filter, target) }] : []
  })
}

function useLoadedOptions(resource: AnyResource): LoadedOptions {
  const layer = useDataLayer()
  const combine = useCallback(
    (results: readonly { data?: { rows: readonly unknown[] } | undefined }[]): LoadedOptions =>
      Object.fromEntries(
        tokenReads(resource, layer.session).map(({ key, target, relation }, index) => [
          key,
          (results[index]?.data?.rows ?? []).map((row) => ({
            value: target.idKey(target.idOf(row)),
            label: relatedTitleOf(relation, row, { session: layer.session, locale: layer.locale }),
          })),
        ]),
      ),
    [resource, layer.session, layer.locale],
  )
  return useQueries({
    queries: tokenReads(resource, layer.session).map(({ target }) => resourceOptionsQuery(target, {}, layer)),
    combine,
  })
}

const noKeys: readonly string[] = []

function useFilterSchema(resource: AnyResource, fixed: readonly string[] = noKeys): FilterSchema {
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const loaded = useLoadedOptions(resource)
  return useMemo(() => {
    const schema = filterSchemaOf(resource, labels, session, loaded)
    if (fixed.length === 0) return schema
    const isFixed = (key: string) => {
      const relation = resource.relations[key]
      return fixed.includes(key) || (relation !== undefined && "key" in relation && fixed.includes(relation.key))
    }
    return Object.fromEntries(Object.entries(schema).filter(([key]) => !isFixed(key)))
  }, [resource, labels, session, loaded, fixed])
}

function amountUnit(filter: ResolvedFilter, labels: DataLabels, locale: Locale | undefined): NumberUnit | undefined {
  if (filter.minorUnits !== true) return undefined
  const { decimals, shown, stored, text } = filterAmount(format(locale ?? "en"), filter)
  return {
    shown,
    stored,
    text,
    problem: (typed) =>
      Number.isInteger(stored(typed))
        ? undefined
        : resolveFormMessage(
            { code: "decimals", params: { max: decimals }, field: filter.key, label: filter.label },
            labels.issues,
          ),
  }
}

function filterField(
  filter: ResolvedFilter,
  session: Session | undefined,
  loaded: readonly Option[] = [],
  unit?: NumberUnit,
  locale?: Locale,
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
      return { kind: "number", label, operators: ["between", "gte", "lte"], ...(unit ? { unit } : {}) }
    case FilterKind.resource: {
      const target = filter.resource?.()
      if (!target) return { kind: "text", label, search: { fields: [filter.key], op: "eq" } }
      if (filter.tokens) return { kind: "options", label, options: [...tokens, ...loaded], ...all }
      const relation = relationOf(filter, target)
      return remoteOption({
        ...all,
        multiple: filter.multiple === true,
        label,
        source: target.sourceFor({ session }),
        getLabel: (row: unknown) => relatedTitleOf(relation, row, { session, locale }),
      })
    }
    default:
      return { kind: "text", label, search: { fields: [filter.key], op: "contains" } }
  }
}

export { filterSchemaOf, useFilterSchema }
export type { LoadedOptions }
