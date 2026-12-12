"use client"

import { useCallback, useState } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { isBulkResult } from "../../action/bulk.ts"
import { ActionTargetKind } from "../../core/constants.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useAction, type ActionState } from "./use-action.ts"

export type UseActionDialogOptions<R> = {
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean
  /** The result and the action's `success` message for it, in the `DataLayer`'s language, as `useActionForm` gives. */
  onSuccess?: (result: R, message: string | undefined) => void
}

export type ActionDialogState<R> = Omit<ActionState<R>, "run"> & {
  open: boolean
  /** Opens or closes it; closing forgets the error, and a submit still running finishes on its own. */
  setOpen(open: boolean): void
  /**
   * A second press while it runs gets the same promise; the next submit of the same input keeps its idempotency key.
   * Resolves `undefined` on failure instead of rejecting, leaving the error in `error`.
   */
  submit(input?: unknown): Promise<R | undefined>
}

/** The error stays in the dialog rather than a toast; on success it closes and the action's `invalidates` refresh. */
export function useActionDialog<T, I, R>(
  action: Action<T, I, R>,
  target?: ActionTarget<T>,
  { closeOnSuccess = true, onSuccess }: UseActionDialogOptions<R> = {},
): ActionDialogState<R> {
  const { locale } = useDataLayer()
  const { run, reset, ...state } = useAction(action, target)
  const [open, setOpenState] = useState(false)

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      if (!next) reset()
    },
    [reset],
  )

  const submit = useCallback(
    async (input?: unknown) => {
      try {
        const result = await run(input, target === undefined ? {} : { target })
        if (closeOnSuccess) setOpenState(false)
        if (onSuccess) {
          const count = isBulkResult(result)
            ? result.succeeded.length
            : (action.countOf(target ?? { kind: ActionTargetKind.none }) ?? 0)
          onSuccess(result, action.in(locale).successText(result, count))
        }
        return result
      } catch {
        return undefined
      }
    },
    [action, closeOnSuccess, locale, onSuccess, run, target],
  )

  return { ...state, reset, open, setOpen, submit }
}
