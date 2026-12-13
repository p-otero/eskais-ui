"use client"

import {
  ExportFormat,
  ExportOutcomeKind,
  refusalReason,
  ResourceAction,
  saveDownload,
  saveFile,
  type ExportOutcome,
  type ResolvedColumn,
  type Resource,
  type View,
  type ViewSnapshot,
} from "@eskais/app-sdk"
import { relationContext, useErrorText, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { Columns3Icon, DownloadIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { exporterOf, tableCells, type ExporterOption } from "@/components/ui/resource-export"
import { ResourceSavedViews } from "@/components/ui/resource-saved-views"
import { toast } from "@/components/ui/toast"

type ToolbarProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ViewSnapshot<F>
  columns: readonly ResolvedColumn<T>[]
  visible: readonly string[]
  exporter: ExporterOption<T, Id, F>
}

/** The end of a table's toolbar: its views, and its columns and export as icon buttons. */
function ResourceTableToolbar<T, Id, F>({
  resource: resourceProp,
  view,
  snapshot,
  columns,
  visible,
  exporter,
}: ToolbarProps<T, Id, F>) {
  const { labels, session, localeCode, locale, errors, resource } = useResourceLayer(resourceProp)
  const errorText = useErrorText()
  const client = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const exportAllowed = refusalReason(
    resource.check(ResourceAction.export, undefined, { session, notAllowed: labels.notAllowed }),
  )
  const offered = exporterOf(resource, exporter, columns)
  const formats = offered?.formats ?? []
  const deliver = async (outcome: ExportOutcome) => {
    if (outcome.kind === ExportOutcomeKind.file) saveFile(outcome.file, outcome.filename)
    else if (outcome.kind === ExportOutcomeKind.link) await saveDownload(outcome.url, outcome)
    else toast.success(labels.exportStarted)
  }
  const runExport = (format: ExportFormat) => {
    if (!offered) return
    setExporting(true)
    const query = view.query()
    void offered
      .run(
        { filter: resource.filterOf(query.filter), search: query.search, sort: query.sort },
        {
          format,
          columns: visible,
          cell: tableCells(columns, localeCode),
          context: relationContext(client, session),
          session,
          locale,
          notAllowed: labels.notAllowed,
        },
      )
      .then(deliver)
      .catch((error: unknown) => {
        toast.error(labels.failed, { description: errorText(errors.classify(error)) })
      })
      .then(() => {
        setExporting(false)
      })
  }
  const exportLabel = (format: ExportFormat) =>
    format === ExportFormat.xlsx
      ? labels.exportXlsx
      : format === ExportFormat.json
        ? labels.exportJson
        : labels.exportCsv
  return (
    <div data-slot="resource-table-toolbar" className="contents">
      <ResourceSavedViews view={view} snapshot={snapshot} />
      <DropdownMenu>
        <DropdownMenuTrigger variant="outline" size="icon" aria-label={labels.columns}>
          <Columns3Icon />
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
          size="icon"
          aria-label={exportLabel(formats[0]!)}
          loading={exporting}
          disabled={exportAllowed !== undefined}
          focusableWhenDisabled={exportAllowed !== undefined}
          tooltip={exportAllowed}
          onClick={() => {
            runExport(formats[0]!)
          }}
        >
          <DownloadIcon />
        </Button>
      ) : null}
      {formats.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            variant="outline"
            size="icon"
            aria-label={labels.exportFile}
            disabled={exportAllowed !== undefined || exporting}
            focusableWhenDisabled={exportAllowed !== undefined}
            tooltip={exportAllowed}
          >
            <DownloadIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {formats.map((format) => (
              <DropdownMenuItem
                key={format}
                onClick={() => {
                  runExport(format)
                }}
              >
                {exportLabel(format)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

export { ResourceTableToolbar }
