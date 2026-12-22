"use client"

import type { ActionAttempt } from "../action-controller.ts"
import { doneOf, errorEventOf, type ActionDone, type ActionErrorEvent } from "../../action/action-done.ts"
import { afterRun } from "../../core/after-run.ts"
import { actionAttempt } from "../../action/action-call.ts"
import { useQueryClient } from "@tanstack/react-query"
import { noTarget, type ActionOn } from "../../action/action-on.ts"

import type { Action } from "../../action/action.ts"
import { ServiceFailure } from "../../core/errors.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { announceSuccess, errorTextOf, runWithNotice, type ActionOverrides, type NoticeRun } from "../action-notice.ts"
import type { Notify } from "../notice.ts"
import { useDataLayer, useLocalized } from "../data-layer.tsx"
import { useActionWith, type ActionState } from "./use-action.ts"
import { useOnTarget } from "./use-on-target.ts"

export type NoticedActionOptions<T = unknown, R = unknown> = {
  /** The row, the rows or a list's selection it runs on; nothing for a global action. */
  on?: ActionOn<T>
  /** Shows a run's notice: the app's toast. */
  notify: Notify
  /** Shows an error whose feedback is a dialog; a notice without it. */
  showDialog?: ((error: AppError, title: string | undefined) => void) | undefined
  /** Called after each run that went through, a retry from its notice too, with `{ action, id, result, is }`. */
  onSuccess?: ((done: ActionDone<Action<T, unknown, R>>) => void) | undefined
  /** Called after each run that failed, with `{ action, id, error }`; a 202 isn't one. */
  onError?: ((failed: ActionErrorEvent<Action<T, unknown, R>>) => void) | undefined
  /** What the screen changes of its success notice, Undo and optimistic change. */
  overrides?: ActionOverrides | undefined
}

export type NoticedActionState<R = unknown, I = unknown, E extends string | number = never> = Omit<
  ActionState<R, I, E>,
  "run"
> & {
  /** Runs it and tells the person how it ended; rejects with the failure, after its notice. */
  run: (input?: I) => Promise<R>
  /** For a dialog that shows the error itself: no notice for a failure, which rejects with its sentence. */
  runInDialog: (input?: I) => Promise<R>
  /**
   * Tells the person a run the dialog made is done, with Undo when it has one: `message` is the sentence the dialog
   * worked out, `false` for none; without it, the action's `success`.
   */
  announce: (result: R, message?: string | false) => void
}

/** `useAction` with what tells the person about a run: done with Undo, done for some rows with a retry, or failed. */
export function useNoticedAction<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  { on, notify, showDialog, onSuccess, onError, overrides }: NoticedActionOptions<NoInfer<T>, NoInfer<R>>,
): NoticedActionState<R, I, E> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const action = useLocalized(given)
  const target = useOnTarget(on) ?? noTarget
  function running(inDialog: boolean, attempt: ActionAttempt<R>): NoticeRun<R> {
    return {
      action,
      target,
      run: (input, options) => attempt(input, { ...options, optimistic: overrides?.optimistic?.[action.id] !== false }),
      layer,
      client,
      notify,
      overrides,
      inDialog,
      ...(showDialog ? { showDialog } : {}),
      ...(onSuccess
        ? { onSuccess: (result: R) => afterRun(() => onSuccess(doneOf<Action<T, unknown, R>>(action, result))) }
        : {}),
      ...(onError
        ? { onError: (error: AppError) => afterRun(() => onError(errorEventOf<Action<T, unknown, R>>(action, error))) }
        : {}),
    }
  }
  const state = useActionWith(action, { on }, (input, attempt) => runWithNotice(running(false, attempt), input))
  return {
    ...state,
    run: (input) => runWithNotice(running(false, state[actionAttempt]), input),
    runInDialog: async (input) => {
      try {
        return await runWithNotice(running(true, state[actionAttempt]), input)
      } catch (error) {
        const failure = layer.errors.classify(error)
        throw new ServiceFailure({ ...failure, message: errorTextOf(layer, failure) })
      }
    },
    announce: (result, message) => {
      announceSuccess(
        running(true, state[actionAttempt]),
        result,
        undefined,
        message === undefined ? undefined : { text: message },
      )
    },
  }
}
