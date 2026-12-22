import type { QueryClient } from "@tanstack/query-core"
import { isAllowed } from "../core/decision.ts"

import type { Action, ActionTarget } from "../action/action.ts"
import type { ActionResult } from "../action/action-result.ts"
import { isBulkResult } from "../action/bulk.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { TargetKind } from "../core/constants.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import type { Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { afterRun } from "../core/after-run.ts"
import { createActionBinding, type ActionBindingInputs, type ActionSnapshot } from "./action-controller.ts"
import { onOfTarget, rowOfTarget } from "../action/action-on.ts"
import { noScreen, type OutcomeWays } from "../action/action-outcome.ts"
import { withTarget, type WithOn } from "../action/action-on.ts"

export type ActionDialogSnapshot<R> = ActionSnapshot<R> & {
  open: boolean
}

export type ActionDialogControllerActions<R, E extends string | number = never> = {
  /** Opens or closes it; closing forgets the error, and a run still going finishes on its own. */
  setOpen: (open: boolean) => void
  /**
   * A second press while it runs gets the same promise; the next run of the same input keeps its idempotency key.
   * Never rejects: a failure keeps the dialog open with the error inside.
   */
  run: (input?: unknown) => Promise<ActionResult<R, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

export type ActionDialogCallOptions<R> = {
  closeOnSuccess?: boolean | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
}

/** What `createActionDialog` takes: what it acts on as `on`, a row, rows or `view.selection.on(rows)`. */
export type ActionDialogControllerOptions<T, R> = WithOn<ActionDialogBindingOptions<T, R>, T>

export type ActionDialogBindingOptions<T, R> = {
  client: QueryClient
  target?: ActionTarget<T> | undefined
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean | undefined
  /** The result and the action's `success` message for it, in the controller's language. */
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
  /** Where a `success` or `error` function navigates and runs another action; without it, they warn in development. */
  ways?: OutcomeWays | undefined
  /** The message when the action has no `success` of its own: the app's `feedback.success.message`. */
  done?: string | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionDialogController<R, E extends string | number = never> = Controller<
  ActionDialogSnapshot<R>,
  ActionDialogControllerActions<R, E>
> &
  ActionDialogControllerActions<R, E> & {
    readonly actionId: string
  }

export type ActionDialogBindingInputs<T, I, R, E extends string | number = never> = {
  source: Action<T, I, R, E>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: ActionLabels
  audit: Audit | undefined
}

export type ActionDialogBinding<T, I, R, E extends string | number = never> = {
  controller: ActionDialogController<R, E>
  snapshotFor: (inputs: ActionDialogBindingInputs<T, I, R, E>) => ActionDialogSnapshot<R>
  sync: (inputs: ActionDialogBindingInputs<T, I, R, E>) => void
  runWith: (input?: unknown, callOptions?: ActionDialogCallOptions<R>) => Promise<ActionResult<R, E>>
}

function sameSnapshot<R>(a: ActionDialogSnapshot<R>, b: ActionDialogSnapshot<R>): boolean {
  const sameAllowed =
    isAllowed(a.decision) || isAllowed(b.decision) ? a.decision === b.decision : a.decision.reason === b.decision.reason
  return (
    a.open === b.open &&
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.place === b.place &&
    Object.is(a.result, b.result)
  )
}

export function createActionDialogBinding<T, I, R, E extends string | number = never>(
  initialSource: Action<T, I, R, E>,
  options: ActionDialogBindingOptions<T, R>,
): ActionDialogBinding<T, I, R, E> {
  let source = initialSource
  let target = options.target
  let locale = options.locale ?? appLocale.get()
  const defaultCloseOnSuccess = options.closeOnSuccess !== false
  const defaultOnSuccess = options.onSuccess

  const actionBinding = createActionBinding(initialSource, {
    client: options.client,
    target: options.target,
    session: options.session,
    errors: options.errors,
    locale,
    labels: options.labels,
    audit: options.audit,
    autoStart: false,
  })

  let ctrlCtx: ControllerContext | undefined
  let openCell: { get: () => boolean; set: (next: boolean) => void } | undefined
  let runImpl: ((input?: unknown, callOptions?: ActionDialogCallOptions<R>) => Promise<ActionResult<R, E>>) | undefined

  const base = defineController<ActionDialogSnapshot<R>, ActionDialogControllerActions<R, E>>(
    (ctx) => {
      ctrlCtx = ctx
      const inner = ctx.own(actionBinding.controller)
      const open = ctx.state(false)
      openCell = open

      const setOpen = (next: boolean): void => {
        open.set(next)
        if (!next) inner.reset()
      }

      const runWith = async (
        input?: unknown,
        callOptions?: ActionDialogCallOptions<R>,
      ): Promise<ActionResult<R, E>> => {
        const close = callOptions?.closeOnSuccess ?? defaultCloseOnSuccess
        const onSuccess = callOptions?.onSuccess ?? defaultOnSuccess
        const runSource = source
        const runTarget = target
        const runLocale = locale
        const result = await ctx.track(inner.run(input, runTarget === undefined ? {} : { on: onOfTarget(runTarget) }))
        if (!result.ok) return result
        if (close) open.set(false)
        if (onSuccess)
          afterRun(() => {
            const { value } = result
            const count = isBulkResult(value)
              ? value.succeeded.length
              : (runSource.countOf(runTarget ?? { kind: TargetKind.none }) ?? 0)
            const said = runSource.in(runLocale).successWords(value, {
              row: runTarget === undefined ? undefined : rowOfTarget(runTarget),
              input,
              count,
              ...(options.ways ?? noScreen(runSource.id)),
            })
            onSuccess(value, said === false ? undefined : (said ?? options.done))
          })
        return result
      }

      runImpl = runWith

      const run = (input?: unknown) => runWith(input)
      const reset = () => inner.reset()

      return {
        read: () => ({ ...inner.getState(), open: open.get() }),
        readServer: () => ({ ...inner.getServerState(), open: open.get() }),
        actions: { setOpen, run, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope, name: "actionDialog" },
  )

  function toActionInputs(inputs: ActionDialogBindingInputs<T, I, R, E>): ActionBindingInputs<T, I, R, E> {
    return {
      source: inputs.source,
      target: inputs.target,
      session: inputs.session,
      errors: inputs.errors,
      locale: inputs.locale,
      labels: inputs.labels,
      audit: inputs.audit,
    }
  }

  function sync(inputs: ActionDialogBindingInputs<T, I, R, E>): void {
    source = inputs.source
    target = inputs.target
    locale = inputs.locale
    actionBinding.sync(toActionInputs(inputs))
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionDialogBindingInputs<T, I, R, E>): ActionDialogSnapshot<R> {
    return { ...actionBinding.snapshotFor(toActionInputs(inputs)), open: openCell?.get() ?? false }
  }

  const controller: ActionDialogController<R, E> = {
    ...base,
    setOpen: base.actions.setOpen,
    run: base.actions.run,
    reset: base.actions.reset,
    get actionId() {
      return actionBinding.controller.actionId
    },
  }

  return {
    controller,
    snapshotFor,
    sync,
    runWith: (input, callOptions) => runImpl!(input, callOptions),
  }
}

/**
 * Headless controller for an action dialog built on `defineController` (composing `createAction` via `ctx.own`):
 * tracks `open`, clears errors on close, keeps failures inside the dialog while closing on success, and supports
 * `settled()` and `reset()`, with no React dependency. `useActionDialog` is a thin React binding over the same
 * controller.
 */
export function createActionDialog<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  options: ActionDialogControllerOptions<T, R>,
): ActionDialogController<R, E> {
  return createActionDialogBinding(action, withTarget(options)).controller
}
