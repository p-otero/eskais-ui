"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import type { ActionStatus, Feedback } from "../../core/constants.ts"
import type { Allowed } from "../../core/refusal.ts"
import type { AppError } from "../../errors/define-errors.ts"
import {
  createActionBinding,
  invalidateAfter,
  runAction,
  type ActionBindingInputs,
  type ActionSubmitOptions,
} from "../action-controller.ts"
import { useDataLayer } from "../data-layer.tsx"

export { invalidateAfter, runAction, type ActionSubmitOptions }

export type ActionState<R> = {
  /**
   * Refuses first what `can` or the session refuses: it rejects with the tagged `AppActionRefusedError` and `error`
   * holds the refusal for the UI. While a `block` action runs, the same call again gets its promise and another target,
   * input or session is refused.
   */
  run(input?: unknown, options?: ActionSubmitOptions): Promise<R>
  status: ActionStatus
  isPending: boolean
  allowed: Allowed
  error: AppError | undefined
  errorText: string | undefined
  /** The action's `feedback.error`, or the policy's for its reason. */
  feedback: Feedback | undefined
  result: R | undefined
  /** Forgets the last result and error. */
  reset(): void
}

export function useErrorText(): (error: AppError) => string {
  const { errors, locale, labels } = useDataLayer()
  return useCallback((error) => errors.text(error, locale, labels.errors), [errors, locale, labels.errors])
}

export function useAction<T, I, R>(source: Action<T, I, R>, target?: ActionTarget<T>): ActionState<R> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const [binding] = useState(() =>
    createActionBinding(source, {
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
  const inputs: ActionBindingInputs<T, I, R> = {
    source,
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
      source,
      target,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
    })
  }, [binding, source, target, layer.session, layer.errors, layer.locale, layer.labels, layer.approvals, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    run: binding.controller.run,
    reset: binding.controller.reset,
  }
}
