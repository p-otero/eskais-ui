"use client"

import { reasonOf } from "../../core/decision.ts"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import { TargetKind, DecisionKind } from "../../core/constants.ts"
import type { Action } from "../../action/action.ts"
import type { ActionOn } from "../../action/action-on.ts"
import type { ActionResult } from "../../action/action-result.ts"
import type { ActionButtonProps } from "../action-items.ts"
import { createActionDialogBinding, type ActionDialogBindingInputs } from "../action-dialog-controller.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useOnTarget } from "./use-on-target.ts"
import type { ActionState, InputArgs } from "./use-action.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

const noTarget = { kind: TargetKind.none } as const

export type UseActionDialogOptions<R, T = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean
  /** The result and the action's `success` message for it, in the `DataLayer`'s language, as `useActionForm` gives. */
  onSuccess?: (result: R, message: string | undefined) => void
}

export type ActionDialogState<R, E extends string | number = never, I = unknown> = Omit<
  ActionState<R, I, E>,
  "run" | "props"
> & {
  open: boolean
  /** Opens or closes it; closing forgets the error, and a run still going finishes on its own. */
  setOpen(open: boolean): void
  /**
   * A second press while it runs gets the same promise; the next run of the same input keeps its idempotency key.
   * Never rejects: `{ ok: true, value }`, or why not, the error staying inside the dialog.
   */
  run(...input: InputArgs<I>): Promise<ActionResult<R, E>>
  /** For the button that opens it: off while the checks refuse it, busy while it runs. */
  props: ActionButtonProps
}

/** The error stays in the dialog rather than a toast; on success it closes and the action's `invalidates` refresh. */
export function useActionDialog<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  { on, closeOnSuccess = true, onSuccess }: UseActionDialogOptions<R, NoInfer<T>> = {},
): ActionDialogState<R, E, I> {
  const target = useOnTarget(on)
  const layer = useDataLayer()
  const labels = actionLabelsOf(layer.locale)
  const client = useQueryClient()
  const [binding] = useState(() =>
    createActionDialogBinding(action, {
      client,
      target,
      closeOnSuccess,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: ActionDialogBindingInputs<T, I, R, E> = {
    source: action,
    target,
    session: layer.session,
    errors: layer.errors,
    locale: layer.locale,
    labels,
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
      labels,
      audit: layer.audit,
    })
  }, [binding, action, target, layer.session, layer.errors, layer.locale, labels, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const run = useCallback(
    (...[input]: InputArgs<I>) => binding.runWith(input, { closeOnSuccess, onSuccess }),
    [binding, closeOnSuccess, onSuccess],
  )
  const visible = action.visibleFor(target ?? noTarget, { session: layer.session })
  return {
    ...snapshot,
    reason: reasonOf(snapshot.decision),
    visible,
    reset: binding.controller.reset,
    setOpen: binding.controller.setOpen,
    run,
    props: {
      disabled: snapshot.decision.kind === DecisionKind.denied || snapshot.isPending,
      ...(snapshot.isPending ? { "aria-busy": true } : {}),
      ...(visible ? {} : { hidden: true }),
      onClick: () => {
        binding.controller.setOpen(true)
        return undefined
      },
    },
  }
}
