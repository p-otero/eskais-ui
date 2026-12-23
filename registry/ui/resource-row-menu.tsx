"use client"

import type { AnyResource } from "@eskais/app-sdk"
import type { ActionOverrides } from "@eskais/app-sdk/blocks/react"
import type { RowActions } from "@eskais/app-sdk/react"
import { lazy, Suspense, type ComponentType } from "react"

import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import type { ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionsMenu } from "@/components/ui/resource-actions-menu"
import { OpenedAction } from "@/components/ui/resource-opened-action"

const loadHistory = () => import("@/components/ui/resource-history")

// Perf: the timeline loads when a row asks for it, so a table doesn't carry it.
const ResourceHistoryDialog = lazy<
  ComponentType<{ resource: AnyResource; row: unknown; open: boolean; onOpenChange: (open: boolean) => void }>
>(() => loadHistory().then((module) => ({ default: module.ResourceHistoryDialog })))

type RowDialogsProps<T> = {
  resource: AnyResource
  row: T
  menu: RowActions<ActionEntry>
  overrides: ActionOverrides
}

/** What a row's items open: the confirmation of a delete, its history, and an action that confirms or takes input. */
function RowDialogs<T>({ resource, row, menu, overrides }: RowDialogsProps<T>) {
  return (
    <>
      <ConfirmDialog
        tone="destructive"
        agentConfirm={menu.removal.agentConfirm}
        title={menu.removal.title}
        description={menu.removal.description}
        labels={{ confirm: menu.removal.confirmLabel, cancel: menu.removal.cancelLabel }}
        open={menu.removal.open}
        onOpenChange={menu.removal.onOpenChange}
        onConfirm={menu.removal.confirm}
      />
      {menu.opened !== undefined && menu.opened === menu.history ? (
        <Suspense fallback={null}>
          <ResourceHistoryDialog
            resource={resource}
            row={row}
            open
            onOpenChange={(open) => {
              if (!open) menu.close()
            }}
          />
        </Suspense>
      ) : null}
      <OpenedAction
        opened={menu.opened}
        on={row}
        close={menu.close}
        onSuccess={menu.done}
        onError={menu.failed}
        overrides={overrides}
      />
    </>
  )
}

export { loadHistory, ResourceActionsMenu, RowDialogs }
export type { RowDialogsProps }
