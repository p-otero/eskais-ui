"use client"

import type { Command as AppCommand } from "@eskais/app-sdk/features"

import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResourceActionButton, type AnyAction } from "@/components/ui/resource-actions"

type NavPendingDialogProps = {
  action: AnyAction | undefined
  command: AppCommand | undefined
  cancel: string
  close: () => void
  confirm: (command: AppCommand) => Promise<unknown>
}

/** The palette's action form or command confirmation, once a person picks one that asks first. */
function NavPendingDialog({ action, command, cancel, close, confirm }: NavPendingDialogProps) {
  const onOpenChange = (open: boolean) => {
    if (!open) close()
  }
  return (
    <>
      {action === undefined ? null : (
        <ResourceActionButton action={action} hideTrigger open onOpenChange={onOpenChange} onSuccess={close} />
      )}
      {command?.confirm === undefined ? null : (
        <ConfirmDialog
          open
          onOpenChange={onOpenChange}
          tone={command.destructive ? "destructive" : "default"}
          agentConfirm={command.confirm.description ?? command.confirm.title ?? command.label}
          title={command.confirm.title ?? command.label}
          description={command.confirm.description}
          labels={{
            confirm: command.confirm.confirmLabel ?? command.label,
            cancel: command.confirm.cancelLabel ?? cancel,
          }}
          onConfirm={() => confirm(command)}
        />
      )}
    </>
  )
}

export { NavPendingDialog }
