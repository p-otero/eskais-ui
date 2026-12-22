import type { QueryClient } from "@tanstack/query-core"

import { checkAction, type Action, type ActionTarget } from "../action/action.ts"
import { actionFields } from "../action/action-fields.ts"
import { submittedForm } from "../action/action-input.ts"
import { isBulkResult } from "../action/bulk.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { TargetKind, ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import { serviceError } from "../core/errors.ts"
import { failedRun } from "../action/failed-run.ts"
import { isRecord } from "../core/guards.ts"
import { ActionRefusedError, type Decision, isAllowed, isDenied } from "../core/decision.ts"
import {
  defineErrors,
  type AppError,
  type Errors,
  type FieldLabel,
  type FieldTextOptions,
} from "../errors/define-errors.ts"
import { formErrorTexts, type ActionAnswer, type FormErrorTexts, type PartialAnswer } from "../forms/form-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { actionLabelsOf } from "../i18n/labels.ts"
import { resolveText, type Locale } from "../i18n/locale.ts"
import type { ResolvedField } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import { afterRun } from "../core/after-run.ts"
import { attemptAction } from "./action-controller.ts"
import { noTarget, rowOfTarget, withTarget, type WithOn } from "../action/action-on.ts"
import { noScreen, type OutcomeWays } from "../action/action-outcome.ts"
import { bulkPartial, sameRecord, type ActionFormPartial, type ActionFormResult } from "./action-form-result.ts"

export type { ActionFormPartial, ActionFormResult }

export type ActionFormSnapshot<R> = {
  /** What the rules, the session and `can` say for the target. */
  decision: Decision
  /** The input's fields, in the app's language: the schema's with the action's `fields` over them. */
  fields: ResolvedField<Record<string, unknown>>[]
  isPending: boolean
  /** The last failure's field errors, worded by code, by form path. */
  fieldErrors: Record<string, string>
  /** The last failure's sentence for what isn't on a field. */
  rootError: string | undefined
  error: AppError | undefined
  /** The last success's sentence: the action's `success`, else `done`. */
  message: string | undefined
  partial: ActionFormPartial | undefined
  result: R | undefined
}

export type ActionFormControllerActions<R, E extends string | number = never> = {
  /** Never rejects: a refusal, a failure and a partial answer come back as what happened. */
  submit: (values: unknown) => Promise<ActionFormResult<R, E>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry: () => Promise<ActionFormResult<R, E>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset: () => void
}

export type ActionFormControllerOptions<T, R> = WithOn<ActionFormBindingOptions<T, R>, T>

export type ActionFormBindingOptions<T, R> = {
  client: QueryClient
  target?: ActionTarget<T> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: ((answer: ActionAnswer<R>) => PartialAnswer | undefined) | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel | undefined
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"] | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
  /** What its `success` and `error` functions go on with: the hooks give the screen's. */
  ways?: OutcomeWays | undefined
  /** A success's sentence when the action says nothing of its own: the app's `feedback.success`. */
  done?: string | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionFormController<R, E extends string | number = never> = Controller<
  ActionFormSnapshot<R>,
  ActionFormControllerActions<R, E>
> &
  ActionFormControllerActions<R, E> & {
    readonly actionId: string
  }

export type ActionFormCallOptions<R> = {
  partial?: ((answer: ActionAnswer<R>) => PartialAnswer | undefined) | undefined
  label?: FieldLabel | undefined
  values?: FieldTextOptions["values"] | undefined
  onSuccess?: ((result: R, message: string | undefined) => void) | undefined
  /** Instead of the binding's: what this submit's `success` and `error` go on with. */
  ways?: OutcomeWays | undefined
  /** Instead of the binding's: a success's sentence when the action says nothing of its own. */
  done?: string | undefined
}

export type ActionFormBindingInputs<T, I, R, E extends string | number = never> = {
  source: Action<T, I, R, E>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: ActionLabels
  audit: Audit | undefined
}

export type ActionFormBinding<T, I, R, E extends string | number = never> = {
  controller: ActionFormController<R, E>
  snapshotFor: (inputs: ActionFormBindingInputs<T, I, R, E>) => ActionFormSnapshot<R>
  sync: (inputs: ActionFormBindingInputs<T, I, R, E>) => void
  submitWith: (values: unknown, callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormResult<R, E>>
  retryWith: (callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormResult<R, E>>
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
const emptyTexts: FormErrorTexts = { fields: emptyFieldErrors, root: undefined }
const blank: Shown<never> = {
  result: undefined,
  message: undefined,
  partial: undefined,
  errors: undefined,
  error: undefined,
  retryInput: undefined,
}
const idleState: FormRunState<never> = { pending: false, shown: blank }

function sameSnapshot<R>(a: ActionFormSnapshot<R>, b: ActionFormSnapshot<R>): boolean {
  const sameAllowed =
    isAllowed(a.decision) || isAllowed(b.decision) ? a.decision === b.decision : a.decision.reason === b.decision.reason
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

export function createActionFormBinding<T, I, R, E extends string | number = never>(
  initialSource: Action<T, I, R, E>,
  options: ActionFormBindingOptions<T, R>,
): ActionFormBinding<T, I, R, E> {
  const { client } = options
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let labels = options.labels ?? actionLabelsOf(locale)
  let action = source.in(locale)
  let target: ActionTarget<T> = options.target ?? noTarget
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let audit = options.audit
  const defaultPartial = options.partial
  const defaultLabel = options.label
  const defaultValues = options.values
  const defaultOnSuccess = options.onSuccess

  let lastValues: unknown
  let ctrlCtx: ControllerContext | undefined
  let submitImpl:
    | ((input: unknown, callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormResult<R, E>>)
    | undefined
  let retryImpl: ((callOptions?: ActionFormCallOptions<R>) => Promise<ActionFormResult<R, E>>) | undefined

  let cachedFieldsAction: Action<T, I, R, E> | undefined
  let cachedFieldsRow: T | undefined
  let cachedFieldsSession: Session | undefined
  let cachedFields: ResolvedField<Record<string, unknown>>[] | undefined

  function resolveFields(
    targetAction: Action<T, I, R, E>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
  ): ResolvedField<Record<string, unknown>>[] {
    const row = fixedTarget.kind === TargetKind.row ? fixedTarget.row : undefined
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
    targetAction: Action<T, I, R, E>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
    targetLabels: ActionLabels,
    runState: FormRunState<R>,
  ): ActionFormSnapshot<R> {
    const { shown } = runState
    return {
      decision: checkAction(targetAction, fixedTarget, { session: targetSession, notAllowed: targetLabels.notAllowed }),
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

  const base = defineController<ActionFormSnapshot<R>, ActionFormControllerActions<R, E>>(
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
      ): { worded: ActionFormPartial; retryInput: Readonly<Record<string, unknown>> | undefined } | undefined => {
        const found =
          partialFn?.(answer) ?? bulkPartial(answer, (done, failed) => labels.bulkResult(done, failed, locale.code))
        if (!found) return undefined
        const worded: ActionFormPartial = {
          message: resolveText(found.message, locale),
          retryLabel: found.retry === undefined ? undefined : resolveText(found.retry.label, locale),
        }
        return { worded, retryInput: found.retry?.input }
      }

      const failWith = (failure: unknown, error: AppError, texts: FormErrorTexts): ActionFormResult<R, E> => {
        setShown({ ...blank, errors: texts, error }, false)
        const message = errors.text(error, locale, labels.errors)
        return { ...failedRun<E>(failure, error, message, () => texts.fields), ...texts, partial: undefined }
      }

      const submitWith = (input: unknown, callOptions?: ActionFormCallOptions<R>): Promise<ActionFormResult<R, E>> => {
        lastValues = input
        const fixed = target
        const allowed = checkAction(action, fixed, { session, notAllowed: labels.notAllowed })
        if (isDenied(allowed)) {
          const refused = new ActionRefusedError(action.id, allowed)
          const error = {
            ...serviceError(ServiceErrorKind.forbidden, allowed.reason),
            reason: ErrorReason.forbidden,
            cause: refused,
          }
          return Promise.resolve(failWith(refused, error, { fields: emptyFieldErrors, root: allowed.reason }))
        }
        const fields = resolveFields(action, fixed, session)
        const { sent, checked } = submittedForm(
          action.options,
          { fields, input, row: rowOfTarget(fixed), session },
          locale,
        )
        if (Object.keys(checked).length > 0) {
          const invalid = serviceError(ServiceErrorKind.validation, Object.values(checked).join(" "))
          const error = { ...invalid, reason: ErrorReason.validation }
          return Promise.resolve(failWith(error, error, { fields: checked, root: undefined }))
        }
        state.set({ pending: true, shown: blank })
        const runTarget = { action, errors, locale, labels, resource: action.options.resource?.key }
        const call = {
          partial: callOptions?.partial ?? defaultPartial,
          label: callOptions?.label ?? defaultLabel,
          values: callOptions?.values ?? defaultValues,
          onSuccess: callOptions?.onSuccess ?? defaultOnSuccess,
          ways: callOptions?.ways ?? options.ways ?? noScreen(action.id),
          done: callOptions?.done ?? options.done,
        }
        return ctx.track(
          attemptAction(client, runTarget.action, fixed, sent, { session, errors: runTarget.errors, audit })
            .then(
              (result) => ({ answer: { result }, failure: undefined }),
              (failure: unknown) => ({
                answer: { error: runTarget.action.failureOf(runTarget.errors.classify(failure)) },
                failure,
              }),
            )
            .then(({ answer, failure }: { answer: ActionAnswer<R>; failure: unknown }): ActionFormResult<R, E> => {
              const held = settlePartial(answer, call.partial)
              if (answer.error !== undefined) {
                const worded = formErrorTexts(answer.error, runTarget.errors, {
                  locale: runTarget.locale,
                  label: call.label,
                  values: call.values,
                  resource: runTarget.resource,
                  fallback: runTarget.labels.errors,
                })
                const own =
                  worded.root === undefined
                    ? undefined
                    : runTarget.action.errorWords(answer.error, { row: rowOfTarget(fixed), input: sent, ...call.ways })
                const texts = own === undefined || own === false ? worded : { ...worded, root: own }
                const failed = failWith(failure, answer.error, held ? emptyTexts : texts)
                if (!held) return failed
                setShown({ ...blank, partial: held.worded, error: answer.error, retryInput: held.retryInput }, false)
                return { ...failed, partial: held.worded }
              }
              const ran = answer.result
              if (held) {
                setShown({ ...blank, result: ran, partial: held.worded, retryInput: held.retryInput }, false)
                return { ok: true, value: ran, message: undefined, partial: held.worded }
              }
              const count = isBulkResult(ran) ? ran.succeeded.length : runTarget.action.countOf(fixed)
              const screen = { row: rowOfTarget(fixed), input: sent, count, ...call.ways }
              const said = afterRun(() => runTarget.action.successWords(ran, screen))
              const message = said === false ? undefined : (said ?? call.done)
              setShown({ ...blank, result: ran, message }, false)
              afterRun(() => {
                call.onSuccess?.(ran, message)
              })
              return { ok: true, value: ran, message, partial: undefined }
            }),
        )
      }

      const retryWith = (callOptions?: ActionFormCallOptions<R>): Promise<ActionFormResult<R, E>> => {
        const extra = state.get().shown.retryInput ?? {}
        return submitWith(isRecord(lastValues) ? { ...lastValues, ...extra } : extra, callOptions)
      }

      submitImpl = submitWith
      retryImpl = retryWith

      const submit = (input: unknown): Promise<ActionFormResult<R, E>> => submitWith(input)
      const retry = (): Promise<ActionFormResult<R, E>> => retryWith()

      const reset = (): void => {
        setShown(blank)
      }

      return {
        read: () => buildSnapshot(action, target, session, labels, state.get()),
        actions: { submit, retry, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope, name: "actionForm" },
  )

  function sync(inputs: ActionFormBindingInputs<T, I, R, E>): void {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      nextTarget === target &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.locale === locale &&
      inputs.labels === labels &&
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
    audit = inputs.audit
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionFormBindingInputs<T, I, R, E>): ActionFormSnapshot<R> {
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

  const controller: ActionFormController<R, E> = {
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
export function createActionForm<T, I, R, E extends string | number = never>(
  source: Action<T, I, R, E>,
  options: ActionFormControllerOptions<T, R>,
): ActionFormController<R, E> {
  return createActionFormBinding(source, withTarget(options)).controller
}
