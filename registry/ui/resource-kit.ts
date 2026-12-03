"use client"

import {
  FilterKind,
  searchKey,
  type AnyResource,
  type DataLabels,
  type Refusal,
  type ResolvedFilter,
  type Resource,
  type RouterAdapter,
  type View,
} from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useMemo } from "react"

import {
  defineFilters,
  remoteOption,
  type FilterField,
  type FilterSchema,
  type FilterValues,
} from "@/lib/filter-schema"
import { assumeType, isOneOf, isRecord } from "@/lib/narrow"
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

/** A resource's `PageSource` with every call carrying the `DataLayer`'s session, and a fixed filter if given. */
function useResourceSource<T, Id, F>(
  resource: Resource<T, Id, F>,
  fixed?: Partial<F>,
): PageSource<T, FilterValues<FilterSchema>> {
  const { session } = useDataLayer()
  const key = JSON.stringify(fixed ?? {})
  return useMemo(() => {
    const base = resource.sourceFor(session)
    const extra: Record<string, unknown> = isRecord(fixed) ? fixed : {}
    const hasFixed = Object.keys(extra).length > 0
    const source: PageSource<T, FilterValues<FilterSchema>> = {
      key: hasFixed ? [...base.key, "fixed", key] : base.key,
      getId: (row) => base.getId(row),
      capabilities: base.capabilities,
      fetchPage: (request, context) =>
        // Workaround: the table's filter values are the resource's filter, keyed by the same names.
        base.fetchPage(
          { ...request, filter: assumeType<F & { q?: string }>({ ...request.filter, ...extra }) },
          context,
        ),
      ...(base.fetchTotal
        ? {
            fetchTotal: (filter: FilterValues<FilterSchema>, context: { signal: AbortSignal }) =>
              // Workaround: as above, the table's filter values are the resource's filter.
              base.fetchTotal!(assumeType<F & { q?: string }>({ ...filter, ...extra }), context),
          }
        : {}),
    }
    return source
    // oxlint-disable-next-line react/exhaustive-deps -- `fixed` is compared by its JSON, `key`
  }, [resource, session, key])
}

/** The filters as a `defineFilters` schema for `ServerDataTable` and `ServerList`: search, declared filters, deleted. */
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

/** A tone name from a column's `tones`, or `neutral` for one Eskais UI doesn't know. */
function toneOf(name: string | undefined): Tone {
  return isOneOf(tones, name) ? name : Tone.neutral
}

function pathOf(to: UrlLocation) {
  const query = to.params.toString()
  return `${to.path || "/"}${query === "" ? "" : `?${query}`}`
}

/** The app's `RouterAdapter` as Eskais UI's `UrlRouter`, for `routerUrlState` and `createUrlParam`. */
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

/** A reason to show, from a check's answer. */
function reasonOf(answer: true | Refusal) {
  return answer === true ? undefined : answer.reason
}

type Values = FilterValues<FilterSchema>

const searchDelay = 250

/**
 * A view as the `PageController` `ServerDataTable` and `ServerList` take: the view keeps the state and the URL, the
 * table drives it. Search text waits for typing to pause before it reaches the view.
 */
function viewPageController<T, Id, F>(
  view: View<T, F, Id>,
  source: { capabilities: PageSource<T, Values>["capabilities"] },
): PageController<Values> {
  let searchText: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let cached: { from: unknown; text: string | undefined; state: PageControllerState<Values> } | undefined

  const filterOf = (filter: Partial<F>, search: string): Values => {
    const values: Record<string, unknown> = { ...(isRecord(filter) ? filter : {}) }
    if (search !== "") values[searchKey] = search
    // Workaround: a view's filter is keyed by the resource's filter names, which the schema declares.
    return assumeType<Values>(values)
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
    // Workaround: the table's values without the search text are the resource's filter.
    return { filter: assumeType<Partial<F>>(rest), search: typeof search === "string" ? search : "" }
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

export { filterSchemaOf, reasonOf, toneOf, toUrlRouter, useResourceSource, viewPageController }
