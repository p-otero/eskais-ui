"use client"

import type { ChangeDetails } from "@ui-sdk/core"
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import {
  createDataTableController,
  DataTable,
  type DataTableColumn,
  type DataTableProps,
  type DataTableSort,
} from "@/components/ui/data-table"
import { DataState } from "@/components/ui/data-state"
import { LazyFilterPanel } from "@/components/ui/filter-panel-lazy"
import { countActiveFilters } from "@/components/ui/filter-rules"
import { FilterScope } from "@/components/ui/filter-scope"
import { FilterSearch } from "@/components/ui/filter-search"
import {
  ServerDataTableFilterUi,
  ServerTableFilters,
  statusTextOf,
  ServerDataTableFooter,
  ServerTableNavigation,
  ServerTablePageSize,
  serverDataTableLabels,
  tableLabelsOf,
  type ServerDataTableLabels,
} from "@/components/ui/server-data-table-parts"
import type { RefetchTrigger } from "@/components/ui/server-data-options"
import { addsUp } from "@/components/ui/server-data-queries"
import { usePageController, useServerInfinite, useServerPage } from "@/components/ui/use-server-data"
import { useDelayedFlag, useLoadedSort, useReachEnd } from "@/components/ui/use-server-table"
import { searchFieldOf, type FilterSchema, type FilterValues } from "@/lib/filter-schema"
import { assumeType } from "@/lib/narrow"
import { createUrlCodec } from "@/lib/filter-url"
import { SortMode, type PageCodecLike, type PageController, type UrlHistory } from "@/lib/page-controller"
import {
  isPagePosition,
  Navigation,
  pageCountOf,
  pageRange,
  resolveNavigation,
  TotalKind,
  type NavigationMode,
  type PageResult,
  type PageSource,
  type SortSpec,
} from "@/lib/page-source"
import type { UrlGrammar } from "@/lib/url-grammar"
import type { UrlStateAdapter } from "@/lib/url-state"
import { useLocale } from "@/lib/locale"
import { RequestStatus } from "@/lib/request-status"
import { cn } from "@/lib/utils"

type ServerTableUrlState<S extends FilterSchema = FilterSchema> = {
  adapter: UrlStateAdapter
  /** Prefixes the table's params, for two tables on one page. */
  prefix?: string
  history?: UrlHistory
  format?: "fields" | "encoded"
  /** Param names and values, sort syntax, page style and base for a URL a spec fixed: `createUrlCodec`'s `grammar`. */
  grammar?: UrlGrammar<FilterValues<S>>
  /** A codec of your own instead of `createUrlCodec`'s; `prefix`, `format` and `grammar` are then unused. */
  codec?: PageCodecLike<FilterValues<S>>
}

type ServerDataTableProps<T, S extends FilterSchema> = Pick<
  DataTableProps<T>,
  | "getRowLabel"
  | "selectable"
  | "selected"
  | "defaultSelected"
  | "onSelectedChange"
  | "onRowOpen"
  | "virtualize"
  | "estimateSize"
  | "loadingRows"
  | "tableClassName"
> & {
  /** Names the table, for screen readers and agents. */
  label: string
  source: PageSource<T, FilterValues<S>>
  /** Give a column `sortField` to sort it on the server. */
  columns: readonly DataTableColumn<T>[]
  filters?: S
  /**
   * The built-in filter UI: `"search"` (default when the schema has a text field), `"chips"` (search and
   * `FilterChips`), `"panel"` (search and a `FilterPanel` beside the table, a sheet on narrow screens) or `"bar"`
   * (every filter always visible above the table, each a labelled control: `FilterFields`). Ignored with `toolbar`.
   */
  filterUi?: ServerDataTableFilterUi
  /** Filter UIs of your own, composed from the parts; they find the schema and controller from the table. */
  toolbar?: ReactNode
  /** Controls at the end of the filters' row: a view picker, columns, an export. */
  toolbarEnd?: ReactNode
  /** What to do with the selected rows. It takes the place of the filters' row, so the table below doesn't move. */
  selectionToolbar?: ReactNode
  /**
   * What the answer says over every row that matches, between the filters and the table: a sentence, figures. It gets
   * the page shown, the previous one while the next loads, and `undefined` before the first.
   */
  renderSummary?: (page: PageResult<T> | undefined) => ReactNode
  /** The table's last row, by column id, from the page as `renderSummary` gets it: `(page) => ({ amount: money(page?.summary) })`. */
  totals?: (page: PageResult<T> | undefined) => Readonly<Record<string, ReactNode>> | undefined
  defaultFilters?: FilterValues<S>
  defaultSort?: readonly SortSpec[]
  /** `"multi"`: Shift+click adds a column to the sort. Default `"single"`. */
  sortMode?: SortMode
  pageSize?: number
  pageSizes?: readonly number[]
  /** Default `"auto"`: page numbers with an exact total, previous and next without, load more for a cursor. */
  navigation?: NavigationMode
  /**
   * What the footer's status says after each load: `ServerDataTableFooter.range` (default) the rows shown, "Showing 21–40 of 312"
   * (`labels.range`); `"page"` the page, "Page 2 of 16" (`labels.pageOf`). Loading more always shows the range.
   */
  footer?: ServerDataTableFooter
  /** Keeps filters, sort and page in the URL: `hashUrlState()`, `historyUrlState()` or your router's adapter. */
  urlState?: UrlStateAdapter | ServerTableUrlState<S>
  /**
   * Reloads the shown rows every so many ms while the document is visible, as the hooks' `refetchInterval`: the rows
   * stay, unmarked, and the status announces nothing. Default false.
   */
  refetchInterval?: number | false
  /** Keeps polling while the document is hidden, as the hooks' `refetchIntervalInBackground`. Default false. */
  refetchIntervalInBackground?: boolean
  /** Reloads stale rows when the window gets focus, as the hooks' `refetchOnWindowFocus`; otherwise the client's. */
  refetchOnWindowFocus?: RefetchTrigger
  /** Reloads stale rows when the browser is back online; otherwise the client's. */
  refetchOnReconnect?: RefetchTrigger
  /** How long the rows count as fresh, in ms; otherwise the client's. */
  staleTime?: number
  /** A controller of your own, from `usePageController`, to drive the table from outside. */
  controller?: PageController<FilterValues<S>>
  labels: ServerDataTableLabels
  /** Formats the counts, dates and numbers it shows; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  className?: string
}

const toDirection = { asc: "ascending", desc: "descending" } as const
const fromDirection = { ascending: "asc", descending: "desc" } as const
const noSort: readonly SortSpec[] = []
const defaultPageSizes: readonly number[] = [10, 25, 50, 100]

function urlOptions<S extends FilterSchema>(
  urlState: ServerDataTableProps<unknown, S>["urlState"],
  schema: S,
  defaults: { size: number; sort: readonly SortSpec[] },
) {
  if (!urlState) return undefined
  const options: ServerTableUrlState<S> = "adapter" in urlState ? urlState : { adapter: urlState }
  const codec =
    options.codec ??
    createUrlCodec(schema, {
      prefix: options.prefix,
      format: options.format,
      defaults,
      ...(options.grammar ? { grammar: options.grammar } : {}),
    })
  return { adapter: options.adapter, codec, history: options.history }
}

/**
 * A DataTable over a `PageSource`: the server filters, sorts and pages. Loading, error with retry and empty come
 * from `DataState`; the rows of the previous page stay while the next loads, and a polite status says what is
 * shown after each load. Filters, sort and page can live in the URL.
 */
function ServerDataTable<T, S extends FilterSchema = Record<never, never>>({
  label,
  source,
  columns,
  filters,
  filterUi,
  toolbar,
  toolbarEnd,
  selectionToolbar,
  renderSummary,
  totals,
  defaultFilters,
  defaultSort = noSort,
  sortMode = "single",
  pageSize = 25,
  pageSizes = defaultPageSizes,
  navigation: navigationMode = "auto",
  footer = ServerDataTableFooter.range,
  urlState,
  refetchInterval = false,
  refetchIntervalInBackground = false,
  refetchOnWindowFocus,
  refetchOnReconnect,
  staleTime,
  controller: controllerProp,
  labels: labelOverrides,
  locale: localeProp,
  className,
  tableClassName,
  ...tableProps
}: ServerDataTableProps<T, S>) {
  const labels = { ...serverDataTableLabels, ...labelOverrides }
  const locale = useLocale(localeProp)
  // Workaround: without `filters` the schema is empty, which TypeScript can't confirm is an `S` for a generic `S`.
  const schema = filters ?? assumeType<S>({})
  const searchKey = searchFieldOf(schema)
  const [url] = useState(() =>
    controllerProp ? undefined : urlOptions(urlState, schema, { size: pageSize, sort: defaultSort }),
  )
  const own = usePageController<T, FilterValues<S>>(source, {
    filter: defaultFilters,
    sort: defaultSort,
    sortMode,
    pageSize,
    pageSizes,
    navigation: navigationMode,
    search: searchKey === undefined ? undefined : { key: searchKey as keyof FilterValues<S> & string },
    url,
  })
  const controller = controllerProp ?? own.controller
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const [tableController] = useState(createDataTableController)
  const [panelOpen, setPanelOpen] = useState(false)
  const panelTrigger = useRef<HTMLButtonElement>(null)

  const accumulating = addsUp(source, navigationMode)
  const poll = {
    refetchInterval,
    refetchIntervalInBackground,
    ...(refetchOnWindowFocus === undefined ? {} : { refetchOnWindowFocus }),
    ...(refetchOnReconnect === undefined ? {} : { refetchOnReconnect }),
    ...(staleTime === undefined ? {} : { staleTime }),
  }
  const paged = useServerPage(source, state.request, { enabled: !accumulating, navigation: navigationMode, ...poll })
  const more = useServerInfinite(
    source,
    { filter: state.filter, sort: state.sort, size: state.size },
    { enabled: accumulating, ...poll },
  )
  const view = accumulating ? more : paged
  const page = accumulating ? more.pages[0] : paged.result
  const navigation = accumulating ? resolveNavigation(source.capabilities, navigationMode) : paged.navigation
  const reachEnd = useReachEnd(more.loadMore, navigation === Navigation.infinite && more.hasMore && !more.isFetching)

  const cursorMode = !isPagePosition(state.request.position)
  const index = cursorMode ? state.cursorIndex + 1 : state.page
  const pageCount =
    navigation === Navigation.pages && view.total.kind === TotalKind.exact
      ? pageCountOf(view.total.value, state.size)
      : index + (paged.result?.hasMore ? 1 : 0)
  const fitsOnePage =
    footer !== ServerDataTableFooter.page &&
    view.total.kind === TotalKind.exact &&
    pageCount <= 1 &&
    view.total.value <= Math.min(...controller.pageSizes)
  const offset = accumulating ? 0 : (index - 1) * state.size
  const range = pageRange(offset, view.items.length, view.total, accumulating ? undefined : state.size)
  const slow = useDelayedFlag(view.isFetching && !view.isPolling, JSON.stringify(state.request))
  const byPage = footer === ServerDataTableFooter.page && !accumulating
  const statusText = statusTextOf(labels, { status: view.status, slow, range, byPage, locale })

  const goToPage = (next: number) => {
    if (navigation === Navigation.pages || (!cursorMode && Math.abs(next - index) !== 1)) controller.setPage(next)
    else if (next > index) controller.next(paged.result)
    else if (next < index) controller.previous(paged.result)
  }

  const [loadedSort, setLoadedSort] = useLoadedSort<DataTableSort>(state.sort)
  const fieldOf = new Map(columns.flatMap((column) => (column.sortField ? [[column.sortField, column.id]] : [])))
  const sorts: DataTableSort[] = state.sort.flatMap((spec) => {
    const columnId = fieldOf.get(spec.field)
    return columnId ? [{ columnId, direction: toDirection[spec.direction] }] : []
  })
  const onSortChange = (next: DataTableSort | null, details: ChangeDetails) => {
    const column = columns.find((each) => each.id === next?.columnId)
    setLoadedSort(column?.sortField === undefined && column?.sortValue !== undefined ? next : null)
    if (!next) {
      controller.setSort([])
      return
    }
    const field = column?.sortField
    if (!field) return
    const event = details.event
    if (sortMode === SortMode.multi && event instanceof MouseEvent && event.shiftKey) {
      controller.toggleSort(field, { additive: true })
      return
    }
    controller.setSort([{ field, direction: fromDirection[next.direction] }])
  }

  const table = (rows: readonly T[], loading: boolean, empty?: ReactNode) => (
    <DataTable
      {...tableProps}
      label={label}
      rows={rows}
      columns={columns}
      getRowId={(row) => source.getId(row)}
      controller={tableController}
      manual
      pageSize={state.size}
      pageCount={accumulating ? 1 : pageCount}
      page={accumulating ? 1 : index}
      onPageChange={(next) => {
        goToPage(next)
      }}
      sort={loadedSort ?? sorts[0] ?? null}
      secondarySorts={loadedSort === null ? sorts.slice(1) : []}
      onSortChange={onSortChange}
      loading={loading}
      loadingRows={tableProps.loadingRows ?? Math.min(state.size, 25)}
      fetching={view.isFetching && !view.isPolling && !loading}
      empty={empty}
      labels={tableLabelsOf(labels)}
      totals={totals?.(page)}
      renderPagination={() => null}
      tableClassName={tableClassName}
    />
  )

  const ui =
    toolbar === undefined
      ? (filterUi ?? (searchKey ? ServerDataTableFilterUi.search : ServerDataTableFilterUi.none))
      : "custom"
  const search = searchKey ? <FilterSearch /> : null
  const filterContent =
    ui === "custom" ? (
      toolbar
    ) : ui === ServerDataTableFilterUi.none ? null : (
      <ServerTableFilters
        ui={ui}
        search={search}
        labels={labels}
        locale={locale}
        panelTrigger={panelTrigger}
        panelOpen={panelOpen}
        onPanelOpenChange={setPanelOpen}
        activeCount={countActiveFilters(schema, state.filter)}
      />
    )

  const filterScope = filters && filterContent && (
    <FilterScope
      schema={schema}
      controller={controller}
      label={labels.filters(label)}
      searchPlaceholder={labels.searchPlaceholder(label)}
      className={cn(
        "flex min-w-0 grow basis-80 flex-wrap gap-items",
        ui === ServerDataTableFilterUi.bar ? "items-end" : "items-center",
      )}
    >
      {filterContent}
    </FilterScope>
  )
  const bar = (filterScope || toolbarEnd) && (
    <div
      data-slot="server-data-table-toolbar"
      className={cn(
        "flex min-w-0 flex-wrap gap-items",
        ui === ServerDataTableFilterUi.bar ? "items-end" : "items-center",
        selectionToolbar && "invisible",
      )}
    >
      {filterScope}
      {toolbarEnd && (
        <div data-slot="server-data-table-toolbar-end" className="ms-auto flex flex-wrap items-center gap-items">
          {toolbarEnd}
        </div>
      )}
    </div>
  )

  return (
    <div data-slot="server-data-table" className={cn("flex w-full min-w-0 flex-col gap-items", className)}>
      {(bar || selectionToolbar) && (
        <div className="grid min-w-0 items-center *:col-start-1 *:row-start-1">
          {bar}
          {selectionToolbar}
        </div>
      )}
      {view.status === RequestStatus.error ? null : renderSummary?.(page)}
      <div className="flex min-w-0 items-start gap-section">
        <div className="flex min-w-0 flex-1 flex-col gap-items">
          <DataState
            status={view.status}
            data={view.status === RequestStatus.success ? view.items : undefined}
            error={view.error}
            onRetry={view.retry}
            labels={labels}
            loading={table([], true)}
            empty={table([], false, labels.emptyTitle)}
          >
            {(rows) => table(rows, false)}
          </DataState>
          {navigation === Navigation.infinite && (
            <div ref={reachEnd} aria-hidden="true" data-slot="server-data-table-end" />
          )}
          <div
            data-slot="server-data-table-footer"
            className="flex flex-wrap items-center justify-between gap-items narrow:flex-col narrow:items-stretch"
          >
            <output aria-live="polite" className="min-h-5 text-body-sm text-muted-foreground tabular-nums">
              {statusText}
            </output>
            <div className="flex flex-wrap items-center gap-items narrow:justify-between">
              {!accumulating && !fitsOnePage && (
                <ServerTablePageSize
                  locale={locale}
                  size={state.size}
                  sizes={controller.pageSizes}
                  onSizeChange={(size) => {
                    controller.setPageSize(size)
                  }}
                  label={labels.pageSize}
                />
              )}
              <ServerTableNavigation
                label={label}
                navigation={navigation}
                page={index}
                pageCount={pageCount}
                onPageChange={goToPage}
                empty={
                  fitsOnePage ||
                  view.status === RequestStatus.error ||
                  (view.status === RequestStatus.success && view.items.length === 0)
                }
                hasMore={more.hasMore}
                loadingMore={more.isLoadingMore}
                onLoadMore={more.loadMore}
                labels={labels}
              />
            </div>
          </div>
        </div>
        {filters && ui === ServerDataTableFilterUi.panel && (
          <LazyFilterPanel
            locale={locale}
            schema={schema}
            controller={controller}
            open={panelOpen}
            onOpenChange={setPanelOpen}
            returnFocus={() => panelTrigger.current}
            labels={labels.panel}
            className="self-start overflow-hidden rounded-surface border"
          />
        )}
      </div>
    </div>
  )
}

export { ServerDataTable, ServerDataTableFilterUi, ServerDataTableFooter }
export type { ServerDataTableLabels, ServerDataTableProps, ServerTableUrlState }
