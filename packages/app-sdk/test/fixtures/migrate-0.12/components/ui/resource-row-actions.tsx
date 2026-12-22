"use client"

import {
  ActionScope,
  ActionTargetKind,
  refusalReason,
  ResourceAction,
  TargetKind,
  type AnyResource,
  type Resource,
} from "@eskais/app-sdk"
import { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { lazy, Suspense, useState, type ComponentType } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceActionsMenu } from "@/components/ui/resource-actions-menu"
import { toast } from "@/components/ui/toast"

const noActions: readonly ActionEntry[] = []

const loadHistory = () => import("@/components/ui/resource-history")

// Perf: the timeline loads when a row asks for it, so a table doesn't carry it.
const ResourceHistoryDialog = lazy<
  ComponentType<{ resource: AnyResource; row: unknown; open: boolean; onOpenChange: (open: boolean) => void }>
>(() => loadHistory().then((module) => ({ default: module.ResourceHistoryDialog })))

type ResourceRowActionsProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  /** Each an action, or `{ action, fields, form }` to open its input form with those fields. */
  actions?: readonly ActionEntry[]
  onOpen?: (row: T) => void
  onEdit?: (row: T) => void
  /** Buttons in the row, in a group named "Actions for <title>", instead of a menu. */
  inline?: boolean
  /** "View history" for a resource with `audit.history`, when the session may see it. Default true. */
  history?: boolean
}

/**
 * A row's menu, named "Actions for <title>": open, edit, the actions for a row, and delete behind a destructive
 * confirmation. What the row can't do is left out or disabled with why. `inline` shows them as buttons in the row.
 */
function ResourceRowActions<T, Id, F>({
  resource: resourceProp,
  row,
  actions = noActions,
  onOpen,
  onEdit,
  inline = false,
  history = true,
}: ResourceRowActionsProps<T, Id, F>) {
  const { labels, session, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const [removing, setRemoving] = useState(false)
  const [viewingHistory, setViewingHistory] = useState(false)
  const title = resource.title(row)
  const id = resource.idOf(row)
  const canViewHistory = history && resource.check(ResourceAction.history, row, { session }) === true
  const canUpdate = refusalReason(
    resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }),
  )
  const canRemove = refusalReason(
    resource.check(ResourceAction.remove, row, { session, notAllowed: labels.notAllowed }),
  )
  const target = { kind: ActionTargetKind.row, row } as const
  const ownActions = actions.filter((entry) => actionOf(entry).scopes.includes(ActionScope.row))
  const confirmRemove = (
    <ConfirmDialog
      tone="destructive"
      agentConfirm={labels.removeAgentConfirm(title)}
      title={labels.confirmRemove(title)}
      description={labels.confirmRemoveDescription}
      labels={{ confirm: labels.confirmRemoveButton ?? labels.remove, cancel: labels.cancel }}
      open={removing}
      onOpenChange={setRemoving}
      onConfirm={async () => {
        await mutations.remove({ kind: TargetKind.ids, ids: [id] })
        toast.success(labels.removed(1, resource.label(1)))
      }}
    />
  )
  // Perf: a table has a menu per row, so the dialog mounts only once a row asks for it.
  const historyDialog =
    canViewHistory && viewingHistory ? (
      <Suspense fallback={null}>
        <ResourceHistoryDialog resource={resource} row={row} open={viewingHistory} onOpenChange={setViewingHistory} />
      </Suspense>
    ) : null
  if (inline)
    return (
      <fieldset
        aria-label={labels.rowActions(title)}
        data-slot="resource-row-buttons"
        className="m-0 flex min-w-0 flex-wrap items-center justify-end gap-inline border-0 p-0"
      >
        {onEdit && canUpdate === undefined ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onEdit(row)
            }}
          >
            {labels.edit}
          </Button>
        ) : null}
        {ownActions.map((entry) => (
          <ResourceActionButton key={actionOf(entry).id} action={actionOf(entry)} target={target} {...formOf(entry)} />
        ))}
        {canViewHistory ? (
          <Button
            variant="outline"
            size="sm"
            onPointerEnter={() => {
              void loadHistory()
            }}
            onClick={() => {
              setViewingHistory(true)
            }}
          >
            {labels.history.view}
          </Button>
        ) : null}
        {canRemove === undefined ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRemoving(true)
            }}
          >
            {labels.remove}
          </Button>
        ) : null}
        {confirmRemove}
        {historyDialog}
      </fieldset>
    )
  return (
    <>
      <ResourceActionsMenu
        label={labels.rowActions(title)}
        actions={ownActions}
        target={target}
        before={
          <>
            {onOpen ? (
              <DropdownMenuItem
                value="$open"
                onSelect={() => {
                  onOpen(row)
                }}
              >
                {labels.open}
              </DropdownMenuItem>
            ) : null}
            {onEdit && canUpdate === undefined ? (
              <DropdownMenuItem
                value="$edit"
                onSelect={() => {
                  onEdit(row)
                }}
              >
                {labels.edit}
              </DropdownMenuItem>
            ) : null}
          </>
        }
        after={
          canViewHistory ? (
            <DropdownMenuItem
              value="$history"
              onSelect={() => {
                setViewingHistory(true)
              }}
            >
              {labels.history.view}
            </DropdownMenuItem>
          ) : null
        }
        removeLabel={labels.remove}
        onRemove={
          canRemove === undefined
            ? () => {
                setRemoving(true)
              }
            : undefined
        }
        onOpenChange={(open) => {
          if (open && canViewHistory) void loadHistory()
        }}
      />
      {confirmRemove}
      {historyDialog}
    </>
  )
}

export { ResourceRowActions }
export type { ResourceRowActionsProps }
