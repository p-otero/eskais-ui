"use client"

import {
  FilterKind,
  includeOf,
  resolveText,
  ResourceAction,
  searchKey,
  warnInDevelopment,
  type AnyResource,
  type DataLabels,
  type Refusal,
  type ResolvedFilter,
  type Resource,
  type RouterAdapter,
  type Session,
  type Text,
  type View,
} from "@eskais/app-sdk"
import { resourceDetailKey, resourceSourceKey, useDataLayer } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, type ComponentType } from "react"

import {
  defineFilters,
  isDateInput,
  isDateRange,
  isNumberFilter,
  remoteOption,
  type FilterField,
  type FilterSchema,
  type FilterValues,
} from "@/lib/filter-schema"
import { isOneOf, isRecord, isStringArray } from "@/lib/narrow"
import type { PageController, PageControllerState } from "@/lib/page-controller"
import {
  pageRange,
  resolveNavigation,
  totalOf,
  type PageRequest,
  type PageResult,
  type PageSource,
  type SortSpec,
} from "@/lib/page-source"
import { Tone, tones } from "@/lib/tone"
import type { UrlLocation, UrlRouter } from "@/lib/url-router"

function relationContext(client: QueryClient, session: Session | undefined) {
  return {
    known: (target: AnyResource, id: string) => client.getQueryData(resourceDetailKey(target, id)),
    seed: (target: AnyResource, record: unknown) => {
      client.setQueryData(resourceDetailKey(target, target.idKey(target.idOf(record))), record)
    },
    warn: warnInDevelopment,
    canRead: (target: AnyResource) => target.check(ResourceAction.get, undefined, session) === true,
  }
}

function sourceOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  session: Session | undefined,
  fixedKey: string,
  reading?: { paths: readonly string[]; client: QueryClient },
): PageSource<T, FilterValues<FilterSchema>> {
  const base = reading
    ? resource.sourceFor(session, { paths: reading.paths, context: relationContext(reading.client, session) })
    : resource.sourceFor(session)
  const parsed: unknown = JSON.parse(fixedKey)
  const extra: Record<string, unknown> = isRecord(parsed) ? parsed : {}
  return {
    key: resourceSourceKey(resource, extra, reading ? includeOf(resource.relations, reading.paths) : []),
    getId: (row) => base.getId(row),
    capabilities: base.capabilities,
    fetchPage: (request, context) =>
      base.fetchPage({ ...request, filter: resource.filterOf({ ...request.filter, ...extra }) }, context),
    ...(base.fetchTotal
      ? {
          fetchTotal: (filter: FilterValues<FilterSchema>, context: { signal: AbortSignal }) =>
            base.fetchTotal!(resource.filterOf({ ...filter, ...extra }), context),
        }
      : {}),
  }
}

/**
 * A resource's source for a block. With `paths` (the columns shown), each page asks the server to embed their
 * relations and reads the rest in batches, through the query cache: a record already read isn't read again, and
 * each one read is cached for its page.
 */
function useResourceSource<T, Id, F>(
  resource: Resource<T, Id, F>,
  fixed?: Partial<F>,
  paths?: readonly string[],
): PageSource<T, FilterValues<FilterSchema>> {
  const { session } = useDataLayer()
  const client = useQueryClient()
  const fixedKey = JSON.stringify(fixed ?? {})
  const pathsKey = paths === undefined ? "" : paths.join("|")
  return useMemo(
    () => sourceOf(resource, session, fixedKey, pathsKey === "" ? undefined : { paths: pathsKey.split("|"), client }),
    [resource, session, fixedKey, pathsKey, client],
  )
}

/** A related record's link through the DataLayer's router: its href, and a navigation without a reload. */
function useRelationLink(): RelationLinkMaker | undefined {
  const { router } = useDataLayer()
  return useMemo(
    () => (router ? (path: string) => ({ href: router.href(path), follow: () => router.navigate(path) }) : undefined),
    [router],
  )
}

/** Whether the session may read a resource's records, for relation columns and comboboxes. */
function useCanRead() {
  const { session } = useDataLayer()
  return useCallback((target: AnyResource) => target.check(ResourceAction.get, undefined, session) === true, [session])
}

function filterSchemaOf(
  resource: AnyResource,
  labels: DataLabels,
  session?: Parameters<AnyResource["sourceFor"]>[0],
): FilterSchema {
  const fields: Record<string, FilterField> = {}
  if (resource.searchable) fields[searchKey] = { kind: "text", label: labels.search(resource.label(2)) }
  for (const filter of resource.filters()) fields[filter.key] = filterField(filter, session)
  if (resource.softDelete)
    fields.deleted = { kind: "boolean", label: labels.showDeleted, trueLabel: labels.yes, falseLabel: labels.no }
  return defineFilters(fields)
}

function filterField(filter: ResolvedFilter, session?: Parameters<AnyResource["sourceFor"]>[0]): FilterField {
  const { label } = filter
  switch (filter.kind) {
    case FilterKind.select:
      return { kind: "options", label, options: filter.options ?? [] }
    case FilterKind.multiSelect:
      return { kind: "options", label, options: filter.options ?? [], multiple: true }
    case FilterKind.boolean:
      return { kind: "boolean", label }
    case FilterKind.dateRange:
      return { kind: "dateRange", label }
    case FilterKind.numberRange:
      return { kind: "number", label, operators: ["between", "gte", "lte"] }
    case FilterKind.resource: {
      const target = filter.resource?.()
      if (!target) return { kind: "text", label, search: { fields: [filter.key], op: "eq" } }
      return remoteOption({
        label,
        source: target.sourceFor(session),
        getLabel: (row: unknown) => target.title(row),
      })
    }
    default:
      return { kind: "text", label, search: { fields: [filter.key], op: "contains" } }
  }
}

function toneOf(name: string | undefined): Tone {
  return isOneOf(tones, name) ? name : Tone.neutral
}

function pathOf(to: UrlLocation) {
  const query = to.params.toString()
  return `${to.path || "/"}${query === "" ? "" : `?${query}`}`
}

function toUrlRouter(router: RouterAdapter): UrlRouter {
  const read = (): UrlLocation => {
    const location = router.location()
    return { path: location.pathname, params: new URLSearchParams(location.search) }
  }
  return {
    read,
    navigate: (to, options) => router.navigate(pathOf(to), options),
    href: (to) => router.href(pathOf(to)),
    subscribe: (listener) => router.subscribe(listener),
  }
}

/** The page-status `range` the server tables and lists take, from the dictionary's `range`. */
function rangeLabel(labels: DataLabels) {
  return (range: { from: number; to: number; total: { kind: string; value?: number } }, locale?: string) =>
    labels.range(
      {
        from: range.from,
        to: range.to,
        total: range.total.kind === "none" ? undefined : range.total.value,
        estimate: range.total.kind === "estimate",
      },
      locale,
    )
}

/** The filter chips' and fields' text, from the dictionary. */
function chipLabels(labels: DataLabels, other: string) {
  const { filters } = labels.controls
  return {
    addFilter: labels.addFilter,
    reset: labels.resetFilters,
    remove: labels.removeFilter,
    toolbar: labels.filters(other),
    yes: labels.yes,
    no: labels.no,
    chip: filters.chip,
    selected: filters.selected,
    field: {
      any: filters.any,
      yes: labels.yes,
      no: labels.no,
      from: filters.from,
      to: filters.to,
      min: filters.min,
      max: filters.max,
      value: filters.value,
      comparison: filters.comparison,
      operators: filters.operators,
    },
  }
}

function reasonOf(answer: true | Refusal) {
  return answer === true ? undefined : answer.reason
}

type Values = FilterValues<FilterSchema>

const searchDelay = 250

function isFilterValue(value: unknown): value is NonNullable<Values[string]> {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    isStringArray(value) ||
    isNumberFilter(value) ||
    isDateRange(value) ||
    isDateInput(value)
  )
}

function viewPageController<T, Id, F>(
  view: View<T, F, Id>,
  source: { capabilities: PageSource<T, Values>["capabilities"] },
): PageController<Values> {
  let searchText: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let cached: { from: unknown; text: string | undefined; state: PageControllerState<Values> } | undefined

  const filterOf = (filter: Partial<F>, search: string): Values => {
    const values: Values = {}
    for (const [key, value] of Object.entries(isRecord(filter) ? filter : {})) {
      if (isFilterValue(value)) values[key] = value
    }
    if (search !== "") values[searchKey] = search
    return values
  }

  const getState = (): PageControllerState<Values> => {
    const state = view.getState()
    if (cached && cached.from === state && cached.text === searchText) return cached.state
    const filter = filterOf(state.filter, state.search)
    const request: PageRequest<Values> = { filter, sort: state.sort, size: state.size, position: { page: state.page } }
    const next: PageControllerState<Values> = {
      filter,
      sort: state.sort,
      size: state.size,
      page: state.page,
      cursor: null,
      direction: "forward",
      cursorIndex: 0,
      searchText: searchText ?? state.search,
      request,
    }
    cached = { from: state, text: searchText, state: next }
    return next
  }

  const commitSearch = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (searchText === undefined) return
    const text = searchText
    searchText = undefined
    view.setSearch(text)
  }

  const split = (values: Values) => {
    const { [searchKey]: search, ...rest } = isRecord(values) ? values : {}
    return { filter: view.resource.filterOf(rest), search: typeof search === "string" ? search : "" }
  }

  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }

  return {
    getState,
    subscribe(listener) {
      listeners.add(listener)
      const stop = view.subscribe(listener)
      return () => {
        listeners.delete(listener)
        stop()
      }
    },
    pageSizes: [10, 25, 50, 100],
    setFilter(next) {
      const values = typeof next === "function" ? next(getState().filter) : next
      const { filter, search } = split(values)
      searchText = undefined
      view.setState({ filter, search })
    },
    setFilterValue(key, value) {
      if (key === searchKey) {
        searchText = undefined
        view.setSearch(typeof value === "string" ? value : "")
        return
      }
      view.setFilter(String(key), value)
    },
    resetFilters() {
      searchText = undefined
      view.setState({ filter: {}, search: "" })
    },
    setSearch(text, options) {
      searchText = text
      notify()
      if (options?.immediate === true) commitSearch()
      else {
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(commitSearch, searchDelay)
      }
    },
    flushSearch: commitSearch,
    setSort: (sort: readonly SortSpec[]) => view.setSort(sort),
    toggleSort(field, options) {
      const current = view.getState().sort
      const existing = current.find((spec) => spec.field === field)
      const direction = options?.direction ?? (existing?.direction === "asc" ? "desc" : "asc")
      const spec = { field, direction }
      view.setSort(options?.additive === true ? [...current.filter((entry) => entry.field !== field), spec] : [spec])
    },
    setPageSize: (size) => view.setSize(size),
    setPage: (page) => view.setPage(page),
    next: () => view.setPage(view.getState().page + 1),
    previous: () => view.setPage(Math.max(1, view.getState().page - 1)),
    navigation: (result?: PageResult<unknown>, counted?: number) =>
      resolveNavigation(source.capabilities, "auto", totalOf(result, counted)),
    statusText(result, counted) {
      if (!result) return undefined
      const state = view.getState()
      const range = pageRange((state.page - 1) * state.size, result.items.length, totalOf(result, counted))
      return range ? `${String(range.from)}–${String(range.to)}` : undefined
    },
    connect: () => () => {},
    dispose() {
      if (timer !== undefined) clearTimeout(timer)
    },
  }
}

type RelationLinkMaker = (path: string) => { href: string; follow: () => void }

/** A `define…`'s text (a string, `msg(…)` or a function of `t`) in the `DataLayer`'s locale. */
function useText() {
  const { i18n } = useDataLayer()
  return useCallback((text: Text | undefined) => resolveText(text, i18n), [i18n])
}

/** Whether the resource's `routes` replaces a screen with a component (React's, in the blocks). */
function isScreen<Props>(value: unknown): value is ComponentType<Props> {
  return typeof value === "function"
}

export {
  chipLabels,
  relationContext,
  filterSchemaOf,
  rangeLabel,
  reasonOf,
  isScreen,
  toneOf,
  toUrlRouter,
  useCanRead,
  useRelationLink,
  useResourceSource,
  useText,
  viewPageController,
}
export type { RelationLinkMaker }
