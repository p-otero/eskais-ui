"use client"

import { ActionTargetKind, ActionScope, ResourceAction, TargetKind, type Resource } from "@eskais/app-sdk"
import { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { MoreHorizontalIcon } from "lucide-react"
import { useState } from "react"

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
import { ResourceActionButton, runActionNow, runsAtOnce, type AnyAction } from "@/components/ui/resource-actions"
import { reasonOf } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"

const noActions: readonly AnyAction[] = []

type ResourceRowActionsProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  actions?: readonly AnyAction[]
  onOpen?: (row: T) => void
  onEdit?: (row: T) => void
  /** Buttons in the row, in a group named "Actions for <title>", instead of a menu. */
  inline?: boolean
}

const singleStep = (keys: string | undefined) => (keys === undefined || /\s/u.test(keys.trim()) ? undefined : keys)

const openValue = "$open"
const editValue = "$edit"
const removeValue = "$remove"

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
}: ResourceRowActionsProps<T, Id, F>) {
  const { labels, session, i18n, errors, resource } = useResourceLayer(resourceProp)
  const mutations = useResourceMutations(resource)
  const client = useQueryClient()
  const [running, setRunning] = useState<AnyAction | null>(null)
  const [removing, setRemoving] = useState(false)
  const title = resource.title(row)
  const id = resource.idOf(row)
  const canUpdate = reasonOf(resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }))
  const canRemove = reasonOf(resource.check(ResourceAction.remove, row, { session, notAllowed: labels.notAllowed }))
  const rowActions = actions
    .filter((action) => action.scopes.includes(ActionScope.row))
    .map((action) => action.in(i18n))
  const target = { kind: ActionTargetKind.row, row } as const
  const select = (value: string) => {
    if (value === openValue) onOpen?.(row)
    else if (value === editValue) onEdit?.(row)
    else if (value === removeValue) setRemoving(true)
    else setRunning(rowActions.find((entry) => entry.id === value) ?? null)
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
  if (inline)
    return (
      <fieldset
        aria-label={labels.rowActions(title)}
        data-slot="resource-row-buttons"
        className="m-0 flex min-w-0 flex-wrap items-center justify-end gap-inline border-0 p-0"
      >
        {onEdit && canUpdate === undefined ? (
          <Button variant="outline" size="sm" onClick={() => onEdit(row)}>
            {labels.edit}
          </Button>
        ) : null}
        {rowActions.map((action) => (
          <ResourceActionButton key={action.id} action={action} target={target} />
        ))}
        {canRemove === undefined ? (
          <Button variant="outline" size="sm" onClick={() => setRemoving(true)}>
            {labels.remove}
          </Button>
        ) : null}
        {confirmRemove}
      </fieldset>
    )
  return (
    <>
      <DropdownMenu onAction={(value) => select(String(value))}>
        <DropdownMenuTrigger variant="ghost" size="icon" aria-label={labels.rowActions(title)}>
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {onOpen ? <DropdownMenuItem value={openValue}>{labels.open}</DropdownMenuItem> : null}
          {onEdit && canUpdate === undefined ? (
            <DropdownMenuItem value={editValue}>{labels.edit}</DropdownMenuItem>
          ) : null}
          {rowActions.map((action) => (
            <ResourceActionMenuItem
              key={action.id}
              {...(runsAtOnce(action) ? { run: runNow(action) } : { value: action.id })}
              shortcut={singleStep(action.options.shortcut)}
              reason={reasonOf(action.check(target, { session, notAllowed: labels.notAllowed }))}
            >
              {action.label}
              {singleStep(action.options.shortcut) === undefined ? null : <DropdownMenuShortcut />}
            </ResourceActionMenuItem>
          ))}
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
          action={running}
          target={target}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) setRunning(null)
          }}
          onDone={() => setRunning(null)}
        />
      ) : null}
      {confirmRemove}
    </>
  )
}

export { ResourceRowActions }
export type { ResourceRowActionsProps }
