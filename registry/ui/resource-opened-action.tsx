"use client"

import type { ActionOn, AppError } from "@eskais/app-sdk"
import type { ActionOverrides } from "@eskais/app-sdk/blocks/react"

import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionButton } from "@/components/ui/resource-actions"

type OpenedActionProps = {
  /** The hook's `opened`: an app action that confirms or takes input. */
  opened: { entry: ActionEntry | undefined } | undefined
  /** What it runs on; none (a global action) by default. */
  on?: ActionOn<unknown>
  close: () => void
  onSuccess?: (result: unknown) => void
  onError?: (error: AppError) => void
  /** What the screen changes of its actions, as the part's hook took them. */
  overrides?: ActionOverrides
}

/** The dialog of the app action a part's item opened, once its menu has closed. */
function OpenedAction({ opened, on, close, onSuccess, onError, overrides }: OpenedActionProps) {
  const entry = opened?.entry
  if (entry === undefined) return null
  return (
    <ResourceActionButton
      action={actionOf(entry)}
      on={on}
      {...formOf(entry)}
      hideTrigger
      open
      {...overrides}
      onOpenChange={(open) => {
        if (!open) close()
      }}
      onSuccess={(done) => {
        close()
        onSuccess?.(done.result)
      }}
      onError={(failed) => onError?.(failed.error)}
    />
  )
}

export { OpenedAction }
export type { OpenedActionProps }
