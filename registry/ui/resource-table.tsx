"use client"

import {
  Align,
  ResourceAction,
  SelectionMode,
  type ColumnDef,
  type ResolvedColumn,
  type Resource,
  type View,
} from "@eskais/app-sdk"
import { useDataLayer, useView } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"

import type { DataTableColumn } from "@/components/ui/data-table"
import { ResourceActionAgent, type AnyAction } from "@/components/ui/resource-actions"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { filterSchemaOf, useResourceSource, viewPageController } from "@/components/ui/resource-kit"
import { ResourceRowActions, type ResourceRowActionsProps } from "@/components/ui/resource-row-actions"
import { ResourceSelectionBar, ResourceTableToolbar } from "@/components/ui/resource-table-toolbar"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import { ServerDataTable, type ServerDataTableLabels } from "@/components/ui/server-data-table"
import { useNow } from "@/components/ui/use-now"
import { pageKey } from "@/components/ui/use-server-data"
import { type PageResult } from "@/lib/page-source"
import { cn } from "@/lib/utils"

const noActions: readonly AnyAction[] = []
const noRows: readonly never[] = []

function rowActionsCell<T, Id, F>(props: ResourceRowActionsProps<T, Id, F>) {
  return <ResourceRowActions {...props} />
}

type ResourceTableProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** The list's state; one of its own (in the URL) by default. */
  view?: View<T, F, Id>
  /** A fixed filter that doesn't show, like a master-detail's `{ customerId }`. */
  filter?: Partial<F>
  /** A subset of the columns by key, or overrides. */
  columns?: readonly (string | ColumnDef<T>)[]
  /** Actions for a row's menu and the selection bar; `false` drops the row menu. */
  actions?: readonly AnyAction[] | false
  selection?: SelectionMode
  /** Opening a row (Enter, a double press): the record's page by default. */
  onRowOpen?: (row: T) => void
  onRowEdit?: (row: T) => void
  /** `false` hides saved views, columns and export; a node replaces them. */
  toolbar?: boolean | ReactNode
  /** Shows "Export CSV". Default true. */
  exporter?: boolean
  /** Rows per page. */
  pageSize?: number
  labels?: Partial<ServerDataTableLabels>
  className?: string
}

function resolveColumns<T, Id, F>(resource: Resource<T, Id, F>, chosen: ResourceTableProps<T, Id, F>["columns"]) {
  const all = resource.columns()
  if (!chosen) return all
  return chosen.flatMap((entry): ResolvedColumn<T>[] => {
    const key = typeof entry === "string" ? entry : entry.key
    const base = all.find((column) => column.key === key) ?? { key, label: key, kind: "text" as const, hidden: false }
    if (typeof entry === "string") return [base]
    return [
      {
        ...base,
        ...(entry.label === undefined ? {} : { label: entry.label }),
        ...(entry.as === undefined ? {} : { kind: entry.as }),
        ...(entry.tones === undefined ? {} : { tones: entry.tones }),
        ...(entry.cell === undefined ? {} : { cell: entry.cell }),
        ...(entry.hidden === undefined ? {} : { hidden: entry.hidden }),
        ...(entry.align === undefined ? {} : { align: entry.align }),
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
 * A resource's table: `ServerDataTable` over its source, with its search and filters, saved views, a column picker,
 * CSV export, a menu per row (open, edit, the row's actions, delete) and a selection bar whose bulk actions reach
 * "every row that matches". The state lives in a view, in the URL. Agents get the records, the list and each action.
 */
function ResourceTable<T, Id, F>({
  resource,
  view: viewProp,
  filter,
  columns: chosen,
  actions = noActions,
  selection: selectionProp,
  onRowOpen,
  onRowEdit,
  toolbar = true,
  exporter = true,
  pageSize,
  labels: labelOverrides,
  className,
}: ResourceTableProps<T, Id, F>) {
  const { labels, locale, session, router } = useDataLayer()
  const { view, snapshot } = useView(resource, viewProp, pageSize === undefined ? undefined : { size: pageSize })
  const other = resource.label(2)
  const scopeFilter = view.scopes.find((scope) => scope.id === snapshot.state.scope)?.filter
  const fixed = useMemo(() => ({ ...view.options.baseFilter, ...scopeFilter, ...filter }), [view, scopeFilter, filter])
  const source = useResourceSource(resource, fixed)
  const schema = useMemo(() => filterSchemaOf(resource, labels, session), [resource, labels, session])
  const [controller] = useState(() => viewPageController(view, source))
  const controllerState = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const client = useQueryClient()
  const key = pageKey(source, controllerState.request)
  const subscribeCache = useCallback((listener: () => void) => client.getQueryCache().subscribe(listener), [client])
  const readPage = () => client.getQueryData<PageResult<T>>(key)
  const page = useSyncExternalStore(subscribeCache, readPage, readPage)
  const rows = page?.items ?? noRows
  const total = page?.total
  const now = useNow()
  const all = useMemo(() => resolveColumns(resource, chosen), [resource, chosen])
  const visible = snapshot.state.columns ?? all.filter((column) => !column.hidden).map((column) => column.key)
  const rowActions = actions === false ? [] : actions
  const openRow =
    onRowOpen ?? (router ? (row: T) => router.navigate(resource.paths.detail(resource.idOf(row))) : undefined)
  const editRow =
    onRowEdit ?? (router ? (row: T) => router.navigate(resource.paths.edit(resource.idOf(row))) : undefined)
  const mode = selectionProp ?? view.selectionMode
  const removable = resource.check(ResourceAction.remove, undefined, session, labels.notAllowed) === true
  const selectable = mode !== SelectionMode.none && (removable || rowActions.length > 0)

  const tableColumns: DataTableColumn<T>[] = all
    .filter((column) => visible.includes(column.key))
    .map((column) => ({
      id: column.key,
      header: column.label,
      cell: (row: T) => renderCell(column, row, { labels, locale, now }),
      ...(column.sortField === undefined ? {} : { sortField: column.sortField }),
      ...(column.align === Align.end ? { align: "end" as const } : {}),
    }))
  if (actions !== false)
    tableColumns.push({
      id: "$actions",
      header: <span className="sr-only">{labels.actions}</span>,
      cell: (row: T) => rowActionsCell({ resource, row, actions: rowActions, onOpen: openRow, onEdit: editRow }),
      align: "end",
    })

  const pageIds = rows.map((row) => resource.idKey(resource.idOf(row)))
  const selected = pageIds.filter((id) => view.selection.has(id))
  const pageCount = total === undefined ? undefined : Math.max(1, Math.ceil(total / snapshot.state.size))

  return (
    <ResourceAgent resource={resource} className={cn("gap-items", className)}>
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
      />
      <ServerDataTable
        label={other}
        source={source}
        columns={tableColumns}
        filters={schema}
        filterUi={Object.keys(schema).length > 1 ? "chips" : "search"}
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
          range: (range, rangeLocale) =>
            labels.range(
              {
                from: range.from,
                to: range.to,
                total: range.total.kind === "none" ? undefined : range.total.value,
                estimate: range.total.kind === "estimate",
              },
              rangeLocale,
            ),
          noResults: labels.empty(other),
          loading: labels.loading,
          pageSize: labels.pageSize,
          pagination: () => labels.pagination(other),
          previousPage: labels.previousPage,
          nextPage: labels.nextPage,
          page: labels.page,
          loadMore: labels.loadMore,
          filters: () => labels.filters(other),
          searchPlaceholder: () => `${labels.search(other)}…`,
          chips: {
            addFilter: labels.addFilter,
            reset: labels.resetFilters,
            remove: labels.removeFilter,
            toolbar: labels.filters(other),
            yes: labels.yes,
            no: labels.no,
          },
          ...labelOverrides,
        }}
      />
      <ResourceViewAgent
        view={view}
        pageCount={pageCount}
        sortable={all.flatMap((column) => (column.sortField === undefined ? [] : [column.sortField]))}
      />
      {rowActions.map((action) => (
        <ResourceActionAgent
          key={action.id}
          action={action}
          resource={resource}
          selection={() => view.selection.actionTarget(rows)}
        />
      ))}
    </ResourceAgent>
  )
}

export { ResourceTable }
export type { ResourceTableProps }
