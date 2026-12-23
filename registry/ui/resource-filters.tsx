"use client"

import type { Resource, View } from "@eskais/app-sdk"
import { useResourceLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { LazyFilterChips } from "@/components/ui/filter-chips-lazy"
import { LazyFilterFields } from "@/components/ui/filter-panel-lazy"
import { FilterScope } from "@/components/ui/filter-scope"
import { FilterSearch } from "@/components/ui/filter-search"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
import { chipLabels, viewPageController } from "@/components/ui/resource-kit"
import { ServerDataTableFilterUi } from "@/components/ui/server-data-table-parts"
import { cn } from "@/lib/utils"

type ResourceFiltersProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  /**
   * As a `ResourceTable`'s: `ServerDataTableFilterUi.chips` (default with filters besides the search), `search` or
   * `bar` (each filter a labelled control, always visible).
   */
  filterUi?: Exclude<ServerDataTableFilterUi, typeof ServerDataTableFilterUi.panel>
  className?: string
}

/**
 * A view's search and filters above a screen that isn't a table, a board or a calendar: the controls `ResourceTable`
 * shows, on the same view, so both keep their state in the URL and in saved views.
 */
function ResourceFilters<T, Id, F>({
  resource: resourceProp,
  view,
  filterUi,
  className,
}: ResourceFiltersProps<T, Id, F>) {
  const { labels, localeCode: locale, resource } = useResourceLayer(resourceProp)
  const schema = useFilterSchema(resource)
  const [controller] = useState(() => viewPageController(view, resource.service))
  const ui =
    filterUi ?? (Object.keys(schema).length > 1 ? ServerDataTableFilterUi.chips : ServerDataTableFilterUi.search)
  if (ui === ServerDataTableFilterUi.none || Object.keys(schema).length === 0) return null
  const other = resource.label(2)
  const chips = chipLabels(labels, other)
  const bar = ui === ServerDataTableFilterUi.bar
  return (
    <FilterScope
      schema={schema}
      controller={controller}
      label={labels.filters(other)}
      searchPlaceholder={`${labels.search(other)}…`}
      className={cn("flex flex-wrap gap-items", bar ? "items-end" : "items-center", className)}
    >
      {bar ? (
        <LazyFilterFields locale={locale} labels={{ reset: chips.reset, ...chips.field }} />
      ) : (
        <>
          <FilterSearch />
          {ui === ServerDataTableFilterUi.chips ? <LazyFilterChips labels={chips} locale={locale} /> : null}
        </>
      )}
    </FilterScope>
  )
}

export { ResourceFilters }
export type { ResourceFiltersProps }
