"use client"

import {
  ActionScope,
  ResourceAction,
  SelectionKind,
  TargetKind,
  exportCsv,
  valueAt,
  type Target,
  type ResolvedColumn,
  type Resource,
  type View,
  type ViewSnapshot,
} from "@eskais/app-sdk"
import { useDataLayer, useResourceMutations } from "@eskais/app-sdk/react"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import { Columns3Icon, DownloadIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FormField } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { ResourceActionButton, type AnyAction } from "@/components/ui/resource-actions"
import { reasonOf } from "@/components/ui/resource-kit"
import { textOf } from "@/components/ui/resource-cell"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { assumeType } from "@/lib/narrow"

type SaveViewValues = { name: string }

function nameSchema(message: string): StandardSchemaV1<SaveViewValues> {
  return {
    "~standard": {
      version: 1,
      vendor: "resource-table",
      validate(value) {
        const name = typeof value === "object" && value !== null && "name" in value ? String(value.name).trim() : ""
        return name === "" ? { issues: [{ message, path: ["name"] }] } : { value: { name } }
      },
    },
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const allViews = "$all"

function removalOf<T, Id, F>(resource: Resource<T, Id, F>, selected: Target<string, Partial<F>>): Target<Id, F> {
  if (selected.kind === TargetKind.ids)
    return { kind: TargetKind.ids, ids: selected.ids.map((id) => resource.parseId(id)) }
  return {
    kind: TargetKind.query,
    // Workaround: the view's filter is the resource's, as the service reads it.
    filter: assumeType<F>(selected.filter),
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
  exporter: boolean
}

/** Saved views, the column picker and CSV export, above the table. */
function ResourceTableToolbar<T, Id, F>({
  resource,
  view,
  snapshot,
  columns,
  visible,
  exporter,
}: ToolbarProps<T, Id, F>) {
  const { labels, session, locale } = useDataLayer()
  const other = resource.label(2)
  const [exporting, setExporting] = useState(false)
  const viewOptions = [
    { value: allViews, label: labels.allRows },
    ...view.presets.map((preset) => ({ value: preset.id, label: preset.label })),
    ...snapshot.views.map((saved) => ({
      value: saved.id,
      label: saved.label,
      ...(saved.local === true ? { description: labels.onlyThisBrowser } : {}),
    })),
  ]
  const exportAllowed = reasonOf(resource.check(ResourceAction.export, undefined, session, labels.notAllowed))
  const runExport = async () => {
    setExporting(true)
    const query = view.query()
    const csv = await exportCsv(
      resource,
      // Workaround: the view's filter is the resource's, as the service reads it.
      { filter: assumeType<F>(query.filter), search: query.search, sort: query.sort },
      {
        columns: columns
          .filter((column) => visible.includes(column.key))
          .map((column) => ({
            key: column.key,
            label: column.label,
            format: (row: T) => textOf(valueAt(row, column.key), locale),
          })),
        context: { signal: new AbortController().signal, session },
      },
      (count, limit) => labels.exportTooLarge(count, limit, locale),
    ).catch((error: unknown) => ({
      allowed: false as const,
      reason: error instanceof Error ? error.message : labels.failed,
    }))
    setExporting(false)
    if (typeof csv === "string") download(`${resource.key}.csv`, csv)
    else toast.error(labels.failed, { description: csv.reason })
  }
  return (
    <div data-slot="resource-table-toolbar" className="flex flex-wrap items-center gap-items">
      <Select
        aria-label={labels.views(other)}
        size="sm"
        options={viewOptions}
        value={snapshot.state.view ?? allViews}
        onValueChange={(id) => {
          if (id === allViews || id === null) view.setState({ filter: {}, search: "", view: undefined })
          else view.views.apply(id)
        }}
        triggerProps={{ className: "w-auto min-w-40" }}
      />
      <FormDialog
        schema={nameSchema(labels.viewName)}
        defaultValues={{ name: "" }}
        title={labels.saveView}
        trigger={labels.saveView}
        triggerVariant="outline"
        submitLabel={labels.save}
        cancelLabel={labels.cancel}
        onSubmit={async ({ name }) => {
          await view.views.save(name, { signal: new AbortController().signal, session })
        }}
      >
        <FormField name="name" label={labels.viewName}>
          <Input autoComplete="off" />
        </FormField>
      </FormDialog>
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
              onCheckedChange={(checked) =>
                view.setColumns(
                  columns
                    .map((entry) => entry.key)
                    .filter((key) => (key === column.key ? checked === true : visible.includes(key))),
                )
              }
            >
              <DropdownMenuItemIndicator />
              {column.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {exporter ? (
        <Button
          variant="outline"
          size="sm"
          loading={exporting}
          disabled={exportAllowed !== undefined}
          focusableWhenDisabled={exportAllowed !== undefined}
          tooltip={exportAllowed}
          onClick={runExport}
        >
          <DownloadIcon />
          {labels.exportCsv}
        </Button>
      ) : null}
    </div>
  )
}

type SelectionBarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
  rows: readonly T[]
  total: number | undefined
  actions: readonly AnyAction[]
}

/** What is selected, "select all that match", the bulk actions and delete, while rows are selected. */
function ResourceSelectionBar<T, Id, F>({
  resource,
  view,
  snapshot,
  rows,
  total,
  actions,
}: SelectionBarProps<T, Id, F>) {
  const { labels, session, locale } = useDataLayer()
  const mutations = useResourceMutations(resource)
  const count = view.selection.count(total)
  if (count === 0) return null
  const other = resource.label(2)
  const allOnPage = rows.length > 0 && rows.every((row) => view.selection.has(resource.idKey(resource.idOf(row))))
  const byQuery = snapshot.selection.kind === SelectionKind.query
  const canRemove = reasonOf(resource.check(ResourceAction.remove, undefined, session, labels.notAllowed))
  const target = view.selection.actionTarget(rows)
  const bulk = actions.filter((action) => action.scopes.includes(ActionScope.bulk))
  const shown = count ?? total ?? 0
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
        <Button variant="link" size="sm" onClick={() => view.selection.selectAllMatching()}>
          {labels.selectAllMatching(total, other, locale)}
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" onClick={() => view.selection.clear()}>
        {labels.clearSelection}
      </Button>
      {bulk.map((action) => (
        <ResourceActionButton key={action.id} action={action} target={target} onDone={() => view.selection.clear()} />
      ))}
      {canRemove === undefined ? (
        <ConfirmDialog
          tone="destructive"
          agentConfirm={labels.removeAgentConfirm(labels.selected(shown, locale))}
          title={labels.confirmRemove(labels.selected(shown, locale))}
          description={labels.confirmRemoveDescription}
          confirmLabel={labels.remove}
          labels={{ cancel: labels.cancel }}
          trigger={labels.remove}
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

export { ResourceSelectionBar, ResourceTableToolbar }
