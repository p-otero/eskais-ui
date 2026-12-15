import { notifyManager, type QueryClient } from "@tanstack/react-query"

import type { Action, ActionTarget } from "../action/action.ts"
import { answeredRecords } from "../action/action-request.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import { executeAction } from "../approval/governed.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { assumeType } from "../core/assume.ts"
import {
  ActionStatus,
  ActionTargetKind,
  Concurrency,
  Feedback,
  Idempotency,
  Operation,
  ValueType,
} from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { ServiceFailure } from "../core/errors.ts"
import { AppActionRefusedError, unavailableError, type Allowed } from "../core/refusal.ts"
import { defineErrors, type AppError, type Errors } from "../errors/define-errors.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { sessionScope, type SessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import type { DataLayerValue } from "./data-layer.tsx"
import { resourceDetailKey } from "./keys.ts"
import { changeCachedRows, restoreCache, type CacheSnapshot } from "./optimistic.ts"
import { invalidateResource, writeRow } from "./resource-cache.ts"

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

export type ActionSnapshot<R> = {
  status: ActionStatus
  isPending: boolean
  allowed: Allowed
  error: AppError | undefined
  errorText: string | undefined
  /** The action's `feedback.error`, or the policy's for its reason. */
  feedback: Feedback | undefined
  result: R | undefined
}

export type ActionControllerActions<R> = {
  /**
   * Refuses first what `can` or the session refuses: it rejects with the tagged `AppActionRefusedError` and `error`
   * holds the refusal for the UI. While a `block` action runs, the same call again gets its promise and another target,
   * input or session is refused.
   */
  run: (input?: unknown, options?: ActionSubmitOptions) => Promise<R>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

export type ActionControllerOptions<T> = {
  client: QueryClient
  target?: ActionTarget<T> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: DataLabels | undefined
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionController<R> = Controller<ActionSnapshot<R>, ActionControllerActions<R>> &
  ActionControllerActions<R> & {
    readonly actionId: string
  }

export type ActionBindingInputs<T, I, R> = {
  source: Action<T, I, R>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: DataLabels
  approvals: ApprovalSource | undefined
  audit: Audit | undefined
}

export type ActionBinding<T, I, R> = {
  controller: ActionController<R>
  snapshotFor: (inputs: ActionBindingInputs<T, I, R>) => ActionSnapshot<R>
  sync: (inputs: ActionBindingInputs<T, I, R>) => void
}

type InFlight<R> = { promise: Promise<R>; session: Session | undefined; print: string | undefined }
type RunState<R> = { status: ActionStatus; result: R | undefined; error: AppError | undefined }

const idleRun: RunState<never> = { status: ActionStatus.idle, result: undefined, error: undefined }

function sameAllowed(a: Allowed, b: Allowed): boolean {
  if (a === true || b === true) return a === b
  return a.reason === b.reason
}

function sameActionSnapshot<R>(a: ActionSnapshot<R>, b: ActionSnapshot<R>): boolean {
  return (
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed(a.allowed, b.allowed) &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.feedback === b.feedback &&
    Object.is(a.result, b.result)
  )
}

export function createActionBinding<T, I, R>(
  initialSource: Action<T, I, R>,
  options: ActionControllerOptions<T>,
): ActionBinding<T, I, R> {
  const { client } = options
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let labels = options.labels ?? dataLabelsOf(locale)
  let action = source.in(locale)
  let target: ActionTarget<T> = options.target ?? noTarget
  let layerSession = options.session
  let errors = options.errors ?? defineErrors()
  let approvals = options.approvals
  let audit = options.audit

  let inFlight: InFlight<R> | undefined
  let lastFailed: { print: string; key: string } | undefined
  let ctrlCtx: ControllerContext | undefined

  function keyFor(chosen: ActionTarget<unknown>, input: unknown, given: string | undefined) {
    if (given !== undefined) return { key: given, print: undefined }
    if (action.options.idempotency !== Idempotency.key) return { key: undefined, print: undefined }
    const print = fingerprint(chosen, input)
    const reused = print !== undefined && lastFailed?.print === print ? lastFailed.key : undefined
    return { key: reused ?? idempotencyKey(), print }
  }

  function buildSnapshot(
    targetAction: Action<T, I, R>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
    targetErrors: Errors,
    targetLocale: Locale,
    targetLabels: DataLabels,
    runState: RunState<R>,
  ): ActionSnapshot<R> {
    const { error } = runState
    return {
      status: runState.status,
      isPending: runState.status === ActionStatus.pending || targetAction.running(),
      allowed: targetAction.check(fixedTarget, { session: targetSession, notAllowed: targetLabels.notAllowed }),
      error,
      errorText: error !== undefined ? targetErrors.text(error, targetLocale, targetLabels.errors) : undefined,
      feedback:
        error !== undefined
          ? targetErrors.feedback(error, {
              operation: Operation.mutation,
              feedback: targetAction.options.feedback?.error,
            })
          : undefined,
      result: runState.result,
    }
  }

  let runStateCell: { get: () => RunState<R>; set: (next: RunState<R>) => void } | undefined

  const base = defineController<ActionSnapshot<R>, ActionControllerActions<R>>(
    (ctx) => {
      ctrlCtx = ctx
      const state = ctx.state<RunState<R>>(idleRun)
      runStateCell = state

      ctx.onReset(() => {
        inFlight = undefined
        lastFailed = undefined
      })

      const reset = (): void => {
        inFlight = undefined
        lastFailed = undefined
        state.set(idleRun)
      }

      const run = (input?: unknown, submitOptions: ActionSubmitOptions = {}): Promise<R> => {
        // Workaround: a target passed to `run` is for this action's rows; submit options can't carry `T`.
        const chosen = submitOptions.target ? assumeType<ActionTarget<T>>(submitOptions.target) : target
        const session = submitOptions.session ?? layerSession
        const guarded = (action.options.concurrency ?? Concurrency.block) === Concurrency.block
        const current = guarded ? inFlight : undefined
        if (current) {
          const same = current.print !== undefined && current.print === callPrint(action, chosen, input)
          if (same && current.session === session) return current.promise
          return Promise.reject(unavailableError(action.id, labels.refusals.alreadyRunning, labels.refusal))
        }
        const permitted = action.check(chosen, { session, notAllowed: labels.notAllowed })
        if (permitted !== true) {
          const refusal = unavailableError(action.id, permitted.reason, labels.refusal)
          state.set({
            status: ActionStatus.error,
            result: undefined,
            error: { ...errors.classify(refusal), message: permitted.reason },
          })
          return Promise.reject(refusal)
        }
        const { key, print } = keyFor(chosen, input, submitOptions.idempotencyKey)
        state.set({ status: ActionStatus.pending, result: undefined, error: undefined })
        const running = ctx.track(
          perform(client, action, chosen, input, { session, errors, approvals, audit }, key).then((outcome) => {
            inFlight = undefined
            if (outcome.ok) {
              lastFailed = undefined
              state.set({ status: ActionStatus.success, result: outcome.result, error: undefined })
              return outcome.result
            }
            lastFailed = key !== undefined && print !== undefined ? { print, key } : undefined
            state.set({ status: ActionStatus.error, result: undefined, error: outcome.error })
            throw outcome.failure
          }),
        )
        inFlight = { promise: running, session, print: callPrint(action, chosen, input) }
        return running
      }

      return {
        read: () => buildSnapshot(action, target, layerSession, errors, locale, labels, state.get()),
        actions: { run, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameActionSnapshot, scope: options.scope },
  )

  function sync(inputs: ActionBindingInputs<T, I, R>): void {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      inputs.target === target &&
      inputs.session === layerSession &&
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
    layerSession = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    approvals = inputs.approvals
    audit = inputs.audit
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionBindingInputs<T, I, R>): ActionSnapshot<R> {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      nextTarget === target &&
      inputs.session === layerSession &&
      inputs.errors === errors &&
      inputs.locale === locale &&
      inputs.labels === labels &&
      inputs.approvals === approvals &&
      inputs.audit === audit
    if (unchanged) return base.getState()
    const localized = inputs.source === source && inputs.locale === locale ? action : inputs.source.in(inputs.locale)
    return buildSnapshot(
      localized,
      nextTarget,
      inputs.session,
      inputs.errors,
      inputs.locale,
      inputs.labels,
      runStateCell?.get() ?? idleRun,
    )
  }

  const controller: ActionController<R> = {
    ...base,
    run: base.actions.run,
    reset: base.actions.reset,
    get actionId() {
      return action.id
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for an `Action` built on `defineController`: handles permission checks, `Concurrency.block`,
 * retry `Idempotency.key`, optimistic cache updates and rollback, approvals, audit logging, `settled()` and `reset()`,
 * with no React dependency. `useAction` is a thin React binding over the same controller.
 */
export function createAction<T, I, R>(
  source: Action<T, I, R>,
  options: ActionControllerOptions<T>,
): ActionController<R> {
  return createActionBinding(source, options).controller
}
