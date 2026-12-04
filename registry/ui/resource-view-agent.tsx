"use client"

import { SortDirection, isOneOf as isMember, type View } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { reasonOf } from "@/components/ui/resource-kit"
import {
  resourceView,
  resourceViewRemove,
  type ResourceViewHandle,
  type ResourceViewRemoveHandle,
} from "@/components/ui/resource-primitive"
import { isStringArray } from "@/lib/narrow"

const { Root: ViewRoot } = createParts(resourceView, { root: "span" })
const { Root: ViewRemoveRoot } = createParts(resourceViewRemove, { root: "span" })

const directions = [SortDirection.asc, SortDirection.desc] as const

type ResourceViewAgentProps<T, F, Id> = {
  view: View<T, F, Id>
  pageCount?: number
  sortable?: readonly string[]
}

/**
 * The view for agents, named "Customers list": `filter`, `search`, `sort`, `page`, `applyView`, `saveView`,
 * `updateView`, `renameView`, `setDefaultView`, `select`, `selectAllMatching` and `clearSelection`, each refusing
 * with why (an unknown filter, a page out of range, a preset). `removeView` is on "Delete customers views", which
 * needs a person's approval.
 */
function ResourceViewAgent<T, F, Id>({ view, pageCount, sortable }: ResourceViewAgentProps<T, F, Id>) {
  const { labels, session, i18n } = useDataLayer()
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
      checkSaved: (id) => reasonOf(view.views.checkSaved(String(id))),
      async updateView(id) {
        const saved = await view.views.update(String(id), { signal: new AbortController().signal, session })
        return { id: saved.id, label: saved.label }
      },
      async renameView(id, label) {
        const saved = await view.views.rename(String(id), String(label).trim(), {
          signal: new AbortController().signal,
          session,
        })
        return { id: saved.id, label: saved.label }
      },
      async setDefaultView(id) {
        await view.views.setDefault(id === undefined || id === null ? undefined : String(id), {
          signal: new AbortController().signal,
          session,
        })
        return true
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
  const remover = useMemo<ResourceViewRemoveHandle>(
    () => ({
      gate: (id) => reasonOf(view.views.checkSaved(String(id))),
      async removeView(id) {
        await view.views.remove(String(id), { signal: new AbortController().signal, session })
        return true
      },
    }),
    [view, session],
  )
  const other = view.resource.in(i18n).label(2)
  return (
    <>
      <ViewRoot
        handle={handle}
        aria-label={labels.listTool(other)}
        data-slot="resource-view-agent"
        className="sr-only"
      />
      <ViewRemoveRoot
        handle={remover}
        aria-label={labels.removeViews(other)}
        data-slot="resource-view-remove-agent"
        data-agent-confirm={labels.removeViews(other)}
        className="sr-only"
      />
    </>
  )
}

export { ResourceViewAgent }
export type { ResourceViewAgentProps }
