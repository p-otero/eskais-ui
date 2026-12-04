"use client"

import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useRef, useState } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { assumeType } from "../../core/assume.ts"
import {
  ActionStatus,
  ActionTargetKind,
  Concurrency,
  ErrorReason,
  Feedback,
  Idempotency,
  Operation,
  ServiceErrorKind,
} from "../../core/constants.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import type { Allowed } from "../../core/refusal.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { idempotencyKey } from "../../errors/idempotency.ts"
import type { AnyResource } from "../../resource/resource.ts"
import { useDataLayer, type DataLayerValue } from "../data-layer.tsx"
import { changeCachedRows, restoreCache, type CacheSnapshot } from "../optimistic.ts"
import { invalidateResource } from "./use-resource.ts"

const noTarget = { kind: ActionTargetKind.none } as const

function applyOptimistic<T, I>(
  client: QueryClient,
  resource: AnyResource,
  rows: readonly T[],
  update: (row: T, input: I) => T,
  input: I,
): Promise<CacheSnapshot> {
  const ids = rows.map((row) => resource.idKey(resource.idOf(row)))
  return changeCachedRows<T, unknown>(client, resource, ids, (row) => update(row, input))
}

/** Refreshes what an action changed: its resource, the resources showing it, and its `invalidates`. */
export async function invalidateAfter(client: QueryClient, action: { refreshes(): readonly AnyResource[] }) {
  await Promise.all(action.refreshes().map((entry) => invalidateResource(client, entry)))
}

type Outcome<R> = { ok: true; result: R } | { ok: false; error: AppError; failure: ServiceFailure }

type Layer = Pick<DataLayerValue, "session" | "errors">

async function perform<T, I, R>(
  client: QueryClient,
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  layer: Layer,
  key: string | undefined,
): Promise<Outcome<R>> {
  const resource = action.options.resource
  let snapshot: CacheSnapshot = []
  try {
    const parsed = await action.parseInput(input)
    const optimistic = action.options.optimistic
    if (optimistic && resource)
      snapshot = await applyOptimistic(client, resource, action.rowsOf(target), optimistic, parsed)
    const result = await action.execute(target, parsed, {
      session: layer.session,
      errors: layer.errors,
      idempotencyKey: key,
    })
    await invalidateAfter(client, action)
    return { ok: true, result }
  } catch (failure) {
    restoreCache(client, snapshot)
    const error = layer.errors.classify(failure)
    return { ok: false, error, failure: failure instanceof ServiceFailure ? failure : new ServiceFailure(error) }
  }
}

/**
 * Runs an action outside `useAction` (a menu, the command palette): its input parsed, its `optimistic` change shown
 * and put back if it fails, through the `DataLayer`'s error policy, and what it changed refreshed. Rejects with a
 * `ServiceFailure` whose error has its reason.
 */
export async function runAction<T, I, R>(
  client: QueryClient,
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  layer: Layer & { idempotencyKey?: string | undefined },
): Promise<R> {
  const outcome = await perform(client, action, target, input, layer, layer.idempotencyKey)
  if (outcome.ok) return outcome.result
  throw outcome.failure
}

function fingerprint(target: ActionTarget<unknown>, input: unknown) {
  try {
    return JSON.stringify([target, input])
  } catch {
    return undefined
  }
}

export type ActionSubmitOptions = {
  target?: ActionTarget<unknown>
  /** The submit's key; by default one per submit, kept when the same input runs again after a failure. */
  idempotencyKey?: string
}

export type ActionState<R> = {
  /**
   * Runs it, refusing first what `can` or the session refuses. While a run of a `block` action is going, another
   * press gets the same promise rather than a second run.
   */
  run(input?: unknown, options?: ActionSubmitOptions): Promise<R | undefined>
  status: ActionStatus
  pending: boolean
  allowed: Allowed
  /** The last run's error, with its reason. */
  error: AppError | undefined
  /** The last run's error as a person reads it, in the `DataLayer`'s language. */
  errorText: string | undefined
  /** Where the last run's error shows: the action's `feedback.error`, or the policy's for its reason. */
  feedback: Feedback | undefined
  result: R | undefined
  /** Back to idle: forgets the last result and error. */
  reset(): void
}

/** The sentence a person reads for an error, through the `DataLayer`'s `defineErrors` policy and language. */
export function useErrorText(): (error: AppError) => string {
  const { errors, i18n, labels } = useDataLayer()
  return useCallback((error) => errors.text(error, i18n, labels.errors), [errors, i18n, labels.errors])
}

type Run<R> = { status: ActionStatus; result: R | undefined; error: AppError | undefined }

const idle = { status: ActionStatus.idle, result: undefined, error: undefined }

export function useAction<T, I, R>(action: Action<T, I, R>, target?: ActionTarget<T>): ActionState<R> {
  const layer = useDataLayer()
  const { session, labels, errors } = layer
  const client = useQueryClient()
  const errorText = useErrorText()
  const [state, setState] = useState<Run<R>>(idle)
  const inFlight = useRef<Promise<R | undefined> | undefined>(undefined)
  const lastFailed = useRef<{ print: string; key: string } | undefined>(undefined)
  const fixed: ActionTarget<T> = target ?? noTarget
  const allowed = action.check(fixed, session, labels.notAllowed)
  const guarded = (action.options.concurrency ?? Concurrency.block) === Concurrency.block

  const keyFor = useCallback(
    (chosen: ActionTarget<unknown>, input: unknown, given: string | undefined) => {
      if (given !== undefined) return { key: given, print: undefined }
      if (action.options.idempotency !== Idempotency.key) return { key: undefined, print: undefined }
      const print = fingerprint(chosen, input)
      const reused = print !== undefined && lastFailed.current?.print === print ? lastFailed.current.key : undefined
      return { key: reused ?? idempotencyKey(), print }
    },
    [action],
  )

  const run = useCallback(
    (input?: unknown, options: ActionSubmitOptions = {}): Promise<R | undefined> => {
      if (guarded && inFlight.current) return inFlight.current
      // Workaround: a target passed to `run` is for this action's rows; React hooks can't carry `T` through options.
      const chosen = options.target ? assumeType<ActionTarget<T>>(options.target) : fixed
      const permitted = action.check(chosen, session, labels.notAllowed)
      if (permitted !== true) {
        const refusal = { ...serviceError(ServiceErrorKind.forbidden, permitted.reason), reason: ErrorReason.forbidden }
        setState({ status: ActionStatus.error, result: undefined, error: refusal })
        return Promise.reject(new ServiceFailure(refusal))
      }
      const { key, print } = keyFor(chosen, input, options.idempotencyKey)
      setState({ status: ActionStatus.pending, result: undefined, error: undefined })
      const running = perform(client, action, chosen, input, { session, errors }, key).then((outcome) => {
        inFlight.current = undefined
        if (outcome.ok) {
          lastFailed.current = undefined
          setState({ status: ActionStatus.success, result: outcome.result, error: undefined })
          return outcome.result
        }
        lastFailed.current = key !== undefined && print !== undefined ? { print, key } : undefined
        setState({ status: ActionStatus.error, result: undefined, error: outcome.error })
        throw outcome.failure
      })
      inFlight.current = running
      return running
    },
    [action, client, errors, fixed, guarded, keyFor, labels.notAllowed, session],
  )

  const reset = useCallback(() => setState(idle), [])
  const { error } = state
  return {
    run,
    status: state.status,
    pending: state.status === ActionStatus.pending || action.running(),
    allowed,
    error,
    errorText: error ? errorText(error) : undefined,
    feedback: error
      ? errors.feedback(error, { operation: Operation.mutation, feedback: action.options.feedback?.error })
      : undefined,
    result: state.result,
    reset,
  }
}
