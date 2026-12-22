"use client"

import {
  ActionScope,
  Align,
  ResourceAction,
  TargetKind,
  type ColumnDef,
  type RefreshPolicy,
  type View,
  type ListableResource,
} from "@eskais/app-sdk"
import { parentFilter, pathsOf, refreshPolicy, seenRecord } from "@eskais/app-sdk/blocks"
import { SelectionMode } from "@eskais/app-sdk"
import { RelationDenied } from "@eskais/app-sdk"
import { useAgentSession } from "@eskais/app-sdk/react"
import { useHeldSource, useNewRows, useNewRowsCount, type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { useResourceLayer, useView } from "@eskais/app-sdk/react"
import { notifyManager, useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import type { DataTableColumn } from "@/components/ui/data-table"
import {
  actionOf,
  allowedOnRows,
  appActions,
  SelectionBarVisibility,
  type BulkActionEntry,
  type RowActionEntry,
} from "@/components/ui/resource-action-entry"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { columnValue, renderCell } from "@/components/ui/resource-cell"
import {
  permitted,
  recordOwner,
  titleColumnKey,
  useCanRead,
  useRecordLink,
  useRelationLink,
  useResourceSource,
  viewPageController,
} from "@/components/ui/resource-kit"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
import { cellPlace, sortValueOf } from "@/components/ui/resource-table-cells"
import { ResourceNewRows } from "@/components/ui/resource-new-rows"
import type { ExporterOption } from "@/components/ui/resource-export"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import { ResourceSummary, resourceTotals } from "@/components/ui/resource-summary"
import {
  offersOnRows,
  ResourceTableActions,
  rowActionsCell,
  TableSelectionBar,
} from "@/components/ui/resource-table-actions"
import { preloadTable } from "@/components/ui/resource-table-preload"
import { useHydrating } from "@/components/ui/use-lazy-module"
import { tableLabels } from "@/components/ui/resource-table-labels"
import { ResourceTableTools } from "@/components/ui/resource-table-tools"
import {
  ServerDataTable,
  ServerDataTableFilterUi,
  ServerDataTableFooter,
  type ServerDataTableLabels,
} from "@/components/ui/server-data-table"
import { useNow } from "@/components/ui/use-now"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { agentCellsOnArrival, cellEditParts, useResourceCellEdit } from "@/components/ui/use-resource-cell-edit"
import { pageKey } from "@/components/ui/use-server-data"
import { type PageResult } from "@/lib/page-source"
import { cn } from "@/lib/utils"

const noActions: readonly never[] = []
const noRows: readonly never[] = []

const noTarget = { kind: TargetKind.none } as const

type ResourceTableProps<T, Id, F> = {
  resource: ListableResource<T, Id, F>
  view?: View<T, F, Id>
  filter?: Partial<F>
  columns?: readonly (string | ColumnDef<T>)[]
  /**
   * Each row's menu: the app's actions, or `{ action, fields, form }` to open an input form with those fields. The
   * resource's own are listed by their verb: `ResourceAction.update`, `ResourceAction.remove`, `ResourceAction.history`.
   * Rows with no page of their own, where those would be, have them without listing. `false` leaves out the menu.
   */
  rowActions?: readonly RowActionEntry[] | false
  /**
   * What the selected rows can do: the app's bulk actions, and `ResourceAction.remove` for Delete. Rows are selected only
   * while the session sees one of these.
   */
  bulkActions?: readonly BulkActionEntry[]
  selection?: SelectionMode
  /**
   * Opening a row (a press on it, or Enter): the record's page by default, which the title's column links to; `false`
   * for a resource with no page per record.
   */
  onRowOpen?: ((row: T) => void) | false
  onRowEdit?: (row: T) => void
  /** Each row's actions as buttons in the row, not behind a menu: for a resource with no page per record. */
  inlineActions?: boolean
  /** "View history" among a row's own actions, for a resource with `audit.history`. Default true. */
  history?: boolean
  /** "Edit" among a row's own actions, to the record's edit page or `onRowEdit`. Default true; `false` leaves it out. */
  edit?: boolean
  /** A bar of your own, above the table. */
  toolbar?: ReactNode
  /** The menu that shows and hides columns, at the end of the filters' row. Default false. */
  columnMenu?: boolean
  /** The picker of saved views and presets, with "Save view": by default when the view declares `presets`. */
  savedViews?: boolean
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
   * Shows "Export CSV" (`true`), a menu of `formats` (`{ formats: [ExportFormat.csv, ExportFormat.xlsx] }`), or a
   * `defineExport` of the resource; the view's filter, search, sort and shown columns go with it. Default none.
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
} & ActionOverrides

/**
 * A resource's `ServerDataTable`. Its state lives in a view, in the URL; bulk actions can reach every row that
 * matches. Agents get the records, the list and each action.
 */
function ResourceTable<T, Id, F>({
  resource: resourceProp,
  view: viewProp,
  filter,
  columns: chosen,
  rowActions = noActions,
  bulkActions = noActions,
  selection: selectionProp,
  onRowOpen,
  onRowEdit,
  inlineActions = false,
  history = true,
  edit = true,
  toolbar,
  columnMenu = false,
  savedViews: savedViewsProp,
  createButton,
  filterUi,
  filterToolbar,
  selectionBar,
  exporter = false,
  pageSize,
  footer,
  labels: labelOverrides,
  refresh,
  className,
  ...overrides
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
      permitted(resource.columns(chosen), session).filter(
        (column) => !(column.relation?.denied === RelationDenied.hide && !canRead(column.relation.target())),
      ),
    [resource, chosen, canRead, session],
  )
  const visible = snapshot.state.columns ?? all.filter((column) => !column.hidden).map((column) => column.key)
  // Spec: an agent reads the amounts of the columns left out too, in their currency, which a path names.
  const shownPaths = [
    ...pathsOf(visible.map((name) => all.find((column) => column.key === name) ?? { key: name })),
    ...all.flatMap((column) => column.reads ?? []).filter((path) => path.includes(".")),
  ]
  const policy = refreshPolicy(resource, refresh)
  const source = useHeldSource(resource, useResourceSource(resource, fixed, shownPaths), policy.newRows)
  const schema = useFilterSchema(resource, fixedKeys)
  const [controller] = useState(() => viewPageController(view, source))
  const controllerState = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const client = useQueryClient()
  const hydrating = useHydrating()
  const savedViews = savedViewsProp ?? view.presets.length > 0
  const exports = exporter !== false && resource.visibleFor(ResourceAction.export, undefined, { session })
  const filtersAs =
    filterUi ?? (Object.keys(schema).length > 1 ? ServerDataTableFilterUi.chips : ServerDataTableFilterUi.search)
  const preload = {
    client,
    source,
    request: controllerState.request,
    tools: { savedViews, columnMenu, exports },
    ...(filterToolbar === undefined ? { filterUi: filtersAs } : {}),
  }
  const { cells, chosen: choosing, cellsOnArrival, failed: editFailed } = useResourceCellEdit(resource, all)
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
  const rowEntries = rowActions === false ? noActions : rowActions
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
  const bulkApp = appActions(bulkActions)
  const selectable =
    mode !== SelectionMode.none &&
    (selectionProp !== undefined ||
      bulkApp.some((entry) => actionOf(entry).visibleFor(noTarget, { session })) ||
      (bulkActions.includes(ResourceAction.remove) &&
        resource.visibleFor(ResourceAction.remove, undefined, { session })))

  const titleKey = onRowOpen === undefined ? titleColumnKey(resource, all, rows[0]) : undefined
  const tableColumns: DataTableColumn<T>[] = all
    .filter((column) => visible.includes(column.key))
    .map((column) => ({
      id: column.key,
      header: column.label,
      cell: (row: T) => {
        const atRest = (links: boolean) =>
          renderCell(column.key === titleKey ? { ...column, link: true } : column, row, {
            labels,
            reader: { session, locale },
            locale: localeCode,
            now,
            canRead,
            ...(links ? { link, record } : {}),
          })
        if (cells === undefined) return choosing.has(column.key) ? cellPlace(atRest(true)) : atRest(true)
        const cell = { editor: cells.editor, column, row, title: resource.title(row), hint: labels.editCell }
        return cells.editableCell(cell, atRest)
      },
      ...(column.sortField === undefined ? {} : { sortField: column.sortField }),
      ...(column.sortsLoaded !== true ? {} : { sortValue: (row: T) => sortValueOf(columnValue(column, row)) }),
      ...(column.align === Align.end ? { align: "end" as const } : {}),
    }))
  const rowApp = appActions(rowEntries).filter((entry) => actionOf(entry).scope === ActionScope.row)
  const opensRecord = openRow !== undefined && openRow !== editRow
  // Spec: a record's own actions are on its page; a row that opens none has them in its menu.
  const lists = (verb: RowActionEntry) => !opensRecord || rowEntries.includes(verb)
  const own = {
    edit: editRow !== undefined && lists(ResourceAction.update),
    remove: lists(ResourceAction.remove),
    history: history && lists(ResourceAction.history),
  }
  const hasRowActions =
    (own.edit && allowed.update) ||
    (own.remove && allowed.remove) ||
    (own.history && allowed.history) ||
    offersOnRows(rowApp, rows, session)
  if (rowActions !== false && hasRowActions)
    tableColumns.push({
      id: "$actions",
      header: <span className="sr-only">{labels.actions}</span>,
      cell: (row: T) =>
        rowActionsCell({
          resource,
          row,
          actions: rowApp,
          onEdit: own.edit ? editRow : undefined,
          inline: inlineActions,
          history: own.history,
          remove: own.remove,
          ...overrides,
        }),
      align: "end",
    })

  const pageIds = rows.map((row) => resource.idKey(resource.idOf(row)))
  const selected = pageIds.filter((id) => view.selection.has(id))
  const pageCount = total === undefined ? undefined : Math.max(1, Math.ceil(total / snapshot.state.size))
  const bulkTarget = () => view.selection.on(rows, total)

  const keepsBar = selectable && selectionBar === SelectionBarVisibility.always
  const hasCreateButton = createButton !== undefined && createButton !== null
  const hasTools = columnMenu || savedViews || exports
  const agentActions = [...new Map([...rowApp, ...bulkApp].map(actionOf).map((action) => [action.id, action])).values()]
  const withMenu = rowActions !== false && hasRowActions
  if (page === undefined) {
    const actions = { menu: withMenu, selection: selectable, agents: agentActions.length > 0 }
    preloadTable({ ...preload, actions, hydrating })
  }
  const agentCells = ({ editor, cellsForAgents }: Pick<NonNullable<typeof cells>, "editor" | "cellsForAgents">) =>
    cellsForAgents(editor, rows, (row) => resource.idKey(resource.idOf(row)), {
      labels,
      locale,
      session: agentSession,
      shown: (row) => seenRecord(resource, row, agentSession),
    })
  const toolbarEnd = (
    <>
      {hasTools ? (
        <ResourceTableTools
          resource={resource}
          view={view}
          snapshot={snapshot}
          columns={all}
          visible={visible}
          savedViews={savedViews}
          columnMenu={columnMenu}
          exporter={exports ? exporter : false}
        />
      ) : null}
      {createButton}
    </>
  )
  const selectionToolbar =
    keepsBar || view.selection.count(total) !== 0 ? (
      <TableSelectionBar
        resource={resource}
        view={view}
        rows={rows}
        total={total}
        actions={bulkActions}
        {...(selectionBar === undefined ? {} : { visibility: selectionBar })}
        {...overrides}
      />
    ) : undefined

  return (
    <ResourceAgent resource={resource} exporter={exporter} className={cn("gap-items", className)}>
      <ResourceViewAgent
        view={view}
        pageCount={pageCount}
        sortable={all.flatMap((column) => (column.sortField === undefined ? [] : [column.sortField]))}
        cells={
          cells
            ? agentCells(cells)
            : cellsOnArrival &&
              agentCellsOnArrival(async () => agentCells(await cellsOnArrival()), all, { labels, locale })
        }
      />
      <ResourceTableActions
        hasRowActions={withMenu}
        selectable={selectable}
        actions={agentActions}
        resource={resource}
        selection={bulkTarget}
      />
      {editFailed ? <LazyRetry modules={cellEditParts} labels={labels} /> : null}
      {toolbar}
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
        filterUi={filtersAs}
        {...(filterToolbar === undefined ? {} : { toolbar: filterToolbar })}
        toolbarEnd={hasTools || hasCreateButton ? toolbarEnd : undefined}
        selectionToolbar={keepsBar ? undefined : selectionToolbar}
        footer={footer}
        renderSummary={(shown) => (
          <ResourceSummary resource={resource} summary={shown?.summary} loading={shown === undefined} />
        )}
        totals={resourceTotals(resource, all, { labels, reader: { session, locale }, locale: localeCode })}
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
          ...tableLabels(labels, other),
          ...labelOverrides,
        }}
      />
    </ResourceAgent>
  )
}

export { ResourceTable, SelectionBarVisibility }
export type { ResourceTableProps }
