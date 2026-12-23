"use client"

import { dataLabelsOf, TargetKind, type AnyAction, type Session } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import type { ComponentProps } from "react"

import { actionOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { LazyRetry } from "@/components/ui/lazy-retry"
import type { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import type { ResourceRowActionsProps } from "@/components/ui/resource-row-actions"
import type { SelectionBarProps } from "@/components/ui/resource-selection-bar"
import { LazyStatus, LoadStart, lazyModule, useLazyModules } from "@/components/ui/use-lazy-module"

// Perf: a table's row menu and selection bar load only when it has them, so a plain list carries neither. The agent's
// actions come with whichever loads: a table has them exactly when it has row or bulk actions.
const rowActionsPart = lazyModule(() => import("@/components/ui/resource-row-actions"), { start: LoadStart.used })
const selectionPart = lazyModule(() => import("@/components/ui/resource-selection-bar"), { start: LoadStart.used })

const rowActionsParts = [rowActionsPart]
const selectionParts = [selectionPart]

const agentsWithSelection = (selectable: boolean, hasRowActions: boolean) => selectable && !hasRowActions

function LoadedPart({ parts }: { parts: Parameters<typeof useLazyModules>[0] }) {
  const labels = useLabels(dataLabelsOf)
  return useLazyModules(parts) === LazyStatus.failed ? <LazyRetry modules={parts} labels={labels} /> : null
}

/** Starts loading the actions' parts a table has, beside its first page. */
function preloadTableActions({ menu, selection, agents }: { menu: boolean; selection: boolean; agents: boolean }) {
  const parts = [
    menu && rowActionsPart,
    selection && selectionPart,
    agents && (agentsWithSelection(selection, menu) ? selectionPart : rowActionsPart),
  ]
  for (const part of parts) if (part !== false) part.load().catch(() => {})
}

type ResourceTableActionsProps = Omit<ComponentProps<typeof ResourceActionAgent>, "action"> & {
  /** Whether its rows have a menu. */
  hasRowActions: boolean
  selectable: boolean
  /** What agents can run on its rows. */
  actions: readonly AnyAction[]
}

/**
 * Loads what a table's actions need beside its first page, says so with a retry when it can't, and offers the actions to
 * agents.
 */
function ResourceTableActions({ hasRowActions, selectable, actions, ...props }: ResourceTableActionsProps) {
  return (
    <>
      {hasRowActions ? <LoadedPart parts={rowActionsParts} /> : null}
      {selectable ? <LoadedPart parts={selectionParts} /> : null}
      {actions.length > 0 ? (
        <TableActionAgents
          withSelection={agentsWithSelection(selectable, hasRowActions)}
          actions={actions}
          {...props}
        />
      ) : null}
    </>
  )
}

type TableActionAgentsProps = Omit<ResourceTableActionsProps, "hasRowActions" | "selectable"> & {
  withSelection: boolean
}

function TableActionAgents({ withSelection, actions, ...props }: TableActionAgentsProps) {
  const part = withSelection ? selectionPart : rowActionsPart
  const agent =
    useLazyModules(withSelection ? selectionParts : rowActionsParts) === LazyStatus.ready ? part.loaded() : undefined
  if (agent === undefined) return null
  return actions.map((action) => <agent.ResourceActionAgent key={action.id} action={action} {...props} />)
}

function TableRowActions<T, Id, F>(props: ResourceRowActionsProps<T, Id, F>) {
  const menu = useLazyModules(rowActionsParts) === LazyStatus.ready ? rowActionsPart.loaded() : undefined
  if (menu === undefined) return <span aria-hidden="true" className="inline-block size-control align-middle" />
  return <menu.ResourceRowActions {...props} />
}

function rowActionsCell<T, Id, F>(props: ResourceRowActionsProps<T, Id, F>) {
  return <TableRowActions {...props} />
}

/** Whether the session sees an action on one of the rows, or could once there are any. */
function offersOnRows(entries: readonly ActionEntry[], rows: readonly unknown[], session: Session | undefined) {
  return entries.some(
    (entry) =>
      rows.length === 0 || rows.some((row) => actionOf(entry).visibleFor({ kind: TargetKind.row, row }, { session })),
  )
}

/** The selection bar, and its place while it loads. */
function TableSelectionBar<T, Id, F>(props: SelectionBarProps<T, Id, F>) {
  const bar = useLazyModules(selectionParts) === LazyStatus.ready ? selectionPart.loaded() : undefined
  if (bar === undefined) return <div aria-hidden="true" className="min-h-field-control" />
  return <bar.ResourceSelectionBar {...props} />
}

export { offersOnRows, preloadTableActions, ResourceTableActions, rowActionsCell, TableSelectionBar }
export type { ResourceTableActionsProps }
