"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { createActionDialogBinding, type ActionDialogBindingInputs } from "../action-dialog-controller.ts"
import { useDataLayer } from "../data-layer.tsx"
import type { ActionState } from "./use-action.ts"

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
  const layer = useDataLayer()
  const client = useQueryClient()
  const [binding] = useState(() =>
    createActionDialogBinding(action, {
      client,
      target,
      closeOnSuccess,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: ActionDialogBindingInputs<T, I, R> = {
    source: action,
    target,
    session: layer.session,
    errors: layer.errors,
    locale: layer.locale,
    labels: layer.labels,
    approvals: layer.approvals,
    audit: layer.audit,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      source: action,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
    })
  }, [binding, action, target, layer.session, layer.errors, layer.locale, layer.labels, layer.approvals, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const submit = useCallback(
    (input?: unknown) => binding.submitWith(input, { closeOnSuccess, onSuccess }),
    [binding, closeOnSuccess, onSuccess],
  )
  return {
    ...snapshot,
    reset: binding.controller.reset,
    setOpen: binding.controller.setOpen,
    submit,
  }
}
