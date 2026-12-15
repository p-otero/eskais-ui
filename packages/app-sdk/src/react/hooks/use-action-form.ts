"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import type { Allowed } from "../../core/refusal.ts"
import type { AppError, FieldLabel, FieldTextOptions } from "../../errors/define-errors.ts"
import type { ActionAnswer, PartialAnswer } from "../../forms/form-errors.ts"
import type { ResolvedField } from "../../resource/resource-types.ts"
import {
  createActionFormBinding,
  type ActionFormBindingInputs,
  type ActionFormPartial,
  type ActionFormSubmit,
} from "../action-form-controller.ts"
import { useDataLayer } from "../data-layer.tsx"

export type { ActionFormPartial, ActionFormSubmit }

export type UseActionFormOptions<R> = {
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: (answer: ActionAnswer<R>) => PartialAnswer | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  onSuccess?: (result: R, message: string | undefined) => void
}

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
  const client = useQueryClient()
  const { partial, label, values, onSuccess } = options
  const [binding] = useState(() =>
    createActionFormBinding(given, {
      client,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: ActionFormBindingInputs<T, I, R> = {
    source: given,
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
      source: given,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
    })
  }, [binding, given, target, layer.session, layer.errors, layer.locale, layer.labels, layer.approvals, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const submit = useCallback(
    (input: unknown) => binding.submitWith(input, { partial, label, values, onSuccess }),
    [binding, partial, label, values, onSuccess],
  )
  const retry = useCallback(
    () => binding.retryWith({ partial, label, values, onSuccess }),
    [binding, partial, label, values, onSuccess],
  )
  return {
    ...snapshot,
    submit,
    retry,
    reset: binding.controller.reset,
  }
}
