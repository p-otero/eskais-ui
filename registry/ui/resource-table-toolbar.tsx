"use client"

import {
  ActionScope,
  ActionTargetKind,
  type ActionTarget,
  ColumnKind,
  FileFormat,
  ResourceAction,
  SelectionKind,
  TargetKind,
  exportCsv,
  exportXlsx,
  isRefusal,
  valueAt,
  type Target,
  type ResolvedColumn,
  type Resource,
  type View,
  type ViewSnapshot,
  isBulkResult,
  type AnyAction,
} from "@eskais/app-sdk"
import { useLocalized, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDownIcon, Columns3Icon, DownloadIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { reasonOf, relationContext } from "@/components/ui/resource-kit"
import { exportText } from "@/components/ui/resource-cell"
import { ResourceSavedViews } from "@/components/ui/resource-saved-views"
import { toast } from "@/components/ui/toast"

function download(name: string, content: Blob) {
  const url = URL.createObjectURL(content)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 0)
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/u

function sheetValue<T>(column: ResolvedColumn<T>, row: T, text: string): unknown {
  if (column.relation) return text
  const raw = valueAt(row, column.key)
  switch (column.kind) {
    case ColumnKind.number:
    case ColumnKind.currency:
      return typeof raw === "number" ? raw : text
    case ColumnKind.boolean:
      return typeof raw === "boolean" ? raw : text
    case ColumnKind.date:
    case ColumnKind.datetime:
    case ColumnKind.relativeTime: {
      if (typeof raw !== "string" && !(raw instanceof Date)) return text
      const date =
        typeof raw === "string" && isoDay.test(raw)
          ? new Date(Number(raw.slice(0, 4)), Number(raw.slice(5, 7)) - 1, Number(raw.slice(8, 10)))
          : new Date(raw)
      return Number.isNaN(date.getTime()) ? text : date
    }
    default:
      return text
  }
}

const exportFormats = (exporter: ExporterOption): readonly FileFormat[] =>
  exporter === false ? [] : exporter === true ? [FileFormat.csv] : exporter.formats

type ExporterOption = boolean | { formats: readonly FileFormat[] }

/** A "select all that match" target with the count the list knows, for a confirmation's `{count}`. */
function countedTarget<T>(target: ActionTarget<T>, count: number | undefined): ActionTarget<T> {
  return target.kind === ActionTargetKind.query && count !== undefined ? { ...target, count } : target
}

function removalOf<T, Id, F>(resource: Resource<T, Id, F>, selected: Target<string, Partial<F>>): Target<Id, F> {
  if (selected.kind === TargetKind.ids)
    return { kind: TargetKind.ids, ids: selected.ids.map((id) => resource.parseId(id)) }
  return {
    kind: TargetKind.query,
    filter: resource.filterOf(selected.filter),
    search: selected.search,
    except: selected.except.map((id) => resource.parseId(id)),
  }
}

type ToolbarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
  columns: readonly ResolvedColumn<T>[]
  visible: readonly string[]
  exporter: ExporterOption
}

function ResourceTableToolbar<T, Id, F>({
  resource: resourceProp,
  view,
  snapshot,
  columns,
  visible,
  exporter,
}: ToolbarProps<T, Id, F>) {
  const { labels, session, localeCode: locale, resource } = useResourceLayer(resourceProp)
  const client = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const exportAllowed = reasonOf(
    resource.check(ResourceAction.export, undefined, { session, notAllowed: labels.notAllowed }),
  )
  const formats = exportFormats(exporter)
  const runExport = async (format: FileFormat) => {
    setExporting(true)
    const query = view.query()
    const shown = columns.filter((column) => visible.includes(column.key))
    const sheetColumns = shown.map((column) => ({
      key: column.key,
      label: column.label,
      format: (row: T) => exportText(column, row, locale),
      value: (row: T) => sheetValue(column, row, exportText(column, row, locale)),
    }))
    const options = {
      columns: sheetColumns,
      context: { ...relationContext(client, session), signal: new AbortController().signal, session },
    }
    const filters = { filter: resource.filterOf(query.filter), search: query.search, sort: query.sort }
    const tooLarge = (count: number, limit: number) => labels.exportTooLarge(count, limit, locale)
    const file = await (
      format === FileFormat.xlsx
        ? exportXlsx(resource, filters, { ...options, sheet: resource.label(2) }, tooLarge)
        : exportCsv(resource, filters, options, tooLarge).then((csv) =>
            isRefusal(csv) ? csv : new Blob([csv], { type: "text/csv;charset=utf-8" }),
          )
    ).catch((error: unknown) => ({
      allowed: false as const,
      reason: error instanceof Error ? error.message : labels.failed,
    }))
    setExporting(false)
    if (isRefusal(file)) toast.error(labels.failed, { description: file.reason })
    else download(`${resource.key}.${format}`, file)
  }
  const exportLabel = (format: FileFormat) => (format === FileFormat.xlsx ? labels.exportXlsx : labels.exportCsv)
  return (
    <div data-slot="resource-table-toolbar" className="flex flex-wrap items-center gap-items">
      <ResourceSavedViews view={view} snapshot={snapshot} />
      <DropdownMenu>
        <DropdownMenuTrigger variant="outline" size="sm" aria-label={labels.columns} tooltip={false}>
          <Columns3Icon />
          {labels.columns}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {columns.map((column) => (
            <DropdownMenuCheckboxItem
              key={column.key}
              value={column.key}
              checked={visible.includes(column.key)}
              onCheckedChange={(checked) => {
                view.setColumns(
                  columns
                    .map((entry) => entry.key)
                    .filter((key) => (key === column.key ? checked : visible.includes(key))),
                )
              }}
            >
              <DropdownMenuItemIndicator />
              {column.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {formats.length === 1 ? (
        <Button
          variant="outline"
          size="sm"
          loading={exporting}
          disabled={exportAllowed !== undefined}
          focusableWhenDisabled={exportAllowed !== undefined}
          tooltip={exportAllowed}
          onClick={() => runExport(formats[0]!)}
        >
          <DownloadIcon />
          {exportLabel(formats[0]!)}
        </Button>
      ) : null}
      {formats.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            variant="outline"
            size="sm"
            disabled={exportAllowed !== undefined || exporting}
            focusableWhenDisabled={exportAllowed !== undefined}
            tooltip={exportAllowed ?? false}
          >
            <DownloadIcon />
            {labels.exportFile}
            <ChevronDownIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {formats.map((format) => (
              <DropdownMenuItem key={format} onClick={() => void runExport(format)}>
                {exportLabel(format)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

function OffAction({ action: given }: { action: AnyAction }) {
  const action = useLocalized(given)
  return (
    <Button variant={action.destructive ? "destructive" : "outline"} size="sm" disabled>
      {action.labelFor(undefined)}
    </Button>
  )
}

type SelectionBarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
  rows: readonly T[]
  total: number | undefined
  actions: readonly ActionEntry[]
  visibility?: SelectionBarVisibility
}

/**
 * When a `ResourceTable`'s selection bar shows: `whenSelected` (default) while rows are selected, or `always`, with
 * "0 selected" and its actions off while none are.
 */
const SelectionBarVisibility = { whenSelected: "whenSelected", always: "always" } as const
type SelectionBarVisibility = (typeof SelectionBarVisibility)[keyof typeof SelectionBarVisibility]

function ResourceSelectionBar<T, Id, F>({
  resource: resourceProp,
  view,
  snapshot,
  rows,
  total,
  actions,
  visibility = SelectionBarVisibility.whenSelected,
}: SelectionBarProps<T, Id, F>) {
  const { labels, session, localeCode: locale, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const count = view.selection.count(total)
  const none = count === 0
  if (none && visibility !== SelectionBarVisibility.always) return null
  const other = resource.label(2)
  const allOnPage = rows.length > 0 && rows.every((row) => view.selection.has(resource.idKey(resource.idOf(row))))
  const byQuery = snapshot.selection.kind === SelectionKind.query
  const canRemove = reasonOf(
    resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed }),
  )
  const shown = count ?? total ?? 0
  const target = countedTarget(view.selection.actionTarget(rows), count)
  const bulk = actions.filter((entry) => actionOf(entry).scopes.includes(ActionScope.bulk))
  return (
    <div
      data-slot="resource-selection-bar"
      className="flex flex-wrap items-center gap-items rounded-surface border bg-muted px-inset-item py-inset-item text-body-sm"
    >
      <span>
        {byQuery && total !== undefined
          ? labels.allMatchingSelected(shown, other, locale)
          : labels.selected(shown, locale)}
      </span>
      {!byQuery && allOnPage && total !== undefined && total > rows.length ? (
        <Button
          variant="link"
          size="sm"
          onClick={() => {
            view.selection.selectAllMatching()
          }}
        >
          {labels.selectAllMatching(total, other, locale)}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        disabled={none}
        onClick={() => {
          view.selection.clear()
        }}
      >
        {labels.clearSelection}
      </Button>
      {bulk.map((item) =>
        none ? (
          <OffAction key={actionOf(item).id} action={actionOf(item)} />
        ) : (
          <ResourceActionButton
            key={actionOf(item).id}
            action={actionOf(item)}
            target={target}
            {...formOf(item)}
            onDone={(result) => {
              if (!isBulkResult(result) || result.failed.length === 0) {
                view.selection.clear()
                return
              }
              const failed = new Set(result.failed.map((entry) => entry.row))
              const ids = rows.filter((row) => failed.has(row)).map((row) => resource.idKey(resource.idOf(row)))
              view.selection.select(ids)
            }}
          />
        ),
      )}
      {canRemove === undefined ? (
        <ConfirmDialog
          tone="destructive"
          agentConfirm={labels.removeAgentConfirm(labels.selected(shown, locale))}
          title={labels.confirmRemove(labels.selected(shown, locale), shown)}
          description={labels.confirmRemoveDescription}
          confirmLabel={labels.remove}
          labels={{ cancel: labels.cancel }}
          trigger={labels.remove}
          triggerDisabled={none}
          onConfirm={async () => {
            await mutations.remove(removalOf(resource, view.selection.target()))
            view.selection.clear()
            toast.success(labels.removed(shown, other, locale))
          }}
        />
      ) : null}
    </div>
  )
}

export { countedTarget, ResourceSelectionBar, ResourceTableToolbar, SelectionBarVisibility }
export type { ExporterOption }
