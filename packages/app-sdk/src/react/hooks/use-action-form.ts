"use client"

import { QueryClientContext } from "@tanstack/react-query"
import { QueryClient } from "@tanstack/query-core"
import { use, useEffect, useState, useSyncExternalStore } from "react"

import type { Action } from "../../action/action.ts"
import { doneOf, errorEventOf, type ActionDone, type ActionErrorEvent } from "../../action/action-done.ts"
import { ActionFailure } from "../../action/action-result.ts"
import { doneWordsOf, layerNotify, outcomeWaysOf } from "../action-notice.ts"
import type { ActionOn } from "../../action/action-on.ts"
import { useOnTarget } from "./use-on-target.ts"
import { governanceOf, sessionBehind } from "../../app/app-actor.ts"
import { DecisionKind } from "../../core/constants.ts"
import type { Decision } from "../../core/decision.ts"

import {
  defineErrors,
  type AppError,
  type Errors,
  type FieldLabel,
  type FieldTextOptions,
} from "../../errors/define-errors.ts"
import type { ActionAnswer, PartialAnswer } from "../../forms/form-errors.ts"
import { appLocale, serverLocale } from "../../i18n/app-locale.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"
import type { ResolvedField } from "../../resource/resource-types.ts"
import type { Session } from "../../session/session.ts"
import {
  createActionFormBinding,
  type ActionFormBindingInputs,
  type ActionFormPartial,
  type ActionFormResult,
} from "../action-form-controller.ts"
import { useOptionalDataLayer } from "../data-layer.tsx"

export type { ActionFormPartial, ActionFormResult }

export type UseActionFormOptions<R, T = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** Who it runs as, with the app's audit: `app.as(user)`. Default the `DataLayer`'s session. */
  as?: Session | undefined
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: (answer: ActionAnswer<R>) => PartialAnswer | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  /** After a submit that's done, with `{ action, id, result, is }`. */
  onSuccess?: (done: ActionDone<Action<T, unknown, R>>) => void
  /** After a submit that failed, with `{ action, id, error }`; a call the backend holds (its 202) isn't one. */
  onError?: (failed: ActionErrorEvent<Action<T, unknown, R>>) => void
}

export type ActionFormState<R, E extends string | number = never> = {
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
  /** The last success's sentence: the action's `success`. */
  message: string | undefined
  partial: ActionFormPartial | undefined
  result: R | undefined
  /** Never rejects: `run`'s result, `{ ok: true, value }` or why not with its `reason`, and the form's words. */
  submit: (values: unknown) => Promise<ActionFormResult<R, E>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry: () => Promise<ActionFormResult<R, E>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset(): void
  /** For its submit button: off while the checks refuse it, busy while it runs. */
  props: ActionSubmitProps
}

/** Props for a form's submit button: spread them on it. */
export type ActionSubmitProps = { type: "submit"; disabled: boolean; "aria-busy"?: true }

let ownErrors: Errors | undefined

const newClient = () => new QueryClient({ defaultOptions: { mutations: { retry: false } } })

/**
 * A form bound to an action that isn't a create or an update: invite, reply, receive, cancel with a reason. Its input
 * schema checks the values, the server's field errors come back worded by code for each field, a partial answer keeps
 * it open with a retry, and success gives the action's sentence. Without a `DataLayer` it runs as `as`, in the app's
 * language, on the nearest `QueryClient` or its own.
 */
export function useActionForm<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  options: UseActionFormOptions<R, T> = {},
): ActionFormState<R, E> {
  const layer = useOptionalDataLayer()
  const nearest = use(QueryClientContext)
  const [own] = useState(() => nearest ?? newClient())
  const client = nearest ?? own
  const appNow = useSyncExternalStore(appLocale.subscribe, appLocale.get, serverLocale)
  const { on, as: actor, partial, label, values, onSuccess, onError } = options
  const target = useOnTarget(on)
  const governance = actor === undefined ? layer : governanceOf(actor)
  const locale = layer?.locale ?? appNow
  const inputs: ActionFormBindingInputs<T, I, R, E> = {
    source: given,
    target,
    session: actor === undefined ? layer?.session : sessionBehind(actor),
    errors: layer?.errors ?? (ownErrors ??= defineErrors()),
    locale,
    labels: actionLabelsOf(locale),
    audit: governance?.audit,
  }
  const [binding] = useState(() => {
    const { source: _source, ...first } = inputs
    return createActionFormBinding(given, { ...first, client, autoStart: false })
  })
  const scope = layer?.scope
  useEffect(() => scope?.register(binding.controller), [scope, binding])
  const { session, errors, labels, audit } = inputs
  useEffect(() => {
    binding.sync({ source: given, target, session, errors, locale, labels, audit })
  }, [binding, given, target, session, errors, locale, labels, audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const screen =
    layer === undefined || actor !== undefined
      ? {}
      : {
          ways: outcomeWaysOf({ layer, client, notify: layerNotify(layer, given.id) }, given.id),
          done: doneWordsOf(layer),
        }
  const told = (result: ActionFormResult<R, E>) => {
    if (result.ok && result.partial === undefined) onSuccess?.(doneOf<Action<T, unknown, R>>(given, result.value))
    if (!result.ok && result.reason !== ActionFailure.pending && result.reason !== ActionFailure.unreadable)
      onError?.(errorEventOf<Action<T, unknown, R>>(given, result.error))
    return result
  }
  const call = { partial, label, values, ...screen }
  const submit = (input: unknown) => binding.submitWith(input, call).then(told)
  const retry = () => binding.retryWith(call).then(told)
  return {
    ...snapshot,
    submit,
    retry,
    reset: binding.controller.reset,
    props: {
      type: "submit",
      disabled: snapshot.decision.kind === DecisionKind.denied || snapshot.isPending,
      ...(snapshot.isPending ? { "aria-busy": true } : {}),
    },
  }
}
