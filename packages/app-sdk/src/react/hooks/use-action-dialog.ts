"use client"

import { useCallback, useState } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { useAction, type ActionState } from "./use-action.ts"

export type ActionDialogOptions<R> = {
  target?: ActionTarget<unknown>
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean
  onSuccess?: (result: R | undefined) => void
}

export type ActionDialogState<R> = Omit<ActionState<R>, "run"> & {
  open: boolean
  /** Opens or closes it; closing forgets the error, and a submit still running finishes on its own. */
  setOpen(open: boolean): void
  /**
   * Runs the action with the dialog's input. A second press while it runs gets the same promise; an error stays in
   * the dialog (`error`, `errorText`, `error.fields`), and the next submit of the same input keeps its idempotency
   * key. Resolves `undefined` instead of rejecting, so a form's submit handler needn't catch.
   */
  submit(input?: unknown): Promise<R | undefined>
}

/**
 * An action that opens a dialog: its open state, a guarded submit, its error kept inside the dialog rather than in a
 * toast, and the dialog closing when it succeeds. The action's `invalidates` refresh after it succeeds, as `useAction`
 * does.
 */
export function useActionDialog<T, I, R>(
  action: Action<T, I, R>,
  options: ActionDialogOptions<R> = {},
): ActionDialogState<R> {
  const { run, reset, ...state } = useAction(action)
  const [open, setOpenState] = useState(false)
  const { target, closeOnSuccess = true, onSuccess } = options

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
        onSuccess?.(result)
        return result
      } catch {
        return undefined
      }
    },
    [closeOnSuccess, onSuccess, run, target],
  )

  return { ...state, reset, open, setOpen, submit }
}
