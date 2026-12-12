"use client"

import {
  Align,
  parentFilter,
  permitted,
  RelationDenied,
  ResourceAction,
  SelectionMode,
  refreshPolicy,
  resolveText,
  type ColumnDef,
  type RefreshPolicy,
  type ResolvedColumn,
  type Resource,
  type View,
  type Locale,
} from "@eskais/app-sdk"
import {
  useAgentSession,
  useHeldSource,
  useNewRows,
  useNewRowsCount,
  useResourceLayer,
  useView,
} from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import type { DataTableColumn } from "@/components/ui/data-table"
import { actionOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { editableCell, resourceCellLabels, type ResourceCellLabels } from "@/components/ui/resource-cell-edit"
import {
  chipLabels,
  pageOfLabel,
  rangeLabel,
  recordOwner,
  useCanRead,
  useRecordLink,
  useRelationLink,
  useResourceSource,
  viewPageController,
} from "@/components/ui/resource-kit"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
import { ResourceRowActions, type ResourceRowActionsProps } from "@/components/ui/resource-row-actions"
import {
  countedTarget,
  ResourceSelectionBar,
  ResourceTableToolbar,
  SelectionBarVisibility,
} from "@/components/ui/resource-table-toolbar"
import type { ExporterOption } from "@/components/ui/resource-export"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import {
  ServerDataTable,
  ServerDataTableFilterUi,
  ServerDataTableFooter,
  type ServerDataTableLabels,
} from "@/components/ui/server-data-table"
import { useNow } from "@/components/ui/use-now"
import { cellsForAgents, useResourceCellEdit } from "@/components/ui/resource-cell-editor"
import { pageKey } from "@/components/ui/use-server-data"
import { type PageResult } from "@/lib/page-source"
import { cn } from "@/lib/utils"

const noActions: readonly ActionEntry[] = []
const noRows: readonly never[] = []

function rowActionsCell<T, Id, F>(props: ResourceRowActionsProps<T, Id, F>) {
  return <ResourceRowActions {...props} />
}

/**
 * A column of the table: `editable: true` edits the cell in place with the field's editor (text, textarea, email,
 * number or currency), through the resource's update op.
 */
type ResourceTableColumn<T> = ColumnDef<T> & { editable?: boolean }

type ResourceTableProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view?: View<T, F, Id>
  filter?: Partial<F>
  columns?: readonly (string | ResourceTableColumn<T>)[]
  /** The editable cells' screen-reader hint. */
  cellLabels?: Partial<ResourceCellLabels>
  /** Each an action, or `{ action, fields, form }` to open its input form with those fields. */
  actions?: readonly ActionEntry[] | false
  selection?: SelectionMode
  /** Opening a row (Enter, a double press): the record's page by default; `false` for a resource with no page per record. */
  onRowOpen?: ((row: T) => void) | false
  onRowEdit?: (row: T) => void
  /** Each row's actions as buttons in the row, not behind a menu: for a resource with no page per record. */
  inlineActions?: boolean
  /** Each row's "View history", for a resource with `audit.history`. Default true. */
  history?: boolean
  /** Each row's "Edit", to the record's edit page or `onRowEdit`. Default true; `false` leaves it out. */
  edit?: boolean
  /** The bar of views, columns and export: `true` (default) the bar, `false` none, or a node of your own in its place. */
  toolbar?: ReactNode
  /**
   * How the filters show: `ServerDataTableFilterUi.chips` (default with filters besides the search), `search`,
   * `panel`, `bar` (each filter a labelled control, always visible) or `none`. Each stays in the view, in the URL.
   */
  filterUi?: ServerDataTableFilterUi
  /** A filter UI of your own in place of the built-in one, composed from `FilterSearch`, `FilterChips`, `FilterFields`. */
  filterToolbar?: ReactNode
  /**
   * The bar of bulk actions above the table: `SelectionBarVisibility.whenSelected` (default) while rows are selected,
   * `SelectionBarVisibility.always` also with none, its actions off and "0 selected".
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

function resolveColumns<T, Id, F>(
  resource: Resource<T, Id, F>,
  chosen: ResourceTableProps<T, Id, F>["columns"],
  i18n: Locale | undefined,
) {
  const all = resource.columns()
  if (!chosen) return all
  return chosen.flatMap((entry): ResolvedColumn<T>[] => {
    const key = typeof entry === "string" ? entry : entry.key
    const base = all.find((column) => column.key === key) ?? { key, label: key, kind: "text" as const, hidden: false }
    if (typeof entry === "string") return [base]
    return [
      {
        ...base,
        ...(entry.label === undefined ? {} : { label: resolveText(entry.label, i18n) }),
        ...(entry.as === undefined ? {} : { kind: entry.as }),
        ...(entry.tones === undefined ? {} : { tones: entry.tones }),
        ...(entry.cell === undefined ? {} : { cell: entry.cell }),
        ...(entry.hidden === undefined ? {} : { hidden: entry.hidden }),
        ...(entry.align === undefined ? {} : { align: entry.align }),
        ...(entry.link === undefined ? {} : { link: entry.link }),
        ...(entry.currency === undefined ? {} : { currency: entry.currency }),
        ...(entry.sortable === true
          ? { sortField: key }
          : typeof entry.sortable === "string"
            ? { sortField: entry.sortable }
            : {}),
      },
    ]
  })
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
  filterUi,
  filterToolbar,
  selectionBar,
  exporter = true,
  pageSize,
  footer,
  labels: labelOverrides,
  cellLabels,
  refresh,
  className,
}: ResourceTableProps<T, Id, F>) {
  const { labels, localeCode: locale, session, router, resource, i18n } = useResourceLayer(resourceProp)
  const agentSession = useAgentSession()
  const { view } = useView(resource, viewProp, pageSize === undefined ? undefined : { size: pageSize })
  const snapshot = view.getSnapshot()
  const other = resource.label(2)
  const scopeFilter = view.scopes.find((scope) => scope.id === snapshot.state.scope)?.filter
  const fixed = useMemo(
    () => ({ ...parentFilter(resource), ...view.options.baseFilter, ...scopeFilter, ...filter }),
    [resource, view, scopeFilter, filter],
  )
  const canRead = useCanRead()
  const link = useRelationLink()
  const record = useRecordLink(resource)
  const all = useMemo(
    () =>
      permitted(resolveColumns(resource, chosen, i18n), session, resource).filter(
        (column) => !(column.relation?.denied === RelationDenied.hide && !canRead(column.relation.target())),
      ),
    [resource, chosen, canRead, i18n, session],
  )
  const visible = snapshot.state.columns ?? all.filter((column) => !column.hidden).map((column) => column.key)
  const editableKeys = useMemo(
    () => (chosen ?? []).flatMap((entry) => (typeof entry !== "string" && entry.editable === true ? [entry.key] : [])),
    [chosen],
  )
  const editor = useResourceCellEdit(resource, editableKeys)
  const cellText = { ...resourceCellLabels, ...cellLabels }
  const policy = refreshPolicy(resource, refresh)
  const source = useHeldSource(resource, useResourceSource(resource, fixed, visible), policy.newRows)
  const schema = useFilterSchema(resource)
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
  const subscribeCache = useCallback((listener: () => void) => client.getQueryCache().subscribe(listener), [client])
  const readPage = () => client.getQueryData<PageResult<T>>(key)
  const page = useSyncExternalStore(subscribeCache, readPage, readPage)
  const rows = page?.items ?? noRows
  const total = page?.total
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

  const tableColumns: DataTableColumn<T>[] = all
    .filter((column) => visible.includes(column.key))
    .map((column) => ({
      id: column.key,
      header: column.label,
      cell: (row: T) =>
        editableCell({ editor, column, row, title: resource.title(row), labels: cellText }, (shown) =>
          renderCell(shown, row, { labels, locale, now, link, canRead, record }),
        ),
      ...(column.sortField === undefined ? {} : { sortField: column.sortField }),
      ...(column.align === Align.end ? { align: "end" as const } : {}),
    }))
  if (actions !== false)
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
            locale: i18n,
            session: agentSession,
          })
        }
      />
      {rowActions.map(actionOf).map((action) => (
        <ResourceActionAgent key={action.id} action={action} resource={resource} selection={bulkTarget} />
      ))}
      {toolbar === true ? (
        <ResourceTableToolbar
          resource={resource}
          view={view}
          snapshot={snapshot}
          columns={all}
          visible={visible}
          exporter={exporter}
        />
      ) : toolbar === false ? null : (
        toolbar
      )}
      <ResourceSelectionBar
        resource={resource}
        view={view}
        snapshot={snapshot}
        rows={rows}
        total={total}
        actions={rowActions}
        {...(selectionBar === undefined || !selectable ? {} : { visibility: selectionBar })}
      />
      <ResourceNewRows
        count={newRows}
        label={counted.label(newRows) ?? labels.newRows(newRows, locale)}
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
        footer={footer}
        controller={controller}
        getRowLabel={(row) => resource.title(row)}
        onRowOpen={openRow}
        locale={locale}
        {...(selectable
          ? {
              selectable: true,
              selection: selected,
              onSelectionChange: (next: string[]) => {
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
          noResults: labels.empty(other),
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
          selectRow: labels.selectRow,
          selectAll: labels.selectPage,
          ...labelOverrides,
        }}
      />
    </ResourceAgent>
  )
}

export { ResourceTable, SelectionBarVisibility }
export type { ResourceTableColumn, ResourceTableProps }
