"use client"

import { doneOf, errorEventOf, type ActionDone, type ActionErrorEvent } from "../../action/action-done.ts"
import type { QueryClient } from "@tanstack/query-core"
import { failedRun } from "../../action/failed-run.ts"
import { actionAttempt } from "../../action/action-call.ts"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action, ActionTarget, AnyAction } from "../../action/action.ts"
import { onTarget, type ActionOn } from "../../action/action-on.ts"
import type { ActionResult } from "../../action/action-result.ts"
import { AgentPolicy, TargetKind, DecisionKind, FeedbackPlace, type ActionStatus } from "../../core/constants.ts"
import { ActionRefusedError, reasonOf, refusalText, unavailableError, type Decision } from "../../core/decision.ts"
import type { AppError } from "../../errors/define-errors.ts"
import {
  createActionBinding,
  type ActionAttempt,
  type ActionBindingInputs,
  type ActionSubmitOptions,
  type Attempting,
} from "../action-controller.ts"
import { invalidateAfter } from "../resource-cache.ts"
import type { ActionButtonProps } from "../action-items.ts"
import { errorTextOf, layerNotify, runWithNotice, type NoticeRun } from "../action-notice.ts"
import { NoticeTone } from "../notice.ts"
import { afterRun } from "../../core/after-run.ts"
import { warnInDevelopment } from "../../core/development.ts"
import { useDataLayer, useLayerOf, type DataLayerValue } from "../data-layer.tsx"
import type { Session } from "../../session/session.ts"
import { useConfirmHost } from "./use-confirm-host.ts"
import { useOnTarget } from "./use-on-target.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

export { invalidateAfter, type ActionSubmitOptions }

/** An input argument, optional when the action takes none. */
export type InputArgs<I> = undefined extends I ? [input?: I] : [input: I]

export type ActionRunArgs<I> = undefined extends I
  ? [input?: I, options?: ActionSubmitOptions]
  : [input: I, options?: ActionSubmitOptions]

export type ActionState<R, I = unknown, E extends string | number = never> = {
  /**
   * Runs it through the one path (its input, the checks, concurrency, audit) and never rejects: `{ ok: true,
   * value }`, or `{ ok: false, reason, message }`, the failure also in `error` and `errorText`. Its success shows as a
   * toast and a failure at its place (`page`: the `FeedbackRegion`), each worded by its `success` and `error`. While a `block` action runs, the
   * same call again joins it and another target, input or session is refused.
   */
  run(...args: ActionRunArgs<I>): Promise<ActionResult<R, E>>
  status: ActionStatus
  isPending: boolean
  decision: Decision
  /** Why it can't run now; `undefined` when it can. */
  reason: string | undefined
  /** `false` when its `can` answers `Hidden` for this target: leave its control out (`props` carries `hidden`). */
  visible: boolean
  error: AppError | undefined
  errorText: string | undefined
  /** Where its failure shows: its code's `place`, its reason's, or a toast. */
  place: FeedbackPlace | undefined
  result: R | undefined
  /** Forgets the last result and error. */
  reset(): void
  /**
   * For its button: off while it can't run or runs, with why as its `title`, and run with the `input` given to
   * `useAction`. A press of one that confirms asks first in the `NavDialogs`, and with none on the page fails with why,
   * as a toast and to an agent; one an agent asks its person for (`agent: AgentPolicy.ask`) carries `data-agent-confirm`.
   */
  props: ActionButtonProps
}

export function useErrorText(): (error: AppError) => string {
  const { errors, locale } = useDataLayer()
  const labels = actionLabelsOf(locale)
  return useCallback((error) => errors.text(error, locale, labels.errors), [errors, locale, labels.errors])
}

const noTarget = { kind: TargetKind.none } as const

// Spec: the registry's Button waits on what a press returns and fails an agent's step with its rejection; it's handled
// here too, so a press on any other element leaves none unhandled.
function handled<V>(promise: Promise<V>): Promise<V> {
  promise.catch(() => undefined)
  return promise
}

// Spec: a press that joins an identical run already going tells nothing; the first press tells how it ended.
function noticeRun<R>(
  layer: DataLayerValue,
  client: QueryClient | undefined,
  action: AnyAction,
  target: ActionTarget<unknown>,
  attempt: (input?: unknown, options?: ActionSubmitOptions) => Promise<R>,
): NoticeRun<R> {
  return { action, target, run: attempt, layer, client, notify: layerNotify(layer, action.id), inline: true }
}

export type UseActionOptions<T, I = unknown, R = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** What `props` runs it with: the one at the press, through the same confirmation as without one. */
  input?: I
  /**
   * Called after each run of this hook that went through, with `{ action, id, result, is }` as every hook's
   * `onSuccess`: the place to save a file it made.
   */
  onSuccess?: ((done: ActionDone<Action<T, I, R>>) => void) | undefined
  /** Called after each run of this hook that failed, with `{ action, id, error }`; a 202 isn't one. */
  onError?: ((failed: ActionErrorEvent<Action<T, I, R>>) => void) | undefined
  /** Who runs it outside a `DataLayer`, `app.as(user)`, as `useActionForm`'s `as`: the hook then needs no providers. */
  as?: Session | undefined
}

export function useAction<T, I, R, E extends string | number = never>(
  source: Action<T, I, R, E>,
  options: UseActionOptions<NoInfer<T>, NoInfer<I>, NoInfer<R>> = {},
): ActionState<R, I, E> {
  return useActionWith(source, options)
}

/** `useAction` whose `props` run through `pressed`: `useNoticedAction`'s run, which tells the person how it ended. */
export function useActionWith<T, I, R, E extends string | number = never>(
  source: Action<T, I, R, E>,
  { on, input, onSuccess, onError, as: actor }: UseActionOptions<NoInfer<T>, NoInfer<I>, NoInfer<R>>,
  pressed?: (input: unknown, attempt: ActionAttempt<R>) => Promise<unknown>,
): Attempting<ActionState<R, I, E>, R> {
  const target = useOnTarget(on)
  const { layer, client } = useLayerOf(actor)
  const labels = actionLabelsOf(layer.locale)
  const [binding] = useState(() =>
    createActionBinding(source, {
      client,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: ActionBindingInputs<T, I, R, E> = {
    source,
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
      source,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
    })
  }, [binding, source, target, layer.session, layer.errors, layer.locale, labels, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const run = (given?: unknown, options: ActionSubmitOptions = {}): Promise<ActionResult<R, E>> => {
    const action = source.in(layer.locale)
    const attempt = (sent?: unknown, more?: ActionSubmitOptions) =>
      binding.controller[actionAttempt](sent, { ...options, ...more })
    const running: NoticeRun<R> = {
      ...noticeRun(layer, client, action, onTarget(target ?? noTarget, options.on), attempt),
      ...(onSuccess
        ? { onSuccess: (value: R) => afterRun(() => onSuccess(doneOf<Action<T, I, R>>(source, value))) }
        : {}),
      ...(onError
        ? { onError: (error: AppError) => afterRun(() => onError(errorEventOf<Action<T, I, R>>(source, error))) }
        : {}),
    }
    return runWithNotice(
      running,
      given,
      options.idempotencyKey === undefined ? {} : { idempotencyKey: options.idempotencyKey },
    ).then(
      (value): ActionResult<R, E> => ({ ok: true, value }),
      (failure: unknown) => {
        const error = binding.controller.getState().error ?? action.failureOf(layer.errors.classify(failure))
        const message = failure instanceof ActionRefusedError ? failure.decision.reason : errorTextOf(layer, error)
        return failedRun<E>(failure, error, message, (failed) => layer.errors.fieldTexts(failed, layer.locale))
      },
    )
  }
  const reason = reasonOf(snapshot.decision)
  const action = source.in(layer.locale)
  const acted = target ?? noTarget
  const visible = action.visibleFor(acted, { session: layer.session })
  const words = action.confirmFor(acted)
  const label = action.labelFor(acted.kind === TargetKind.row ? acted.row : undefined)
  const sentence = words?.description ?? words?.title ?? label
  const asks = action.agent === AgentPolicy.ask ? sentence : undefined
  // Spec: `useNoticedAction` runs through `pressed` for blocks that draw their own confirmation.
  useConfirmHost(words !== undefined && pressed === undefined, layer.dialogs, action.id)
  const runPressed = (given: unknown) =>
    pressed === undefined ? run(given) : handled(pressed(given, binding.controller[actionAttempt]))
  const press = () => {
    if (words === undefined) return runPressed(input)
    if (layer.dialogs.getSnapshot().host === undefined) {
      const failure = unavailableError(
        action.id,
        `${label} asks before it runs, and needs a dialog host under the <DataLayer>: render <NavDialogs /> from the blocks`,
        labels.refusal,
      )
      warnInDevelopment(refusalText(failure))
      binding.refuse(failure)
      const title = labels.refusal.unavailable(label, labels.refusals.confirmHost)
      layer.feedback.show({ tone: NoticeTone.error, title }, FeedbackPlace.toast, action.id)
      return handled(Promise.reject(failure))
    }
    void layer.dialogs
      .confirm({
        title: words.title ?? label,
        ...(words.description === undefined ? {} : { description: words.description }),
        confirmLabel: words.confirmLabel ?? label,
        ...(words.cancelLabel === undefined ? {} : { cancelLabel: words.cancelLabel }),
        ...(words.tone === undefined ? {} : { tone: words.tone }),
        ...(asks === undefined ? {} : { agentConfirm: asks }),
        ...(action.agent === AgentPolicy.never ? { agentHidden: true } : {}),
      })
      .then((confirmed) => (confirmed ? runPressed(input) : undefined))
      .catch(() => undefined)
    return undefined
  }
  return {
    ...snapshot,
    reason,
    visible,
    run,
    [actionAttempt]: binding.controller[actionAttempt],
    reset: binding.controller.reset,
    props: {
      disabled: snapshot.decision.kind === DecisionKind.denied || snapshot.isPending,
      ...(snapshot.isPending ? { "aria-busy": true } : {}),
      ...(visible ? {} : { hidden: true }),
      ...(reason === undefined ? {} : { title: reason }),
      ...(words === undefined && asks !== undefined ? { "data-agent-confirm": asks } : {}),
      ...(action.agent === AgentPolicy.never ? { "data-agent-hidden": "" as const } : {}),
      onClick: press,
    },
  }
}
