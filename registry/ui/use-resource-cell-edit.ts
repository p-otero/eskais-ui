"use client"

import {
  ActionRefusedError,
  DecisionKind,
  RefusalKind,
  type DataLabels,
  type Locale,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"
import { RefusalSubject, refuseUnknown } from "@eskais/app-sdk/blocks"
import { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useMemo } from "react"

import { cellFields, isChosen } from "@/components/ui/resource-cell-fields"
import type { ResourceViewCells } from "@/components/ui/resource-view-agent"
import { LazyStatus, LoadStart, lazyModule, useDeclaredModule } from "@/components/ui/use-lazy-module"

// Perf: a table loads its cells' editors only when one of its columns edits in place.
const editPart = lazyModule(() => import("@/components/ui/resource-cell-edit"), { start: LoadStart.used })

/** `editCell` for agents before the editors are here: it waits for them, then goes through the same checks. */
function agentCellsOnArrival(
  arrive: () => Promise<ResourceViewCells>,
  columns: readonly { key: string; editable?: boolean | undefined }[],
  { labels, locale }: { labels: DataLabels; locale: Locale },
): ResourceViewCells {
  return {
    check: (_id, key) =>
      columns.some((column) => column.key === key && column.editable === true)
        ? undefined
        : refuseUnknown(RefusalSubject.editableColumn, key, locale).reason,
    async edit(id, key, value) {
      const cells = await arrive()
      const refused = cells.check(id, key)
      if (refused !== undefined)
        throw new ActionRefusedError(
          "editCell",
          { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: refused },
          labels.refusal,
        )
      return cells.edit(id, key, value)
    },
  }
}

/** What brings a table's cell editors, for a `LazyRetry` when they couldn't load. */
const cellEditParts = [editPart]

const noColumns: ReadonlySet<string> = new Set()

/**
 * Edits a table's cells in place, for its `editable` columns. People and agents go through the same checks: `update`
 * on the record, the field's `readOnly`, its own limits and the resource's schema. A table that edits reads as it
 * does at rest until the editors are here; one that doesn't never loads them. `failed` when they
 * couldn't load.
 */
function useResourceCellEdit<T, Id, F>(resourceProp: Resource<T, Id, F>, columns: readonly ResolvedColumn<T>[]) {
  const { session, labels, errors, locale, localeCode, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const edits = columns.some((column) => column.editable === true)
  const { part, status } = useDeclaredModule(editPart, edits)
  const cells = useMemo(
    () =>
      part && {
        editor: part.createCellEditor(columns, { session, labels, errors, locale, localeCode, resource, mutations }),
        editableCell: part.editableCell,
        cellsForAgents: part.cellsForAgents,
      },
    [part, columns, session, labels, errors, locale, localeCode, resource, mutations],
  )
  // Spec: an agent that edits before the editors are here waits for them, rather than hear that nothing edits.
  const arriving = edits && part === undefined && status !== LazyStatus.failed
  // Spec: a cell that will choose its value grows to a finger's height on a touch screen, so its row keeps that height now.
  const chosen = useMemo(
    () =>
      arriving
        ? new Set([...cellFields(resource, columns)].flatMap(([key, field]) => (isChosen(field) ? [key] : [])))
        : noColumns,
    [arriving, resource, columns],
  )
  const cellsOnArrival = async () => {
    const loaded = await editPart.load()
    return {
      editor: loaded.createCellEditor(columns, { session, labels, errors, locale, localeCode, resource, mutations }),
      cellsForAgents: loaded.cellsForAgents,
    }
  }
  return {
    cells,
    chosen,
    cellsOnArrival: arriving ? cellsOnArrival : undefined,
    failed: edits && status === LazyStatus.failed,
  }
}

export { agentCellsOnArrival, cellEditParts, useResourceCellEdit }
