"use client"

import { notifyManager, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useRef, useState } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { answeredRecords } from "../../action/action-request.ts"
import { executeAction } from "../../approval/governed.ts"
import { assumeType } from "../../core/assume.ts"
import {
  ActionStatus,
  ActionTargetKind,
  Concurrency,
  Feedback,
  Idempotency,
  Operation,
  ValueType,
} from "../../core/constants.ts"
import { ServiceFailure } from "../../core/errors.ts"
import { AppActionRefusedError, unavailableError, type Allowed } from "../../core/refusal.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { idempotencyKey } from "../../errors/idempotency.ts"
import type { AnyResource } from "../../resource/resource.ts"
import { sessionScope, type SessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import { useDataLayer, type DataLayerValue } from "../data-layer.tsx"
import { resourceDetailKey } from "../keys.ts"
import { changeCachedRows, restoreCache, type CacheSnapshot } from "../optimistic.ts"
import { invalidateResource, writeRow } from "../resource-cache.ts"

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

/** Refreshes the action's resource, the resources showing it, and its `invalidates`. */
export async function invalidateAfter(client: QueryClient, action: { refreshes(): readonly AnyResource[] }) {
  await Promise.all(action.refreshes().map((entry) => invalidateResource(client, entry)))
}

function keepAnswered(
  client: QueryClient,
  action: { refreshes(): readonly AnyResource[] },
  resource: AnyResource,
  records: readonly unknown[],
  scope: SessionScope,
) {
  notifyManager.batch(() => {
    for (const record of records) writeRow<unknown, unknown, unknown>(client, resource, record, { scope })
  })
  const except = records.map((record) => resourceDetailKey(resource, resource.idKey(resource.idOf(record)), scope))
  for (const entry of action.refreshes())
    void invalidateResource(client, entry, entry.key === resource.key ? { except } : {})
}

type Outcome<R> =
  | { ok: true; result: R }
  | { ok: false; error: AppError; failure: ServiceFailure | AppActionRefusedError }

type Layer = Pick<DataLayerValue, "session" | "errors"> & Partial<Pick<DataLayerValue, "approvals" | "audit">>

async function perform<T, I, R>(
  client: QueryClient,
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  layer: Layer,
  key: string | undefined,
): Promise<Outcome<R>> {
  const resource = action.options.resource
  let snapshot: CacheSnapshot | undefined
  try {
    const parsed = await action.parseInput(input)
    const optimistic = action.options.optimistic
    if (optimistic && resource)
      snapshot = await applyOptimistic(client, resource, action.rowsOf(target), optimistic, parsed)
    const result = await executeAction(action, target, parsed, {
      session: layer.session,
      errors: layer.errors,
      idempotencyKey: key,
      approvals: layer.approvals,
      audit: layer.audit,
    })
    const records = answeredRecords(result)
    if (resource && records.length > 0) keepAnswered(client, action, resource, records, sessionScope(layer.session))
    else await invalidateAfter(client, action)
    return { ok: true, result }
  } catch (failure) {
    restoreCache(client, snapshot)
    const error = layer.errors.classify(failure)
    const known = failure instanceof ServiceFailure || failure instanceof AppActionRefusedError
    return { ok: false, error, failure: known ? failure : new ServiceFailure(error) }
  }
}

/**
 * Runs an action outside `useAction`: its `optimistic` change shown and put back on failure, through the
 * `DataLayer`'s error policy. Rejects with a `ServiceFailure` whose error has its reason, or with the action's refusal
 * (an `ApprovalRefusedError` while it waits for a person).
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

function isPlain(value: unknown) {
  if (typeof value !== ValueType.object || value === null || Array.isArray(value)) return true
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function fingerprint(target: unknown, input: unknown) {
  let plain = true
  try {
    const print = JSON.stringify([target, input], (_key, value: unknown) => {
      plain &&= isPlain(value)
      return value
    })
    return plain ? print : undefined
  } catch {
    return undefined
  }
}

function callPrint<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>, input: unknown) {
  const { resource } = action.options
  const rows = action.rowsOf(target)
  if (!resource || rows.length === 0) return fingerprint(target, input)
  return fingerprint([target.kind, rows.map((row) => resource.idKey(resource.idOf(row)))], input)
}

export type ActionSubmitOptions = {
  target?: ActionTarget<unknown>
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** The submit's key; by default one per submit, kept when the same input runs again after a failure. */
  idempotencyKey?: string
}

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

type InFlight<R> = { promise: Promise<R>; session: Session | undefined; print: string | undefined }

type Run<R> = { status: ActionStatus; result: R | undefined; error: AppError | undefined }

const idle = { status: ActionStatus.idle, result: undefined, error: undefined }

export function useAction<T, I, R>(source: Action<T, I, R>, target?: ActionTarget<T>): ActionState<R> {
  const layer = useDataLayer()
  const { session: layerSession, labels, errors, approvals, audit } = layer
  const action = useMemo(() => source.in(layer.locale), [source, layer.locale])
  const client = useQueryClient()
  const errorText = useErrorText()
  const [state, setState] = useState<Run<R>>(idle)
  const inFlight = useRef<InFlight<R> | undefined>(undefined)
  const lastFailed = useRef<{ print: string; key: string } | undefined>(undefined)
  const fixed: ActionTarget<T> = target ?? noTarget
  const allowed = action.check(fixed, { session: layerSession, notAllowed: labels.notAllowed })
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
    (input?: unknown, options: ActionSubmitOptions = {}): Promise<R> => {
      // Workaround: a target passed to `run` is for this action's rows; React hooks can't carry `T` through options.
      const chosen = options.target ? assumeType<ActionTarget<T>>(options.target) : fixed
      const session = options.session ?? layerSession
      const current = guarded ? inFlight.current : undefined
      if (current) {
        const same = current.print !== undefined && current.print === callPrint(action, chosen, input)
        if (same && current.session === session) return current.promise
        return Promise.reject(unavailableError(action.id, labels.refusals.alreadyRunning, labels.refusal))
      }
      const permitted = action.check(chosen, { session, notAllowed: labels.notAllowed })
      if (permitted !== true) {
        const refusal = unavailableError(action.id, permitted.reason, labels.refusal)
        setState({
          status: ActionStatus.error,
          result: undefined,
          error: { ...errors.classify(refusal), message: permitted.reason },
        })
        return Promise.reject(refusal)
      }
      const { key, print } = keyFor(chosen, input, options.idempotencyKey)
      setState({ status: ActionStatus.pending, result: undefined, error: undefined })
      const running = perform(client, action, chosen, input, { session, errors, approvals, audit }, key).then(
        (outcome) => {
          inFlight.current = undefined
          if (outcome.ok) {
            lastFailed.current = undefined
            setState({ status: ActionStatus.success, result: outcome.result, error: undefined })
            return outcome.result
          }
          lastFailed.current = key !== undefined && print !== undefined ? { print, key } : undefined
          setState({ status: ActionStatus.error, result: undefined, error: outcome.error })
          throw outcome.failure
        },
      )
      inFlight.current = { promise: running, session, print: callPrint(action, chosen, input) }
      return running
    },
    [
      action,
      approvals,
      audit,
      client,
      errors,
      fixed,
      guarded,
      keyFor,
      labels.notAllowed,
      labels.refusal,
      labels.refusals.alreadyRunning,
      layerSession,
    ],
  )

  const reset = useCallback(() => setState(idle), [])
  const { error } = state
  return {
    run,
    status: state.status,
    isPending: state.status === ActionStatus.pending || action.running(),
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
