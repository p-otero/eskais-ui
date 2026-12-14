"use client"

import {
  ActionTargetKind,
  includeOf,
  RelationKind,
  resolveText,
  ResourceAction,
  searchKey,
  sessionScope,
  valueAt,
  type ActionTarget,
  type AnyResource,
  type DataLabels,
  type ResolvedField,
  type ResolvedColumn,
  type Resource,
  type Session,
  type Text,
  type View,
} from "@eskais/app-sdk"
import { relationContext, resourceSourceKey, useDataLayer } from "@eskais/app-sdk/react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, type ComponentType } from "react"

import { isDateInput, isDateRange, isNumberFilter, type FilterSchema, type FilterValues } from "@/lib/filter-schema"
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

function sourceOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  session: Session | undefined,
  fixedKey: string,
  reading?: { paths: readonly string[]; client: QueryClient },
): PageSource<T, FilterValues<FilterSchema>> {
  const base = reading
    ? resource.sourceFor({ session, paths: reading.paths, context: relationContext(reading.client, session) })
    : resource.sourceFor({ session })
  const parsed: unknown = JSON.parse(fixedKey)
  const extra: Record<string, unknown> = isRecord(parsed) ? parsed : {}
  return {
    key: resourceSourceKey(
      resource,
      extra,
      reading ? includeOf(resource.relations, reading.paths) : [],
      sessionScope(session),
    ),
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

/** A date control's words from the `DataLayer`'s labels. */
function dateLabels(labels: DataLabels) {
  const { date, time } = labels.controls
  return {
    clear: date.clear,
    previousMonth: date.previousMonth,
    nextMonth: date.nextMonth,
    start: date.start,
    end: date.end,
    time,
  }
}

/** The titles of the related records the row embeds under a relation field, by id: what its combobox shows at once. */
function embeddedTitles<T>(field: ResolvedField<T>, row: T | undefined): Record<string, string> | undefined {
  const relation = field.relation
  if (relation === undefined || !isRecord(row)) return undefined
  const target = relation.target()
  const titleOf = (record: unknown) => {
    const title: unknown = isRecord(record) ? target.title(record) : undefined
    return typeof title === "string" && title !== "" ? title : undefined
  }
  const held = row[relation.name]
  if (relation.kind === RelationKind.belongsTo) {
    const id = row[relation.key]
    const title = titleOf(held)
    return id === undefined || id === null || title === undefined ? undefined : { [target.idKey(id)]: title }
  }
  if (relation.kind !== RelationKind.manyToMany || !Array.isArray(held)) return undefined
  const entries = held.flatMap((record: unknown): [string, string][] => {
    const title = titleOf(record)
    return title === undefined ? [] : [[target.idKey(target.idOf(record)), title]]
  })
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

function useRelationLink(): RelationLinkMaker | undefined {
  const { router } = useDataLayer()
  return useMemo(
    () =>
      router
        ? (path: string) => ({
            href: router.href(path),
            follow: () => {
              router.navigate(path)
            },
          })
        : undefined,
    [router],
  )
}

/** The resource bound to the row's parent, for a resource with a `scope` that isn't bound yet; itself otherwise. */
function recordOwner<T, Id, F>(resource: Resource<T, Id, F>, row: T): Resource<T, Id, F> {
  const scope = resource.scope
  return scope && !resource.parent ? resource.at(isRecord(row) ? row[scope.key] : undefined) : resource
}

/** A row's own page (`resource.paths.record`) through the `DataLayer`'s router, for cells with `link`. */
function useRecordLink(resource: AnyResource) {
  const { router } = useDataLayer()
  return useMemo(
    () =>
      router
        ? (row: unknown) => {
            const path = resource.paths.record(row)
            return {
              href: router.href(path),
              follow: () => {
                router.navigate(path)
              },
            }
          }
        : undefined,
    [router, resource],
  )
}

/**
 * The column whose value is the record's title, which links to its page when no column says `link`. A column that
 * draws its own cell is left alone: it may hold a link or a button already.
 */
function titleColumnKey<T>(
  resource: { title: (row: T) => string },
  columns: readonly ResolvedColumn<T>[],
  row: T | undefined,
) {
  if (row === undefined || columns.some((column) => column.link === true)) return undefined
  const title = resource.title(row)
  return columns.find(
    (column) => column.cell === undefined && column.link !== false && valueAt(row, column.key) === title,
  )?.key
}

function useCanRead() {
  const { session } = useDataLayer()
  return useCallback(
    (target: AnyResource) => target.check(ResourceAction.get, undefined, { session }) === true,
    [session],
  )
}

function toneOf(name: string | undefined): Tone {
  return isOneOf(tones, name) ? name : Tone.neutral
}

type ShownRange = {
  from: number
  to: number
  total: { kind: string; value?: number }
  page?: number
  pageCount?: number
}

function rowRange(range: ShownRange) {
  return {
    from: range.from,
    to: range.to,
    total: range.total.kind === "none" ? undefined : range.total.value,
    estimate: range.total.kind === "estimate",
    page: range.page,
    pageCount: range.pageCount,
  }
}

function rangeLabel(labels: DataLabels) {
  return (range: ShownRange, locale?: string) => labels.range(rowRange(range), locale)
}

function pageOfLabel(labels: DataLabels) {
  return (range: ShownRange, locale?: string) => labels.pageOf(rowRange(range), locale)
}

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

function panelLabels(labels: DataLabels, other: string) {
  const { toolbar, reset, field } = chipLabels(labels, other)
  return { title: toolbar, apply: labels.applyFilters, reset, close: labels.close, field }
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
      view.setFilter(key, value)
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
    setSort: (sort: readonly SortSpec[]) => {
      view.setSort(sort)
    },
    toggleSort(field, options) {
      const current = view.getState().sort
      const existing = current.find((spec) => spec.field === field)
      const direction = options?.direction ?? (existing?.direction === "asc" ? "desc" : "asc")
      const spec = { field, direction }
      view.setSort(options?.additive === true ? [...current.filter((entry) => entry.field !== field), spec] : [spec])
    },
    setPageSize: (size) => {
      view.setSize(size)
    },
    setPage: (page) => view.setPage(page),
    next: () => view.setPage(view.getState().page + 1),
    previous: () => view.setPage(Math.max(1, view.getState().page - 1)),
    navigation: (result?: PageResult<unknown>, counted?: number) =>
      resolveNavigation(source.capabilities, "auto", totalOf(result, counted)),
    statusText(result, counted) {
      if (!result) return undefined
      const state = view.getState()
      const range = pageRange((state.page - 1) * state.size, result.items.length, totalOf(result, counted), state.size)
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
function useResolveText() {
  const { locale } = useDataLayer()
  return useCallback((text: Text | undefined) => resolveText(text, locale), [locale])
}

/** A definition's `icon` that draws here: a component taking a `className`, like lucide's. */
function isIcon(value: unknown): value is ComponentType<{ className?: string }> {
  return typeof value === "function" || (isRecord(value) && "$$typeof" in value)
}

function isScreen<Props>(value: unknown): value is ComponentType<Props> {
  return typeof value === "function"
}

/** The row of a one-row target: what a row-dependent label is worded for. */
function targetRow(target: ActionTarget<unknown>): unknown {
  return target.kind === ActionTargetKind.row ? target.row : undefined
}

export {
  dateLabels,
  embeddedTitles,
  chipLabels,
  pageOfLabel,
  panelLabels,
  rangeLabel,
  recordOwner,
  isIcon,
  isScreen,
  toneOf,
  targetRow,
  titleColumnKey,
  useCanRead,
  useRecordLink,
  useRelationLink,
  useResourceSource,
  useResolveText,
  viewPageController,
}
export type { RelationLinkMaker }
