"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { LazyRetry } from "@/components/ui/lazy-retry"
import type { ResourceFiltersProps } from "@/components/ui/resource-filters"
import { hasSavedViews, LazySavedViews } from "@/components/ui/resource-saved-views-lazy"
import { ServerDataTableFilterUi } from "@/components/ui/server-data-table-parts"
import { LazyStatus, LoadStart, lazyModule, useDeclaredModule } from "@/components/ui/use-lazy-module"
import { cn } from "@/lib/utils"

// Perf: a board's filters and saved views load only for one that declares them.
const filtersPart = lazyModule(() => import("@/components/ui/resource-filters"), { start: LoadStart.used })
const filtersParts = [filtersPart]

// Perf: the controls' own part comes beside the filters', not after it. They ask for it again if it fails.
function preloadControls(filterUi: ServerDataTableFilterUi | undefined) {
  const controls =
    filterUi === ServerDataTableFilterUi.bar
      ? import("@/components/ui/filter-fields")
      : filterUi === ServerDataTableFilterUi.search
        ? undefined
        : import("@/components/ui/filter-chips")
  controls?.catch(() => {})
}

// Spec: the search's row and the filters', which wrap below it.
function FiltersPlace({ filterUi }: { filterUi: ServerDataTableFilterUi }) {
  const searchOnly = filterUi === ServerDataTableFilterUi.search
  return (
    <div
      aria-hidden="true"
      data-slot="resource-filters-place"
      className={cn("invisible flex flex-wrap items-center gap-items", !searchOnly && "w-80 max-w-full")}
    >
      <span className="min-h-field-control w-full min-w-40 sm:max-w-72 sm:flex-1" />
      {searchOnly ? null : <span className="min-h-control w-full" />}
    </div>
  )
}

function Filters<T, Id, F>(props: ResourceFiltersProps<T, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  const { status, part } = useDeclaredModule(filtersPart)
  if (status === LazyStatus.loading) preloadControls(props.filterUi)
  if (status === LazyStatus.failed) return <LazyRetry modules={filtersParts} labels={labels} />
  if (part === undefined) return <FiltersPlace filterUi={props.filterUi ?? ServerDataTableFilterUi.chips} />
  return <part.ResourceFilters {...props} />
}

type ResourceBoardToolsProps<T, Id, F> = Pick<ResourceFiltersProps<T, Id, F>, "resource" | "view"> & {
  filterUi: NonNullable<ResourceFiltersProps<T, Id, F>["filterUi"]>
  savedViews: boolean
  toolbar: ReactNode
}

/** The row above a board's columns, with what the app declares; nothing when it declares none. */
function ResourceBoardTools<T, Id, F>({
  resource,
  view,
  filterUi,
  savedViews,
  toolbar,
}: ResourceBoardToolsProps<T, Id, F>) {
  const filters = filterUi !== ServerDataTableFilterUi.none
  if (!filters && !savedViews && (toolbar === undefined || toolbar === null)) return null
  const snapshot = view.getSnapshot()
  return (
    <div data-slot="resource-board-toolbar" className="flex flex-wrap items-center gap-items empty:hidden">
      {filters ? <Filters resource={resource} view={view} filterUi={filterUi} /> : null}
      {savedViews ? (
        <div
          className={cn(
            "ms-auto flex flex-wrap items-center gap-items",
            !hasSavedViews({ view, snapshot }) && "hidden",
          )}
        >
          <LazySavedViews view={view} snapshot={snapshot} />
        </div>
      ) : null}
      {toolbar}
    </div>
  )
}

export { ResourceBoardTools }
export type { ResourceBoardToolsProps }
