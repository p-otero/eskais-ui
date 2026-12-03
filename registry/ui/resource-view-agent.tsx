"use client"

import { SortDirection, isOneOf as isMember, type View } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { reasonOf } from "@/components/ui/resource-kit"
import { resourceView, type ResourceViewHandle } from "@/components/ui/resource-primitive"
import { isStringArray } from "@/lib/narrow"

const { Root: ViewRoot } = createParts(resourceView, { root: "span" })

const directions = [SortDirection.asc, SortDirection.desc] as const

type ResourceViewAgentProps<T, F, Id> = {
  view: View<T, F, Id>
  /** The pages there are now, when known, so `page` can refuse one out of range. */
  pageCount?: number
  /** The fields `sort` accepts. */
  sortable?: readonly string[]
}

/**
 * The view for agents, named "Customers list": `filter`, `search`, `sort`, `page`, `applyView`, `saveView`,
 * `select`, `selectAllMatching` and `clearSelection`, each refusing with why (an unknown filter, a page out of range).
 */
function ResourceViewAgent<T, F, Id>({ view, pageCount, sortable }: ResourceViewAgentProps<T, F, Id>) {
  const { labels, session } = useDataLayer()
  const handle = useMemo<ResourceViewHandle>(
    () => ({
      filter(field, value) {
        const key = String(field)
        const refused = reasonOf(view.checkFilter(key))
        if (refused === undefined) view.setFilter(key, value)
        return refused
      },
      search(text) {
        view.setSearch(typeof text === "string" ? text : "")
        return undefined
      },
      sort(field, direction) {
        const key = String(field)
        if (sortable && !sortable.includes(key)) return `no sortable column named "${key}"`
        view.setSort([{ field: key, direction: isMember(directions, direction) ? direction : SortDirection.asc }])
        return undefined
      },
      page(page) {
        const number = Number(page)
        const refused = reasonOf(view.checkPage(number, pageCount))
        if (refused === undefined) view.setPage(number)
        return refused
      },
      applyView: (id) => reasonOf(view.views.apply(String(id))),
      async saveView(label) {
        const saved = await view.views.save(String(label), { signal: new AbortController().signal, session })
        return { id: saved.id, label: saved.label }
      },
      select(ids) {
        view.selection.select(isStringArray(ids) ? ids : Array.isArray(ids) ? ids.map(String) : [String(ids)])
        return undefined
      },
      selectAllMatching() {
        view.selection.selectAllMatching()
        return undefined
      },
      clearSelection() {
        view.selection.clear()
        return undefined
      },
    }),
    [view, pageCount, sortable, session],
  )
  return (
    <ViewRoot
      handle={handle}
      aria-label={labels.listTool(view.resource.label(2))}
      data-slot="resource-view-agent"
      className="sr-only"
    />
  )
}

export { ResourceViewAgent }
export type { ResourceViewAgentProps }
