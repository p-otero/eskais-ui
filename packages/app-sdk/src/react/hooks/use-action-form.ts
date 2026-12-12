"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useRef, useState } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { actionFields } from "../../action/action-fields.ts"
import { checkFields, withoutTransient } from "../../forms/field-checks.ts"
import type { ResolvedField } from "../../resource/resource-types.ts"
import { isBulkResult } from "../../action/bulk.ts"
import { ActionTargetKind, ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import { serviceError } from "../../core/errors.ts"
import { isRefusal, type Allowed } from "../../core/refusal.ts"
import type { AppError, FieldLabel, FieldTextOptions } from "../../errors/define-errors.ts"
import {
  FormOutcome,
  formErrorTexts,
  type ActionAnswer,
  type FormErrorTexts,
  type PartialAnswer,
} from "../../forms/form-errors.ts"
import { resolveText } from "../../i18n/locale.ts"
import { isRecord } from "../../core/guards.ts"
import { useDataLayer } from "../data-layer.tsx"
import { runAction } from "./use-action.ts"

export type UseActionFormOptions<R> = {
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: (answer: ActionAnswer<R>) => PartialAnswer | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  onSuccess?: (result: R, message: string | undefined) => void
}

/** A partial answer, worded. */
export type ActionFormPartial = { message: string; retryLabel: string | undefined }

export type ActionFormSubmit<R> =
  | { outcome: typeof FormOutcome.done; result: R; message: string | undefined }
  | { outcome: typeof FormOutcome.partial; result: R | undefined; partial: ActionFormPartial }
  | ({ outcome: typeof FormOutcome.failed; error: AppError } & FormErrorTexts)

export type ActionFormState<R> = {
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
  /** Never rejects: a refusal, a failure and a partial answer come back as what happened. */
  submit(values: unknown): Promise<ActionFormSubmit<R>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry(): Promise<ActionFormSubmit<R>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset(): void
}

type Shown<R> = {
  result: R | undefined
  message: string | undefined
  partial: ActionFormPartial | undefined
  errors: FormErrorTexts | undefined
  error: AppError | undefined
  retryInput: Readonly<Record<string, unknown>> | undefined
}

const blank = {
  result: undefined,
  message: undefined,
  partial: undefined,
  errors: undefined,
  error: undefined,
  retryInput: undefined,
}

const noTarget = { kind: ActionTargetKind.none } as const

function bulkPartial<R>(
  answer: ActionAnswer<R>,
  worded: (done: number, failed: number) => string,
): PartialAnswer | undefined {
  const result = answer.result
  if (!isBulkResult(result) || result.failed.length === 0) return undefined
  return { message: worded(result.succeeded.length, result.failed.length) }
}

/**
 * A form bound to an action that isn't a create or an update: invite, reply, receive, cancel with a reason. Its input
 * schema checks the values, the server's field errors come back worded by code for each field, a partial answer keeps
 * it open with a retry, and success gives the action's sentence.
 */
export function useActionForm<T, I, R>(
  given: Action<T, I, R>,
  target?: ActionTarget<T>,
  options: UseActionFormOptions<R> = {},
): ActionFormState<R> {
  const layer = useDataLayer()
  const { errors, locale, labels } = layer
  const action = given.in(locale)
  const client = useQueryClient()
  const { session } = layer
  const [pending, setPending] = useState(false)
  const allowed = action.check(target ?? noTarget, { session, notAllowed: labels.notAllowed })
  const [shown, setShown] = useState<Shown<R>>(blank)
  const lastValues = useRef<unknown>(undefined)
  const { partial, label, values, onSuccess } = options
  const fixed = target ?? noTarget
  const resource = action.options.resource?.key
  const row = fixed.kind === ActionTargetKind.row ? fixed.row : undefined
  const fields = useMemo(() => actionFields(action, { row, session }), [action, row, session])

  const settle = useCallback(
    (answer: ActionAnswer<R>): ActionFormSubmit<R> | undefined => {
      const found =
        partial?.(answer) ?? bulkPartial(answer, (done, failed) => labels.bulkResult(done, failed, locale?.code))
      if (!found) return undefined
      const worded = {
        message: resolveText(found.message, locale),
        retryLabel: found.retry === undefined ? undefined : resolveText(found.retry.label, locale),
      }
      setShown({
        ...blank,
        result: answer.result,
        partial: worded,
        error: answer.error,
        retryInput: found.retry?.input,
      })
      return { outcome: FormOutcome.partial, result: answer.result, partial: worded }
    },
    [locale, labels, partial],
  )

  const submit = useCallback(
    async (input: unknown): Promise<ActionFormSubmit<R>> => {
      lastValues.current = input
      if (isRefusal(allowed)) {
        const error = { ...serviceError(ServiceErrorKind.forbidden, allowed.reason), reason: ErrorReason.forbidden }
        const texts = { fields: {}, root: allowed.reason }
        setShown({ ...blank, errors: texts, error })
        return { outcome: FormOutcome.failed, error, ...texts }
      }
      const checked = checkFields(fields, input, locale)
      if (Object.keys(checked).length > 0) {
        const error = {
          ...serviceError(ServiceErrorKind.validation, Object.values(checked).join(" ")),
          reason: ErrorReason.validation,
        }
        const texts = { fields: checked, root: undefined }
        setShown({ ...blank, errors: texts, error })
        return { outcome: FormOutcome.failed, error, ...texts }
      }
      setShown(blank)
      setPending(true)
      const sent = isRecord(input) ? withoutTransient(fields, input) : input
      const answer = await runAction(client, action, fixed, sent, layer).then(
        (result): ActionAnswer<R> => ({ result }),
        (failure: unknown): ActionAnswer<R> => ({ error: errors.classify(failure) }),
      )
      setPending(false)
      const held = settle(answer)
      if (held) return held
      if (answer.error !== undefined) {
        const error = answer.error
        const texts = formErrorTexts(error, errors, { locale, label, values, resource, fallback: labels.errors })
        setShown({ ...blank, errors: texts, error })
        return { outcome: FormOutcome.failed, error, ...texts }
      }
      const ran = answer.result
      const count = isBulkResult(ran) ? ran.succeeded.length : (action.countOf(fixed) ?? 0)
      const message = action.successText(ran, count)
      setShown({ ...blank, result: ran, message })
      onSuccess?.(ran, message)
      return { outcome: FormOutcome.done, result: ran, message }
    },
    [
      action,
      allowed,
      client,
      errors,
      fields,
      fixed,
      locale,
      label,
      labels.errors,
      layer,
      onSuccess,
      resource,
      settle,
      values,
      setPending,
    ],
  )

  const retry = useCallback(() => {
    const extra = shown.retryInput ?? {}
    const last = lastValues.current
    return submit(isRecord(last) ? { ...last, ...extra } : extra)
  }, [shown.retryInput, submit])

  const reset = useCallback(() => {
    setShown(blank)
  }, [])

  return {
    allowed,
    fields,
    isPending: pending,
    fieldErrors: shown.errors?.fields ?? {},
    rootError: shown.errors?.root,
    error: shown.error,
    message: shown.message,
    partial: shown.partial,
    result: shown.result,
    submit,
    retry,
    reset,
  }
}
