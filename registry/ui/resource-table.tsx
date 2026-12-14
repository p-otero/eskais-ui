"use client"

import {
  ActionScope,
  Align,
  parentFilter,
  permitted,
  RelationDenied,
  ResourceAction,
  SelectionMode,
  refreshPolicy,
  shownRecord,
  type ColumnDef,
  type RefreshPolicy,
  type Resource,
  type View,
} from "@eskais/app-sdk"
import {
  useAgentSession,
  useHeldSource,
  useNewRows,
  useNewRowsCount,
  useResourceLayer,
  useView,
} from "@eskais/app-sdk/react"
import { notifyManager, useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import type { DataTableColumn } from "@/components/ui/data-table"
import { actionOf, allowedOnRows, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { editableCell } from "@/components/ui/resource-cell-edit"
import {
  chipLabels,
  pageOfLabel,
  panelLabels,
  rangeLabel,
  recordOwner,
  titleColumnKey,
  useCanRead,
  useRecordLink,
  useRelationLink,
  useResourceSource,
  viewPageController,
} from "@/components/ui/resource-kit"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
import { ResourceRowActions, type ResourceRowActionsProps } from "@/components/ui/resource-row-actions"
import { countedTarget, ResourceSelectionBar, SelectionBarVisibility } from "@/components/ui/resource-selection-bar"
import { ResourceTableToolbar } from "@/components/ui/resource-table-toolbar"
import type { ExporterOption } from "@/components/ui/resource-export"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import { ResourceSummary, resourceTotals } from "@/components/ui/resource-summary"
import {
  ServerDataTable,
  ServerDataTableFilterUi,
  ServerDataTableFooter,
  type ServerDataTableLabels,
} from "@/components/ui/server-data-table"
import { useNow } from "@/components/ui/use-now"
import { cellsForAgents, useResourceCellEdit } from "@/components/ui/resource-cell-editor"
import { pageKey } from "@/components/ui/use-server-data"
import { isRecord } from "@/lib/narrow"
import { type PageResult } from "@/lib/page-source"
import { cn } from "@/lib/utils"

const noActions: readonly ActionEntry[] = []
const noRows: readonly never[] = []

function rowActionsCell<T, Id, F>(props: ResourceRowActionsProps<T, Id, F>) {
  return <ResourceRowActions {...props} />
}

type ResourceTableProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view?: View<T, F, Id>
  filter?: Partial<F>
  columns?: readonly (string | ColumnDef<T>)[]
  /** Each an action, or `{ action, fields, form }` to open its input form with those fields. */
  actions?: readonly ActionEntry[] | false
  selection?: SelectionMode
  /**
   * Opening a row (a press on it, or Enter): the record's page by default, which the title's column links to; `false`
   * for a resource with no page per record.
   */
  onRowOpen?: ((row: T) => void) | false
  onRowEdit?: (row: T) => void
  /** Each row's actions as buttons in the row, not behind a menu: for a resource with no page per record. */
  inlineActions?: boolean
  /** Each row's "View history", for a resource with `audit.history`. Default true. */
  history?: boolean
  /** Each row's "Edit", to the record's edit page or `onRowEdit`. Default true; `false` leaves it out. */
  edit?: boolean
  /**
   * The views, columns and export at the end of the filters' row: `true` (default) shows them, `false` doesn't, and a
   * node of your own goes above the table in their place.
   */
  toolbar?: ReactNode
  /** The last control of the filters' row, like a New button in a list inside a record's page. */
  createButton?: ReactNode
  /**
   * How the filters show: `ServerDataTableFilterUi.chips` (default with filters besides the search), `search`,
   * `panel`, `bar` (each filter a labelled control, always visible) or `none`. Each stays in the view, in the URL.
   */
  filterUi?: ServerDataTableFilterUi
  /** A filter UI of your own in place of the built-in one, composed from `FilterSearch`, `FilterChips`, `FilterFields`. */
  filterToolbar?: ReactNode
  /**
   * The bar of bulk actions: `SelectionBarVisibility.whenSelected` (default) takes the place of the filters' row while
   * rows are selected, `SelectionBarVisibility.always` has a row of its own, its actions off with "0 selected".
   */
  selectionBar?: SelectionBarVisibility
  /**
   * Shows "Export CSV" (`true`, the default), a menu of `formats` (`{ formats: [ExportFormat.csv, ExportFormat.xlsx] }`),
   * or a `defineExport` of the resource; the view's filter, search, sort and shown columns go with it.
   */
  exporter?: ExporterOption<T, Id, F>
  pageSize?: number
  /** The footer's status: `ServerDataTableFooter.range` (default) "Showing 21–40 of 312", `ServerDataTableFooter.page` "Page 2 of 16", in the layer's language. */
  footer?: ServerDataTableFooter
  labels?: Partial<ServerDataTableLabels>
  /**
   * This table's own refresh policy over the resource's: reload on focus or reconnect, poll, stale time, and whether
   * new rows wait behind a "N new rows" button.
   */
  refresh?: RefreshPolicy
  className?: string
}

function ResourceNewRows({ count, label, onShow }: { count: number; label: string; onShow: () => void }) {
  return (
    <div data-slot="resource-new-rows" aria-live="polite" className="flex justify-center empty:hidden">
      {count > 0 ? (
        <Button variant="secondary" size="sm" onClick={onShow}>
          {label}
        </Button>
      ) : null}
    </div>
  )
}

/**
 * A resource's `ServerDataTable`. Its state lives in a view, in the URL; bulk actions can reach every row that
 * matches. Agents get the records, the list and each action.
 */
function ResourceTable<T, Id, F>({
  resource: resourceProp,
  view: viewProp,
  filter,
  columns: chosen,
  actions = noActions,
  selection: selectionProp,
  onRowOpen,
  onRowEdit,
  inlineActions = false,
  history = true,
  edit = true,
  toolbar = true,
  createButton,
  filterUi,
  filterToolbar,
  selectionBar,
  exporter = true,
  pageSize,
  footer,
  labels: labelOverrides,
  refresh,
  className,
}: ResourceTableProps<T, Id, F>) {
  const { labels, localeCode, session, router, resource, locale } = useResourceLayer(resourceProp)
  const agentSession = useAgentSession()
  const { view } = useView(resource, viewProp, pageSize === undefined ? undefined : { size: pageSize })
  const snapshot = view.getSnapshot()
  const other = resource.label(2)
  const scopeFilter = view.scopes.find((scope) => scope.id === snapshot.state.scope)?.filter
  const fixed = useMemo(
    () => ({ ...parentFilter(resource), ...view.options.baseFilter, ...scopeFilter, ...filter }),
    [resource, view, scopeFilter, filter],
  )
  const fixedKeys = useMemo(
    () => Object.keys({ ...parentFilter(resource), ...view.options.baseFilter, ...filter }),
    [resource, view, filter],
  )
  const canRead = useCanRead()
  const link = useRelationLink()
  const record = useRecordLink(resource)
  const all = useMemo(
    () =>
      permitted(resource.columns(chosen), session, resource).filter(
        (column) => !(column.relation?.denied === RelationDenied.hide && !canRead(column.relation.target())),
      ),
    [resource, chosen, canRead, session],
  )
  const visible = snapshot.state.columns ?? all.filter((column) => !column.hidden).map((column) => column.key)
  const editor = useResourceCellEdit(resource, all)
  const policy = refreshPolicy(resource, refresh)
  const source = useHeldSource(resource, useResourceSource(resource, fixed, visible), policy.newRows)
  const schema = useFilterSchema(resource, fixedKeys)
  const [controller] = useState(() => viewPageController(view, source))
  const controllerState = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const client = useQueryClient()
  const key = pageKey(source, controllerState.request)
  const held = useNewRows(key)
  const counted = useNewRowsCount(resource, key, {
    source: policy.newRowsCount,
    filter: controllerState.request.filter,
    interval: policy.interval,
  })
  const newRows = held.count + counted.count
  // Workaround: a query added to the cache while another component renders would set this one's state in that render;
  // `batchCalls` waits for it, as TanStack Query's own hooks do.
  const subscribeCache = useCallback(
    (listener: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(listener)),
    [client],
  )
  const readPage = () => client.getQueryData<PageResult<T>>(key)
  const page = useSyncExternalStore(subscribeCache, readPage, readPage)
  const rows = page?.items ?? noRows
  const total = page?.total
  const allowed = useMemo(() => {
    const on = (action: ResourceAction) => allowedOnRows(resource, action, rows, session)
    return { update: on(ResourceAction.update), remove: on(ResourceAction.remove), history: on(ResourceAction.history) }
  }, [resource, rows, session])
  const now = useNow()
  const rowActions = actions === false ? [] : actions
  const openRow =
    onRowOpen === false
      ? undefined
      : (onRowOpen ??
        (router
          ? (row: T) => {
              router.navigate(resource.paths.record(row))
            }
          : undefined))
  const toEdit = router
    ? (row: T) => {
        router.navigate(recordOwner(resource, row).paths.edit(resource.idOf(row)))
      }
    : undefined
  const editRow = edit ? (onRowEdit ?? toEdit) : undefined
  const mode = selectionProp ?? view.selectionMode
  const removable =
    resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed }) === true
  const selectable = mode !== SelectionMode.none && (selectionProp !== undefined || removable || rowActions.length > 0)

  const titleKey = onRowOpen === undefined ? titleColumnKey(resource, all, rows[0]) : undefined
  const tableColumns: DataTableColumn<T>[] = all
    .filter((column) => visible.includes(column.key))
    .map((column) => ({
      id: column.key,
      header: column.label,
      cell: (row: T) =>
        editableCell({ editor, column, row, title: resource.title(row), hint: labels.editCell }, (links) =>
          renderCell(column.key === titleKey ? { ...column, link: true } : column, row, {
            labels,
            locale: localeCode,
            now,
            canRead,
            ...(links ? { link, record } : {}),
          }),
        ),
      ...(column.sortField === undefined ? {} : { sortField: column.sortField }),
      ...(column.align === Align.end ? { align: "end" as const } : {}),
    }))
  const opensFromTitle =
    onRowOpen === undefined &&
    (rows.length === 0 ||
      all.some((column) => visible.includes(column.key) && (column.link === true || column.key === titleKey)))
  const hasRowActions =
    rowActions.some((entry) => actionOf(entry).scopes.includes(ActionScope.row)) ||
    (openRow !== undefined && !inlineActions && !opensFromTitle) ||
    (editRow !== undefined && allowed.update) ||
    allowed.remove ||
    (history && allowed.history)
  if (actions !== false && hasRowActions)
    tableColumns.push({
      id: "$actions",
      header: <span className="sr-only">{labels.actions}</span>,
      cell: (row: T) =>
        rowActionsCell({
          resource,
          row,
          actions: rowActions,
          onOpen: openRow,
          onEdit: editRow,
          inline: inlineActions,
          history,
        }),
      align: "end",
    })

  const pageIds = rows.map((row) => resource.idKey(resource.idOf(row)))
  const selected = pageIds.filter((id) => view.selection.has(id))
  const pageCount = total === undefined ? undefined : Math.max(1, Math.ceil(total / snapshot.state.size))
  const bulkTarget = () => countedTarget(view.selection.actionTarget(rows), view.selection.count(total))

  const keepsBar = selectable && selectionBar === SelectionBarVisibility.always
  const hasCreateButton = createButton !== undefined && createButton !== null
  const toolbarEnd = (
    <>
      {toolbar === true ? (
        <ResourceTableToolbar
          resource={resource}
          view={view}
          snapshot={snapshot}
          columns={all}
          visible={visible}
          exporter={exporter}
        />
      ) : null}
      {createButton}
    </>
  )
  const selectionToolbar =
    keepsBar || view.selection.count(total) !== 0 ? (
      <ResourceSelectionBar
        resource={resource}
        view={view}
        snapshot={snapshot}
        rows={rows}
        total={total}
        actions={rowActions}
        {...(selectionBar === undefined ? {} : { visibility: selectionBar })}
      />
    ) : undefined

  return (
    <ResourceAgent resource={resource} exporter={exporter} className={cn("gap-items", className)}>
      <ResourceViewAgent
        view={view}
        pageCount={pageCount}
        sortable={all.flatMap((column) => (column.sortField === undefined ? [] : [column.sortField]))}
        cells={
          editor &&
          cellsForAgents(editor, rows, (row) => resource.idKey(resource.idOf(row)), {
            labels,
            locale,
            session: agentSession,
            shown: (row) => (isRecord(row) ? shownRecord(resource, row) : row),
          })
        }
      />
      {rowActions.map(actionOf).map((action) => (
        <ResourceActionAgent key={action.id} action={action} resource={resource} selection={bulkTarget} />
      ))}
      {toolbar === true || toolbar === false ? null : toolbar}
      {keepsBar ? selectionToolbar : null}
      <ResourceNewRows
        count={newRows}
        label={counted.label(newRows) ?? labels.newRows(newRows, localeCode)}
        onShow={counted.count > 0 ? counted.show : held.apply}
      />
      <ServerDataTable
        label={other}
        source={source}
        refetchInterval={policy.interval}
        refetchOnWindowFocus={policy.onFocus}
        refetchOnReconnect={policy.onReconnect}
        staleTime={policy.staleTime}
        columns={tableColumns}
        filters={schema}
        filterUi={
          filterUi ?? (Object.keys(schema).length > 1 ? ServerDataTableFilterUi.chips : ServerDataTableFilterUi.search)
        }
        {...(filterToolbar === undefined ? {} : { toolbar: filterToolbar })}
        toolbarEnd={toolbar === true || hasCreateButton ? toolbarEnd : undefined}
        selectionToolbar={keepsBar ? undefined : selectionToolbar}
        footer={footer}
        renderSummary={(shown) => (
          <ResourceSummary resource={resource} summary={shown?.summary} loading={shown === undefined} />
        )}
        totals={resourceTotals(resource, all, { labels, locale: localeCode })}
        controller={controller}
        getRowLabel={(row) => resource.title(row)}
        onRowOpen={openRow}
        locale={localeCode}
        {...(selectable
          ? {
              selectable: true,
              selected,
              onSelectedChange: (next: string[]) => {
                for (const id of pageIds) {
                  const on = next.includes(id)
                  if (on !== view.selection.has(id)) view.selection.toggle(id, on)
                }
              },
            }
          : {})}
        labels={{
          errorTitle: labels.errorTitle(other),
          retry: labels.retry,
          emptyTitle: labels.empty(other),
          range: rangeLabel(labels),
          pageOf: pageOfLabel(labels),
          noResults: labels.noResults,
          loading: labels.loading,
          refreshing: labels.controls.refreshing,
          pageSize: labels.pageSize,
          pagination: () => labels.pagination(other),
          previousPage: labels.previousPage,
          nextPage: labels.nextPage,
          page: labels.page,
          loadMore: labels.loadMore,
          filters: () => labels.filters(other),
          searchPlaceholder: () => `${labels.search(other)}…`,
          chips: chipLabels(labels, other),
          panel: panelLabels(labels, other),
          selectRow: labels.selectRow,
          selectAll: labels.selectPage,
          totals: labels.lines.total,
          ...labelOverrides,
        }}
      />
    </ResourceAgent>
  )
}

export { ResourceTable, SelectionBarVisibility }
export type { ResourceTableProps }
