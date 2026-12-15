import type { QueryClient } from "@tanstack/react-query"

import type { Action, ActionTarget } from "../action/action.ts"
import { isBulkResult } from "../action/bulk.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { ActionTargetKind } from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import type { Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { createActionBinding, type ActionBindingInputs, type ActionSnapshot } from "./action-controller.ts"

export type ActionDialogSnapshot<R> = ActionSnapshot<R> & {
  open: boolean
}

export type ActionDialogControllerActions<R> = {
  /** Opens or closes it; closing forgets the error, and a submit still running finishes on its own. */
  setOpen: (open: boolean) => void
  /**
   * A second press while it runs gets the same promise; the next submit of the same input keeps its idempotency key.
   * Resolves `undefined` on failure instead of rejecting, leaving the error in `error`.
   */
  submit: (input?: unknown) => Promise<R | undefined>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

export type ActionDialogCallOptions<R> = {
  closeOnSuccess?: boolean | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
}

export type ActionDialogControllerOptions<T, R> = {
  client: QueryClient
  target?: ActionTarget<T> | undefined
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean | undefined
  /** The result and the action's `success` message for it, in the controller's language. */
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: DataLabels | undefined
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionDialogController<R> = Controller<ActionDialogSnapshot<R>, ActionDialogControllerActions<R>> &
  ActionDialogControllerActions<R> & {
    readonly actionId: string
  }

export type ActionDialogBindingInputs<T, I, R> = {
  source: Action<T, I, R>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: DataLabels
  approvals: ApprovalSource | undefined
  audit: Audit | undefined
}

export type ActionDialogBinding<T, I, R> = {
  controller: ActionDialogController<R>
  snapshotFor: (inputs: ActionDialogBindingInputs<T, I, R>) => ActionDialogSnapshot<R>
  sync: (inputs: ActionDialogBindingInputs<T, I, R>) => void
  submitWith: (input?: unknown, callOptions?: ActionDialogCallOptions<R>) => Promise<R | undefined>
}

function sameSnapshot<R>(a: ActionDialogSnapshot<R>, b: ActionDialogSnapshot<R>): boolean {
  const sameAllowed =
    a.allowed === true || b.allowed === true ? a.allowed === b.allowed : a.allowed.reason === b.allowed.reason
  return (
    a.open === b.open &&
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.feedback === b.feedback &&
    Object.is(a.result, b.result)
  )
}

export function createActionDialogBinding<T, I, R>(
  initialSource: Action<T, I, R>,
  options: ActionDialogControllerOptions<T, R>,
): ActionDialogBinding<T, I, R> {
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
    approvals: options.approvals,
    audit: options.audit,
    autoStart: false,
  })

  let ctrlCtx: ControllerContext | undefined
  let openCell: { get: () => boolean; set: (next: boolean) => void } | undefined
  let submitImpl: ((input?: unknown, callOptions?: ActionDialogCallOptions<R>) => Promise<R | undefined>) | undefined

  const base = defineController<ActionDialogSnapshot<R>, ActionDialogControllerActions<R>>(
    (ctx) => {
      ctrlCtx = ctx
      const inner = ctx.own(actionBinding.controller)
      const open = ctx.state(false)
      openCell = open

      const setOpen = (next: boolean): void => {
        open.set(next)
        if (!next) inner.reset()
      }

      const submitWith = async (input?: unknown, callOptions?: ActionDialogCallOptions<R>): Promise<R | undefined> => {
        const close = callOptions?.closeOnSuccess ?? defaultCloseOnSuccess
        const onSuccess = callOptions?.onSuccess ?? defaultOnSuccess
        const runSource = source
        const runTarget = target
        const runLocale = locale
        try {
          const result = await ctx.track(inner.run(input, runTarget === undefined ? {} : { target: runTarget }))
          if (close) open.set(false)
          if (onSuccess) {
            const count = isBulkResult(result)
              ? result.succeeded.length
              : (runSource.countOf(runTarget ?? { kind: ActionTargetKind.none }) ?? 0)
            onSuccess(result, runSource.in(runLocale).successText(result, count))
          }
          return result
        } catch {
          return undefined
        }
      }

      submitImpl = submitWith

      const submit = (input?: unknown) => submitWith(input)
      const reset = () => inner.reset()

      return {
        read: () => ({ ...inner.getState(), open: open.get() }),
        readServer: () => ({ ...inner.getServerState(), open: open.get() }),
        actions: { setOpen, submit, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope },
  )

  function toActionInputs(inputs: ActionDialogBindingInputs<T, I, R>): ActionBindingInputs<T, I, R> {
    return {
      source: inputs.source,
      target: inputs.target,
      session: inputs.session,
      errors: inputs.errors,
      locale: inputs.locale,
      labels: inputs.labels,
      approvals: inputs.approvals,
      audit: inputs.audit,
    }
  }

  function sync(inputs: ActionDialogBindingInputs<T, I, R>): void {
    source = inputs.source
    target = inputs.target
    locale = inputs.locale
    actionBinding.sync(toActionInputs(inputs))
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionDialogBindingInputs<T, I, R>): ActionDialogSnapshot<R> {
    return { ...actionBinding.snapshotFor(toActionInputs(inputs)), open: openCell?.get() ?? false }
  }

  const controller: ActionDialogController<R> = {
    ...base,
    setOpen: base.actions.setOpen,
    submit: base.actions.submit,
    reset: base.actions.reset,
    get actionId() {
      return actionBinding.controller.actionId
    },
  }

  return {
    controller,
    snapshotFor,
    sync,
    submitWith: (input, callOptions) => submitImpl!(input, callOptions),
  }
}

/**
 * Headless controller for an action dialog built on `defineController` (composing `createAction` via `ctx.own`):
 * tracks `open`, clears errors on close, keeps failures inside the dialog while closing on success, and supports
 * `settled()` and `reset()`, with no React dependency. `useActionDialog` is a thin React binding over the same
 * controller.
 */
export function createActionDialog<T, I, R>(
  action: Action<T, I, R>,
  options: ActionDialogControllerOptions<T, R>,
): ActionDialogController<R> {
  return createActionDialogBinding(action, options).controller
}
