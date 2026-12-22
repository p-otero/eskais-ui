"use client"

import {
  dataLabelsOf,
  DecisionKind,
  ResourceAction,
  type Resource,
  type ResolvedColumn,
  type View,
} from "@eskais/app-sdk"
import { useLabels, useResourceLayer } from "@eskais/app-sdk/react"
import { Columns3Icon, DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { LazyTool } from "@/components/ui/lazy-tool"
import type { ResourceColumnMenuProps } from "@/components/ui/resource-column-menu"
import type { ExporterOption } from "@/components/ui/resource-export"
import { exportFormatsOf, exportLabel } from "@/components/ui/resource-export-label"
import type { ResourceExportMenuProps } from "@/components/ui/resource-export-menu"
import type { ResourceSavedViewsProps } from "@/components/ui/resource-saved-views"
import { LazySavedViews, savedViewsPart } from "@/components/ui/resource-saved-views-lazy"
import { LoadStart, lazyModule } from "@/components/ui/use-lazy-module"

// Perf: what a table draws only when the app declares it loads on use, so a plain list carries none of it.
const columnMenuPart = lazyModule(() => import("@/components/ui/resource-column-menu"), { start: LoadStart.used })
const exportPart = lazyModule(() => import("@/components/ui/resource-export-menu"), { start: LoadStart.used })

type DeclaredTools = { savedViews: boolean; columnMenu: boolean; exports: boolean }

/** Starts loading the tools a table declares, beside its first page. */
function preloadTableTools({ savedViews, columnMenu, exports }: DeclaredTools) {
  const parts = [savedViews && savedViewsPart, columnMenu && columnMenuPart, exports && exportPart]
  for (const part of parts) if (part !== false) part.load().catch(() => {})
}

function ColumnMenu<T, Id, F>(props: ResourceColumnMenuProps<T, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  return (
    <LazyTool
      module={columnMenuPart}
      opensMenu
      labels={labels}
      renderButton={(trigger) => (
        <Button variant="outline" size="icon" aria-label={labels.columns} {...trigger}>
          <Columns3Icon />
        </Button>
      )}
    >
      {({ ResourceColumnMenu }, pressed) => <ResourceColumnMenu {...props} defaultOpen={pressed} />}
    </LazyTool>
  )
}

function ExportMenu<T, Id, F>(props: ResourceExportMenuProps<T, Id, F>) {
  const { labels, session, resource } = useResourceLayer(props.resource)
  const allowed = resource.check(ResourceAction.export, undefined, { session, notAllowed: labels.notAllowed })
  const refused = allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
  const formats = exportFormatsOf(props.exporter)
  const [only] = formats
  if (only === undefined) return null
  const isMenu = formats.length > 1
  return (
    <LazyTool
      module={exportPart}
      opensMenu={isMenu}
      labels={labels}
      renderButton={({ "aria-haspopup": popup, "aria-expanded": expanded, ...trigger }) => (
        <Button
          variant="outline"
          size="icon"
          aria-label={isMenu ? labels.exportFile : exportLabel(labels, only)}
          {...(isMenu ? { "aria-haspopup": popup, "aria-expanded": expanded } : {})}
          disabled={refused !== undefined}
          focusableWhenDisabled={refused !== undefined}
          tooltip={refused}
          {...trigger}
        >
          <DownloadIcon />
        </Button>
      )}
    >
      {({ ResourceExportMenu }, pressed) => <ResourceExportMenu {...props} pressed={pressed} />}
    </LazyTool>
  )
}

type ResourceTableToolsProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  snapshot: ResourceSavedViewsProps<T, Id, F>["snapshot"]
  columns: readonly ResolvedColumn<T>[]
  visible: readonly string[]
  savedViews: boolean
  columnMenu: boolean
  exporter: ExporterOption<T, Id, F>
}

/** The end of a table's filters' row: the saved views, columns menu and export the app declares. */
function ResourceTableTools<T, Id, F>({
  resource,
  view,
  snapshot,
  columns,
  visible,
  savedViews,
  columnMenu,
  exporter,
}: ResourceTableToolsProps<T, Id, F>) {
  return (
    <div data-slot="resource-table-toolbar" className="contents">
      {savedViews ? <LazySavedViews view={view} snapshot={snapshot} /> : null}
      {columnMenu ? <ColumnMenu view={view} columns={columns} visible={visible} /> : null}
      {exporter === false ? null : (
        <ExportMenu resource={resource} view={view} columns={columns} visible={visible} exporter={exporter} />
      )}
    </div>
  )
}

export { preloadTableTools, ResourceTableTools }
export type { ResourceTableToolsProps }
