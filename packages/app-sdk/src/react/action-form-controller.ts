import type { QueryClient } from "@tanstack/react-query"

import type { Action, ActionTarget } from "../action/action.ts"
import { actionFields } from "../action/action-fields.ts"
import { isBulkResult } from "../action/bulk.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { ActionTargetKind, ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { serviceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { isRefusal, type Allowed } from "../core/refusal.ts"
import {
  defineErrors,
  type AppError,
  type Errors,
  type FieldLabel,
  type FieldTextOptions,
} from "../errors/define-errors.ts"
import { checkFields, withoutTransient } from "../forms/field-checks.ts"
import {
  FormOutcome,
  formErrorTexts,
  type ActionAnswer,
  type FormErrorTexts,
  type PartialAnswer,
} from "../forms/form-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { resolveText, type Locale } from "../i18n/locale.ts"
import type { ResolvedField } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import { runAction } from "./action-controller.ts"

/** A partial answer, worded. */
export type ActionFormPartial = { message: string; retryLabel: string | undefined }

export type ActionFormSubmit<R> =
  | { outcome: typeof FormOutcome.done; result: R; message: string | undefined }
  | { outcome: typeof FormOutcome.partial; result: R | undefined; partial: ActionFormPartial }
  | ({ outcome: typeof FormOutcome.failed; error: AppError } & FormErrorTexts)

export type ActionFormSnapshot<R> = {
  /** What `can`, the session and the capabilities say for the target. */
  allowed: Allowed
  /** The input's fields, in the app's language: the schema's with the action's `fields` over them. */
  fields: ResolvedField<Record<string, unknown>>[]
  isPending: boolean
  /** The last failure's field errors, worded by code, by form path. */
  fieldErrors: Record<string, string>
  /** The last failure's sentence for what isn't on a field. */
  rootError: string | undefined
  error: AppError | undefined
  /** The last success's sentence: the action's `success`. */
  message: string | undefined
  partial: ActionFormPartial | undefined
  result: R | undefined
}

export type ActionFormControllerActions<R> = {
  /** Never rejects: a refusal, a failure and a partial answer come back as what happened. */
  submit: (values: unknown) => Promise<ActionFormSubmit<R>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry: () => Promise<ActionFormSubmit<R>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset: () => void
}

export type ActionFormControllerOptions<T, R> = {
  client: QueryClient
  target?: ActionTarget<T> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: DataLabels | undefined
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: ((answer: ActionAnswer<R>) => PartialAnswer | undefined) | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel | undefined
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"] | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionFormController<R> = Controller<ActionFormSnapshot<R>, ActionFormControllerActions<R>> &
  ActionFormControllerActions<R> & {
    readonly actionId: string
  }

export type ActionFormCallOptions<R> = {
  partial?: ((answer: ActionAnswer<R>) => PartialAnswer | undefined) | undefined
  label?: FieldLabel | undefined
  values?: FieldTextOptions["values"] | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
}

export type ActionFormBindingInputs<T, I, R> = {
  source: Action<T, I, R>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: DataLabels
  approvals: ApprovalSource | undefined
  audit: Audit | undefined
}

export type ActionFormBinding<T, I, R> = {
  controller: ActionFormController<R>
  snapshotFor: (inputs: ActionFormBindingInputs<T, I, R>) => ActionFormSnapshot<R>
  sync: (inputs: ActionFormBindingInputs<T, I, R>) => void
  submitWith: (values: unknown, callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormSubmit<R>>
  retryWith: (callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormSubmit<R>>
}

type Shown<R> = {
  result: R | undefined
  message: string | undefined
  partial: ActionFormPartial | undefined
  errors: FormErrorTexts | undefined
  error: AppError | undefined
  retryInput: Readonly<Record<string, unknown>> | undefined
}

type FormRunState<R> = {
  pending: boolean
  shown: Shown<R>
}

const emptyFieldErrors: Record<string, string> = {}
const blank: Shown<never> = {
  result: undefined,
  message: undefined,
  partial: undefined,
  errors: undefined,
  error: undefined,
  retryInput: undefined,
}
const idleState: FormRunState<never> = { pending: false, shown: blank }
const noTarget = { kind: ActionTargetKind.none } as const

function bulkPartial<R>(
  answer: ActionAnswer<R>,
  worded: (done: number, failed: number) => string,
): PartialAnswer | undefined {
  const result = answer.result
  if (!isBulkResult(result) || result.failed.length === 0) return undefined
  return { message: worded(result.succeeded.length, result.failed.length) }
}

function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  if (a === b) return true
  const keysA = Object.keys(a)
  return keysA.length === Object.keys(b).length && keysA.every((key) => a[key] === b[key])
}

function sameSnapshot<R>(a: ActionFormSnapshot<R>, b: ActionFormSnapshot<R>): boolean {
  const sameAllowed =
    a.allowed === true || b.allowed === true ? a.allowed === b.allowed : a.allowed.reason === b.allowed.reason
  const samePartial =
    a.partial === b.partial ||
    (a.partial !== undefined &&
      b.partial !== undefined &&
      a.partial.message === b.partial.message &&
      a.partial.retryLabel === b.partial.retryLabel)
  return (
    sameAllowed &&
    Object.is(a.fields, b.fields) &&
    a.isPending === b.isPending &&
    sameRecord(a.fieldErrors, b.fieldErrors) &&
    a.rootError === b.rootError &&
    Object.is(a.error, b.error) &&
    a.message === b.message &&
    samePartial &&
    Object.is(a.result, b.result)
  )
}

export function createActionFormBinding<T, I, R>(
  initialSource: Action<T, I, R>,
  options: ActionFormControllerOptions<T, R>,
): ActionFormBinding<T, I, R> {
  const { client } = options
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let labels = options.labels ?? dataLabelsOf(locale)
  let action = source.in(locale)
  let target: ActionTarget<T> = options.target ?? noTarget
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let approvals = options.approvals
  let audit = options.audit
  const defaultPartial = options.partial
  const defaultLabel = options.label
  const defaultValues = options.values
  const defaultOnSuccess = options.onSuccess

  let lastValues: unknown
  let ctrlCtx: ControllerContext | undefined
  let submitImpl: ((input: unknown, callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormSubmit<R>>) | undefined
  let retryImpl: ((callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormSubmit<R>>) | undefined

  let cachedFieldsAction: Action<T, I, R> | undefined
  let cachedFieldsRow: T | undefined
  let cachedFieldsSession: Session | undefined
  let cachedFields: ResolvedField<Record<string, unknown>>[] | undefined

  function resolveFields(
    targetAction: Action<T, I, R>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
  ): ResolvedField<Record<string, unknown>>[] {
    const row = fixedTarget.kind === ActionTargetKind.row ? fixedTarget.row : undefined
    if (
      cachedFields !== undefined &&
      cachedFieldsAction === targetAction &&
      cachedFieldsRow === row &&
      cachedFieldsSession === targetSession
    ) {
      return cachedFields
    }
    const next = actionFields(targetAction, { row, session: targetSession })
    cachedFieldsAction = targetAction
    cachedFieldsRow = row
    cachedFieldsSession = targetSession
    cachedFields = next
    return next
  }

  function buildSnapshot(
    targetAction: Action<T, I, R>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
    targetLabels: DataLabels,
    runState: FormRunState<R>,
  ): ActionFormSnapshot<R> {
    const { shown } = runState
    return {
      allowed: targetAction.check(fixedTarget, { session: targetSession, notAllowed: targetLabels.notAllowed }),
      fields: resolveFields(targetAction, fixedTarget, targetSession),
      isPending: runState.pending,
      fieldErrors: shown.errors?.fields ?? emptyFieldErrors,
      rootError: shown.errors?.root,
      error: shown.error,
      message: shown.message,
      partial: shown.partial,
      result: shown.result,
    }
  }

  let runStateCell: { get: () => FormRunState<R>; set: (next: FormRunState<R>) => void } | undefined

  const base = defineController<ActionFormSnapshot<R>, ActionFormControllerActions<R>>(
    (ctx) => {
      ctrlCtx = ctx
      const state = ctx.state<FormRunState<R>>(idleState)
      runStateCell = state

      ctx.onReset(() => {
        lastValues = undefined
      })

      const setShown = (shown: Shown<R>, pending = state.get().pending): void => {
        state.set({ pending, shown })
      }

      const settlePartial = (
        answer: ActionAnswer<R>,
        partialFn: ((answer: ActionAnswer<R>) => PartialAnswer | undefined) | undefined,
      ): ActionFormSubmit<R> | undefined => {
        const found =
          partialFn?.(answer) ?? bulkPartial(answer, (done, failed) => labels.bulkResult(done, failed, locale.code))
        if (!found) return undefined
        const worded: ActionFormPartial = {
          message: resolveText(found.message, locale),
          retryLabel: found.retry === undefined ? undefined : resolveText(found.retry.label, locale),
        }
        setShown(
          {
            ...blank,
            result: answer.result,
            partial: worded,
            error: answer.error,
            retryInput: found.retry?.input,
          },
          false,
        )
        return { outcome: FormOutcome.partial, result: answer.result, partial: worded }
      }

      const failWith = (error: AppError, texts: FormErrorTexts): ActionFormSubmit<R> => {
        setShown({ ...blank, errors: texts, error }, false)
        return { outcome: FormOutcome.failed, error, ...texts }
      }

      const submitWith = (input: unknown, callOptions?: ActionFormCallOptions<R>): Promise<ActionFormSubmit<R>> => {
        lastValues = input
        const fixed = target
        const allowed = action.check(fixed, { session, notAllowed: labels.notAllowed })
        if (isRefusal(allowed)) {
          const error = { ...serviceError(ServiceErrorKind.forbidden, allowed.reason), reason: ErrorReason.forbidden }
          return Promise.resolve(failWith(error, { fields: emptyFieldErrors, root: allowed.reason }))
        }
        const fields = resolveFields(action, fixed, session)
        const checked = checkFields(fields, input, locale)
        if (Object.keys(checked).length > 0) {
          const error = {
            ...serviceError(ServiceErrorKind.validation, Object.values(checked).join(" ")),
            reason: ErrorReason.validation,
          }
          return Promise.resolve(failWith(error, { fields: checked, root: undefined }))
        }
        state.set({ pending: true, shown: blank })
        const sent = isRecord(input) ? withoutTransient(fields, input) : input
        const runTarget = { action, errors, locale, labels, resource: action.options.resource?.key }
        const call = {
          partial: callOptions?.partial ?? defaultPartial,
          label: callOptions?.label ?? defaultLabel,
          values: callOptions?.values ?? defaultValues,
          onSuccess: callOptions?.onSuccess ?? defaultOnSuccess,
        }
        return ctx.track(
          runAction(client, runTarget.action, fixed, sent, { session, errors: runTarget.errors, approvals, audit })
            .then(
              (result): ActionAnswer<R> => ({ result }),
              (failure: unknown): ActionAnswer<R> => ({ error: runTarget.errors.classify(failure) }),
            )
            .then((answer): ActionFormSubmit<R> => {
              const held = settlePartial(answer, call.partial)
              if (held) return held
              if (answer.error !== undefined) {
                const texts = formErrorTexts(answer.error, runTarget.errors, {
                  locale: runTarget.locale,
                  label: call.label,
                  values: call.values,
                  resource: runTarget.resource,
                  fallback: runTarget.labels.errors,
                })
                return failWith(answer.error, texts)
              }
              const ran = answer.result
              const count = isBulkResult(ran) ? ran.succeeded.length : (runTarget.action.countOf(fixed) ?? 0)
              const message = runTarget.action.successText(ran, count)
              setShown({ ...blank, result: ran, message }, false)
              call.onSuccess?.(ran, message)
              return { outcome: FormOutcome.done, result: ran, message }
            }),
        )
      }

      const retryWith = (callOptions?: ActionFormCallOptions<R>): Promise<ActionFormSubmit<R>> => {
        const extra = state.get().shown.retryInput ?? {}
        return submitWith(isRecord(lastValues) ? { ...lastValues, ...extra } : extra, callOptions)
      }

      submitImpl = submitWith
      retryImpl = retryWith

      const submit = (input: unknown): Promise<ActionFormSubmit<R>> => submitWith(input)
      const retry = (): Promise<ActionFormSubmit<R>> => retryWith()

      const reset = (): void => {
        setShown(blank)
      }

      return {
        read: () => buildSnapshot(action, target, session, labels, state.get()),
        actions: { submit, retry, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope },
  )

  function sync(inputs: ActionFormBindingInputs<T, I, R>): void {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      nextTarget === target &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.locale === locale &&
      inputs.labels === labels &&
      inputs.approvals === approvals &&
      inputs.audit === audit
    if (unchanged) return

    const relocalize = inputs.source !== source || inputs.locale !== locale
    source = inputs.source
    locale = inputs.locale
    if (relocalize) action = source.in(locale)
    target = nextTarget
    session = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    approvals = inputs.approvals
    audit = inputs.audit
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionFormBindingInputs<T, I, R>): ActionFormSnapshot<R> {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      nextTarget === target &&
      inputs.session === session &&
      inputs.locale === locale &&
      inputs.labels === labels
    if (unchanged) return base.getState()
    const localized = inputs.source === source && inputs.locale === locale ? action : inputs.source.in(inputs.locale)
    return buildSnapshot(localized, nextTarget, inputs.session, inputs.labels, runStateCell?.get() ?? idleState)
  }

  const controller: ActionFormController<R> = {
    ...base,
    submit: base.actions.submit,
    retry: base.actions.retry,
    reset: base.actions.reset,
    get actionId() {
      return action.id
    },
  }

  return {
    controller,
    snapshotFor,
    sync,
    submitWith: (values, callOptions) => submitImpl!(values, callOptions),
    retryWith: (callOptions) => retryImpl!(callOptions),
  }
}

/**
 * Headless controller for an action form built on `defineController`: checks permissions and field validators,
 * strips transient fields, maps server 422 errors by field code, handles partial answers with `retry()`, and tracks
 * submissions in `settled()` and `reset()`, with no React dependency. `useActionForm` is a thin React binding over
 * the same controller.
 */
export function createActionForm<T, I, R>(
  source: Action<T, I, R>,
  options: ActionFormControllerOptions<T, R>,
): ActionFormController<R> {
  return createActionFormBinding(source, options).controller
}
