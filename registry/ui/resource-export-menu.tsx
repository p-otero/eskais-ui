"use client"

import { DecisionKind, ResourceAction, type ResolvedColumn, type Resource, type View } from "@eskais/app-sdk"
import { ExportFormat, ExportOutcomeKind, saveFile, type ExportOutcome } from "@eskais/app-sdk/files"
import { saveDownload } from "@eskais/app-sdk/blocks"
import { relationContext } from "@eskais/app-sdk/blocks/react"
import { useErrorText, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { DownloadIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { exporterOf, tableCells, type ExporterOption } from "@/components/ui/resource-export"
import { exportLabel } from "@/components/ui/resource-export-label"
import { toast } from "@/components/ui/toast"
import { useMenuOnArrival, usePressOnArrival } from "@/components/ui/use-menu-on-arrival"

type ResourceExportMenuProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  columns: readonly ResolvedColumn<T>[]
  visible: readonly string[]
  exporter: ExporterOption<T, Id, F>
  /** It was pressed before it was here: its one format exports, or its menu opens, as it mounts. */
  pressed?: boolean
}

/** What `ResourceTable`'s `exporter` declares: "Export CSV" as an icon button, or a menu of its formats. */
function ResourceExportMenu<T, Id, F>({
  resource: resourceProp,
  view,
  columns,
  visible,
  exporter,
  pressed = false,
}: ResourceExportMenuProps<T, Id, F>) {
  const { labels, session, localeCode, locale, errors, resource } = useResourceLayer(resourceProp)
  const errorText = useErrorText()
  const client = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const decision = resource.check(ResourceAction.export, undefined, { session, notAllowed: labels.notAllowed })
  const exportAllowed = decision.kind === DecisionKind.allowed ? undefined : decision.reason
  const offered = resource.visibleFor(ResourceAction.export, undefined, { session })
    ? exporterOf(resource, exporter, columns)
    : undefined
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
          cell: tableCells(columns, localeCode, { session, locale }),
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
  const menu = useMenuOnArrival(pressed && formats.length > 1)
  usePressOnArrival(pressed && formats.length === 1, () => {
    runExport(formats[0]!)
  })
  return (
    <>
      {formats.length === 1 ? (
        <Button
          variant="outline"
          size="icon"
          aria-label={exportLabel(labels, formats[0]!)}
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
        <DropdownMenu controller={menu}>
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
                {exportLabel(labels, format)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </>
  )
}

export { ResourceExportMenu }
export type { ResourceExportMenuProps }
