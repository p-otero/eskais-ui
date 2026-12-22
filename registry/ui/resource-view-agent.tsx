"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { isNamedAs, isOneOf as isMember, RefusalSubject, refuseUnknown, storedFilter } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, viewLabelsOf, viewSharingLabelsOf } from "@eskais/app-sdk"
import {
  DecisionKind,
  RefusalKind,
  SortDirection,
  type Decision,
  type Locale,
  type SortSpec,
  type View,
  type ViewState,
} from "@eskais/app-sdk"
import { useAgentSession, useLabels } from "@eskais/app-sdk/react"
import { useDataLayer } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import {
  resourceView,
  resourceViewRemove,
  type ResourceViewHandle,
  type ResourceViewRemoveHandle,
} from "@/components/ui/resource-primitive"
import { audienceFromNames } from "@/components/ui/resource-view-sharing"
import { isRecord, isStringArray, stringOf } from "@/lib/narrow"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const { Root: ViewRoot } = createParts(resourceView, { root: "span" })
const { Root: ViewRemoveRoot } = createParts(resourceViewRemove, { root: "span" })

const directions = [SortDirection.asc, SortDirection.desc] as const

const sortOf = (field: unknown, direction: unknown): SortSpec => ({
  field: String(field),
  direction: isMember(directions, direction) ? direction : SortDirection.asc,
})

function sortsOf(value: unknown): SortSpec[] | undefined {
  if (Array.isArray(value)) return value.filter(isRecord).map((spec) => sortOf(spec.field, spec.direction))
  return isRecord(value) ? [sortOf(value.field, value.direction)] : undefined
}

function linkState<T, F, Id>(view: View<T, F, Id>, value: unknown, locale: Locale): Partial<ViewState<F>> {
  if (!isRecord(value)) return view.getState()
  const sort = sortsOf(value.sort)
  return {
    ...(isRecord(value.filter)
      ? { filter: view.resource.filterOf(storedFilter(view.resource.in(locale), value.filter)) }
      : {}),
    ...(typeof value.search === "string" ? { search: value.search } : {}),
    ...(sort ? { sort } : {}),
    ...(value.page === undefined ? {} : { page: Number(value.page) }),
    ...(typeof value.scope === "string" ? { scope: value.scope } : {}),
  }
}

/** The page's cells that edit in place, for `editCell`. */
type ResourceViewCells = {
  check: (id: string, column: string) => string | undefined
  edit: (id: string, column: string, value: unknown) => Promise<unknown>
}

type ResourceViewAgentProps<T, F, Id> = {
  view: View<T, F, Id>
  pageCount?: number
  sortable?: readonly string[]
  cells?: ResourceViewCells | undefined
}

/**
 * The view for agents, named "Customers list": `filter`, `search`, `sort`, `page`, the saved views (`shareView` takes a
 * view's id and the groups' ids or names), the selection, `link` (the URL of the view now, or of
 * `{ filter, search, sort, page, scope }`) and `editCell(id, column, value)` for a table's editable columns, each
 * refusing with why. An amount in minor units is given as it reads: 12.34, not 1234. `removeView` is on "Delete customers views", which needs a person's approval.
 */
function ResourceViewAgent<T, F, Id>({ view, pageCount, sortable, cells }: ResourceViewAgentProps<T, F, Id>) {
  const { locale, router } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const viewLabels = useLabels(viewLabelsOf)
  const viewSharingLabels = useLabels(viewSharingLabelsOf)
  const session = useAgentSession()
  const handle = useMemo<ResourceViewHandle>(() => {
    const words = viewSharingLabels
    // Security: what the person never sees is refused as a name that doesn't exist.
    const unseen = (subject: RefusalSubject, names: readonly string[]) => {
      const name = names.find((each) => !isNamedAs(subject, view.resource, each, session))
      return name === undefined ? undefined : refuseUnknown(subject, name, locale).reason
    }
    const noColumn = (column: unknown) => refuseUnknown(RefusalSubject.editableColumn, stringOf(column), locale).reason
    const resolve = (id: unknown, audience: unknown) => {
      const { audience: entries, missing } = audienceFromNames(audience, view.views.audiences({ session }), words)
      if (missing !== undefined) return { entries, refused: words.cantShareWith(missing) }
      return { entries, refused: decisionReason(view.views.checkShare(String(id), entries, { session })) }
    }
    const audienceOf = (audience: unknown) =>
      audienceFromNames(audience, view.views.audiences({ session }), words).audience
    return {
      refusal: labels.refusal,
      filter(field, value) {
        const key = String(field)
        const refused = unseen(RefusalSubject.filter, [key]) ?? decisionReason(view.checkFilter(key))
        if (refused === undefined) view.setFilter(key, storedFilter(view.resource.in(locale), { [key]: value })[key])
        return refused
      },
      search(text) {
        view.setSearch(typeof text === "string" ? text : "")
        return undefined
      },
      sort(field, direction) {
        const key = String(field)
        const hidden = unseen(RefusalSubject.sortableColumn, [key])
        if (hidden !== undefined) return hidden
        if (sortable && !sortable.includes(key)) return refuseUnknown(RefusalSubject.sortableColumn, key, locale).reason
        view.setSort([sortOf(key, direction)])
        return undefined
      },
      page(page) {
        const number = Number(page)
        const refused = decisionReason(view.checkPage(number, pageCount))
        if (refused === undefined) view.setPage(number)
        return refused
      },
      applyView: (id) => decisionReason(view.views.apply(String(id))),
      async saveView(label) {
        const saved = await view.views.save(String(label), { session })
        return { id: saved.id, label: saved.label }
      },
      checkSaved: (id) =>
        decisionReason(view.views.checkSaved(String(id))) ??
        decisionReason(view.views.checkEdit(String(id), { session })),
      checkShare: (id, audience) => decisionReason(view.views.checkSaved(String(id))) ?? resolve(id, audience).refused,
      async shareView(id, audience) {
        const shared = await view.views.share(String(id), audienceOf(audience), { session })
        return { id: shared.id, label: shared.label, audience: shared.audience ?? [] }
      },
      async updateView(id) {
        const saved = await view.views.update(String(id), { session })
        return { id: saved.id, label: saved.label }
      },
      async renameView(id, label) {
        const saved = await view.views.rename(String(id), String(label).trim(), { session })
        return { id: saved.id, label: saved.label }
      },
      async setDefaultView(id) {
        await view.views.setDefault(id === undefined || id === null ? undefined : stringOf(id), { session })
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
      checkLink(state) {
        const { filter = {}, sort = [], scope, page = 1 } = linkState(view, state, locale)
        const hidden =
          unseen(RefusalSubject.filter, Object.keys(filter)) ??
          unseen(
            RefusalSubject.sortableColumn,
            sort.map(({ field }) => field),
          )
        if (hidden !== undefined) return hidden
        const checks = [
          ...Object.keys(filter).map((key) => view.checkFilter(key)),
          view.checkScope(scope),
          view.checkPage(page),
        ]
        return checks.map(decisionReason).find((reason) => reason !== undefined)
      },
      link: (state) => new URL(view.url(linkState(view, state, locale), { router }), document.baseURI).href,
      checkCell: (id, column) => (cells ? cells.check(stringOf(id), stringOf(column)) : noColumn(column)),
      editCell: (id, column, value) =>
        cells
          ? cells.edit(stringOf(id), stringOf(column), value)
          : Promise.reject(
              new ActionRefusedError(
                "editCell",
                { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: noColumn(column) },
                labels.refusal,
              ),
            ),
    }
  }, [view, pageCount, sortable, session, labels.refusal, viewSharingLabels, locale, router, cells])
  const remover = useMemo<ResourceViewRemoveHandle>(
    () => ({
      refusal: labels.refusal,
      gate: (id) =>
        decisionReason(view.views.checkSaved(String(id))) ??
        decisionReason(view.views.checkRemove(String(id), { session })),
      async removeView(id) {
        await view.views.remove(String(id), { session })
        return true
      },
    }),
    [view, session, labels.refusal],
  )
  const other = view.resource.in(locale).label(2)
  return (
    <>
      <ViewRoot handle={handle} aria-label={labels.listTool(other)} className="sr-only" />
      <ViewRemoveRoot
        handle={remover}
        aria-label={viewLabels.removeViews(other)}
        data-agent-confirm={viewLabels.removeViews(other)}
        className="sr-only"
      />
    </>
  )
}

export { ResourceViewAgent }
export type { ResourceViewAgentProps, ResourceViewCells }
