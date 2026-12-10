"use client"

import {
  ActionTargetKind,
  ActionScope,
  ResourceAction,
  TargetKind,
  type AnyResource,
  type Resource,
} from "@eskais/app-sdk"
import { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { MoreHorizontalIcon } from "lucide-react"
import { lazy, Suspense, useState, type ComponentType } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"
import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionButton, runActionNow, runsAtOnce, type AnyAction } from "@/components/ui/resource-actions"
import { reasonOf } from "@/components/ui/resource-kit"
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

const singleStep = (keys: string | undefined) => (keys === undefined || /\s/u.test(keys.trim()) ? undefined : keys)

const openValue = "$open"
const editValue = "$edit"
const removeValue = "$remove"
const historyValue = "$history"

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
  const { labels, session, i18n, errors, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const client = useQueryClient()
  const [running, setRunning] = useState<{ action: AnyAction; entry: ActionEntry } | null>(null)
  const [removing, setRemoving] = useState(false)
  const [viewingHistory, setViewingHistory] = useState(false)
  const title = resource.title(row)
  const id = resource.idOf(row)
  const canViewHistory = history && resource.check(ResourceAction.history, row, { session }) === true
  const canUpdate = reasonOf(resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }))
  const canRemove = reasonOf(resource.check(ResourceAction.remove, row, { session, notAllowed: labels.notAllowed }))
  const target = { kind: ActionTargetKind.row, row } as const
  const rowActions = actions
    .map((entry) => ({ entry, action: actionOf(entry).in(i18n) }))
    .filter(({ action }) => action.scopes.includes(ActionScope.row) && action.visibleFor(target, { session }))
  const select = (value: string) => {
    if (value === openValue) onOpen?.(row)
    else if (value === editValue) onEdit?.(row)
    else if (value === removeValue) setRemoving(true)
    else if (value === historyValue) setViewingHistory(true)
    else setRunning(rowActions.find(({ action }) => action.id === value) ?? null)
  }
  const runNow = (action: AnyAction) => () => runActionNow(client, action, target, { labels, session, i18n, errors })
  const confirmRemove = (
    <ConfirmDialog
      tone="destructive"
      agentConfirm={labels.removeAgentConfirm(title)}
      title={labels.confirmRemove(title)}
      description={labels.confirmRemoveDescription}
      confirmLabel={labels.remove}
      labels={{ cancel: labels.cancel }}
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
        {rowActions.map(({ action, entry }) => (
          <ResourceActionButton key={action.id} action={action} target={target} {...formOf(entry)} />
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
      <DropdownMenu
        onAction={(value) => {
          select(value)
        }}
        onOpenChange={(open) => {
          if (open && canViewHistory) void loadHistory()
        }}
      >
        <DropdownMenuTrigger variant="ghost" size="icon" aria-label={labels.rowActions(title)}>
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {onOpen ? <DropdownMenuItem value={openValue}>{labels.open}</DropdownMenuItem> : null}
          {onEdit && canUpdate === undefined ? (
            <DropdownMenuItem value={editValue}>{labels.edit}</DropdownMenuItem>
          ) : null}
          {rowActions.map(({ action }) => (
            <ResourceActionMenuItem
              key={action.id}
              {...(runsAtOnce(action) ? { run: runNow(action) } : { value: action.id })}
              shortcut={singleStep(action.options.shortcut)}
              reason={reasonOf(action.check(target, { session, notAllowed: labels.notAllowed }))}
            >
              {action.labelFor(row)}
              {singleStep(action.options.shortcut) === undefined ? null : <DropdownMenuShortcut />}
            </ResourceActionMenuItem>
          ))}
          {canViewHistory ? <DropdownMenuItem value={historyValue}>{labels.history.view}</DropdownMenuItem> : null}
          {canRemove === undefined ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem value={removeValue} destructive>
                {labels.remove}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {running ? (
        <ResourceActionButton
          action={running.action}
          target={target}
          {...formOf(running.entry)}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) setRunning(null)
          }}
          onDone={() => {
            setRunning(null)
          }}
        />
      ) : null}
      {confirmRemove}
      {historyDialog}
    </>
  )
}

export { ResourceRowActions }
export type { ResourceRowActionsProps }
