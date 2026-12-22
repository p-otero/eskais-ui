"use client"

import { useResourceLayer } from "@eskais/app-sdk/react"
import type { AnyResource } from "@eskais/app-sdk"
import { useRef, useState, type ReactElement } from "react"

import { LazyFilterChips } from "@/components/ui/filter-chips-lazy"
import { LazyFilterPanel } from "@/components/ui/filter-panel-lazy"
import { FilterPanelTrigger } from "@/components/ui/filter-panel-trigger"
import { countActiveFilters } from "@/components/ui/filter-rules"
import { useFilterScope } from "@/components/ui/filter-scope"
import { FilterSearch } from "@/components/ui/filter-search"
import { chipLabels, panelLabels } from "@/components/ui/resource-kit"
import { narrowQuery, useMediaQuery } from "@/components/ui/use-media-query"
import { searchFieldOf } from "@/lib/filter-schema"

type ResourceListToolbarProps = {
  resource: AnyResource
  /** The view picker: at the end of the row, or in the filters' sheet on a narrow screen. */
  views?: ReactElement | undefined
}

/** A card list's search and filters: chips where there's room, a button that opens a sheet on a narrow screen. */
function ResourceListToolbar({ resource: resourceProp, views }: ResourceListToolbarProps) {
  const { labels, localeCode: locale, resource } = useResourceLayer(resourceProp)
  const { schema, state } = useFilterScope({})
  const narrow = useMediaQuery(narrowQuery)
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const other = resource.label(2)
  const searchKey = searchFieldOf(schema)
  const hasFilters = Object.keys(schema).some((key) => key !== searchKey)
  const search = searchKey === undefined ? null : <FilterSearch className="w-auto min-w-0 flex-1" />
  if (!narrow)
    return (
      <>
        {search}
        {hasFilters ? <LazyFilterChips labels={chipLabels(labels, other)} locale={locale} className="w-auto" /> : null}
        {views !== undefined ? <div className="ms-auto flex items-center gap-items">{views}</div> : null}
      </>
    )
  const panel = panelLabels(labels, other)
  return (
    <>
      {search}
      {hasFilters || views !== undefined ? (
        <>
          <FilterPanelTrigger
            ref={trigger}
            iconLabel={panel.title}
            open={open}
            onOpenChange={setOpen}
            count={countActiveFilters(schema, state.filter)}
          />
          <LazyFilterPanel
            open={open}
            onOpenChange={setOpen}
            returnFocus={() => trigger.current}
            labels={panel}
            locale={locale}
          >
            {views !== undefined ? <div className="flex flex-wrap items-center gap-items">{views}</div> : null}
          </LazyFilterPanel>
        </>
      ) : null}
    </>
  )
}

export { ResourceListToolbar }
