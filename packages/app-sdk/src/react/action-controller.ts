import { notifyManager, type QueryClient } from "@tanstack/query-core"

import { checkAction, type Action, type ActionTarget } from "../action/action.ts"
import type { ActionResult } from "../action/action-result.ts"
import { isQueryKey, type Invalidated } from "../action/action-options.ts"
import { failedRun } from "../action/failed-run.ts"
import { answeredRecords } from "../action/answered.ts"
import { actionAttempt } from "../action/action-call.ts"
import { runGoverned } from "../action/governed.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { ActionStatus, TargetKind, Operation, type FeedbackPlace } from "../core/constants.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import { ServiceFailure } from "../core/errors.ts"
import { ActionRefusedError, type Decision, isAllowed, tookTheCall } from "../core/decision.ts"
import { defineErrors, type AppError, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { actionLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { sessionScope, type SessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import type { DataLayerValue } from "./data-layer.tsx"
import { resourceDetailKey } from "./keys.ts"
import { changeCachedRows, restoreCache, type CacheSnapshot } from "./optimistic.ts"
import { invalidateAfter, refreshAfterAnswer, refresh, writeRow } from "./resource-cache.ts"
import { onTarget, withTarget, type ActionOn, type WithOn } from "../action/action-on.ts"

const noTarget = { kind: TargetKind.none } as const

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

function keepAnswered(
  client: QueryClient,
  action: { refreshes(): readonly Invalidated[] },
  resource: AnyResource,
  records: readonly unknown[],
  scope: SessionScope,
) {
  notifyManager.batch(() => {
    for (const record of records) writeRow<unknown, unknown, unknown>(client, resource, record, { scope })
  })
  const except = records.map((record) => resourceDetailKey(resource, resource.idKey(resource.idOf(record)), scope))
  for (const entry of action.refreshes())
    void refresh(client, entry, !isQueryKey(entry) && entry.key === resource.key ? { except } : {})
}

// Spec: a run aborted by a reset ends at once, however long its own work takes to notice.
function untilAborted<R>(work: Promise<Outcome<R>>, signal: AbortSignal): Promise<Outcome<R>> {
  const { promise, reject } = Promise.withResolvers<never>()
  const stop = () => {
    reject(signal.reason)
  }
  signal.addEventListener("abort", stop, { once: true })
  return Promise.race([work, promise]).finally(() => {
    signal.removeEventListener("abort", stop)
  })
}

type Outcome<R> = { ok: true; result: R } | { ok: false; error: AppError; failure: Error }

/** What a run outside `useAction` takes from the `DataLayer`, and the key of a retry. */
export type ActionLayer = Layer & { idempotencyKey?: string | undefined; locale?: Locale | undefined }

type Layer = Pick<DataLayerValue, "session" | "errors"> &
  Partial<Pick<DataLayerValue, "audit" | "router">> & {
    optimistic?: boolean | undefined
    labels?: ActionLabels | undefined
    signal?: AbortSignal | undefined
    joined?: (() => void) | undefined
  }

async function perform<T, I, R, E extends string | number>(
  client: QueryClient | undefined,
  action: Action<T, I, R, E>,
  target: ActionTarget<T>,
  input: unknown,
  layer: Layer,
  key: string | undefined,
): Promise<Outcome<R>> {
  const resource = action.options.resource
  const optimistic = action.options.optimistic
  const prepare =
    optimistic && resource && client && layer.optimistic !== false
      ? async (parsed: I) => {
          const snapshot = await applyOptimistic(client, resource, action.rowsOf(target), optimistic, parsed)
          return () => {
            restoreCache(client, snapshot)
          }
        }
      : undefined
  try {
    const result = await runGoverned(action, target, input, {
      session: layer.session,
      router: layer.router,
      errors: layer.errors,
      idempotencyKey: key,
      audit: layer.audit,
      signal: layer.signal,
      prepare,
      notAllowed: layer.labels?.notAllowed,
      wording: layer.labels?.refusal,
      alreadyRunning: layer.labels?.refusals.alreadyRunning,
      joined: layer.joined,
    })
    layer.signal?.throwIfAborted()
    const records = answeredRecords(result)
    if (client === undefined) return { ok: true, result }
    if (resource && records.length > 0) keepAnswered(client, action, resource, records, sessionScope(layer.session))
    else await invalidateAfter(client, action)
    return { ok: true, result }
  } catch (failure) {
    if (client !== undefined) await refreshAfterAnswer(client, action, failure)
    const classified = action.failureOf(layer.errors.classify(failure))
    const refused = failure instanceof ActionRefusedError
    const error = refused ? { ...classified, message: failure.decision.reason } : classified
    const known = failure instanceof ServiceFailure || failure instanceof ActionRefusedError || tookTheCall(failure)
    return { ok: false, error, failure: known ? failure : new ServiceFailure(error) }
  }
}

/** `runAction` that rejects with the failure, for App SDK's own parts. */
export async function attemptAction<T, I, R, E extends string | number = never>(
  client: QueryClient | undefined,
  action: Action<T, I, R, E>,
  target: ActionTarget<T>,
  input: unknown,
  layer: ActionLayer,
): Promise<R> {
  const outcome = await perform(client, action, target, input, layer, layer.idempotencyKey)
  if (outcome.ok) return outcome.result
  throw outcome.failure
}

export type ActionSubmitOptions = {
  /** Instead of the hook's: the row or rows this run acts on. */
  on?: ActionOn<unknown>
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** The submit's key; by default one per submit, kept when the same input runs again after a failure. */
  idempotencyKey?: string
  /** `false` leaves the action's `optimistic` change out: the rows change once the server answers. */
  optimistic?: boolean | undefined
  /** Called when the run joins an identical one already going: its outcome is the first press's to tell. */
  joined?: (() => void) | undefined
}

export type ActionSnapshot<R> = {
  status: ActionStatus
  isPending: boolean
  decision: Decision
  error: AppError | undefined
  errorText: string | undefined
  /** Where its failure shows: its code's `place`, its reason's, or a toast. */
  place: FeedbackPlace | undefined
  result: R | undefined
}

export type ActionControllerActions<R, E extends string | number = never> = {
  /**
   * Runs it through the one path (its input, checks, concurrency, audit) and never rejects: `{ ok: true,
   * value }`, or `{ ok: false, reason, message }` with the failure in the snapshot's `error` and `errorText` too. While
   * a `block` action runs, the same call again joins it and another target, input or session is refused.
   */
  run: (input?: unknown, options?: ActionSubmitOptions) => Promise<ActionResult<R, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

/** `run` that rejects with the failure, for App SDK's own parts: an agent's press fails with why. */
export type ActionAttempt<R> = (input?: unknown, options?: ActionSubmitOptions) => Promise<R>

/** What App SDK's own parts hold of an action: its public face and the attempt behind it. */
export type Attempting<A, R> = A & { [actionAttempt]: ActionAttempt<R> }

/** What `createAction` takes: what it acts on as `on`, a row, rows or `view.selection.on(rows)`. */
export type ActionControllerOptions<T> = WithOn<ActionBindingOptions<T>, T>

export type ActionBindingOptions<T> = {
  /** The cache a run refreshes. Without one, nothing is cached to refresh. */
  client: QueryClient | undefined
  target?: ActionTarget<T> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ActionController<R, E extends string | number = never> = Controller<
  ActionSnapshot<R>,
  ActionControllerActions<R, E>
> &
  ActionControllerActions<R, E> & {
    readonly actionId: string
  }

export type ActionBindingInputs<T, I, R, E extends string | number = never> = {
  source: Action<T, I, R, E>
  target: ActionTarget<T> | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: ActionLabels
  audit: Audit | undefined
}

export type ActionBinding<T, I, R, E extends string | number = never> = {
  controller: Attempting<ActionController<R, E>, R>
  snapshotFor: (inputs: ActionBindingInputs<T, I, R, E>) => ActionSnapshot<R>
  sync: (inputs: ActionBindingInputs<T, I, R, E>) => void
  /** Ends the last run as refused before it started: a press that couldn't ask its person first. */
  refuse: (failure: ActionRefusedError) => void
}

type RunState<R> = { status: ActionStatus; result: R | undefined; error: AppError | undefined }

const idleRun: RunState<never> = { status: ActionStatus.idle, result: undefined, error: undefined }

function sameAllowed(a: Decision, b: Decision): boolean {
  if (isAllowed(a) || isAllowed(b)) return a === b
  return a.reason === b.reason
}

function sameActionSnapshot<R>(a: ActionSnapshot<R>, b: ActionSnapshot<R>): boolean {
  return (
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed(a.decision, b.decision) &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.place === b.place &&
    Object.is(a.result, b.result)
  )
}

export function createActionBinding<T, I, R, E extends string | number = never>(
  initialSource: Action<T, I, R, E>,
  options: ActionBindingOptions<T>,
): ActionBinding<T, I, R, E> {
  const { client } = options
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let labels = options.labels ?? actionLabelsOf(locale)
  let action = source.in(locale)
  let target: ActionTarget<T> = options.target ?? noTarget
  let layerSession = options.session
  let errors = options.errors ?? defineErrors()
  let audit = options.audit

  let ctrlCtx: ControllerContext | undefined

  function buildSnapshot(
    targetAction: Action<T, I, R, E>,
    fixedTarget: ActionTarget<T>,
    targetSession: Session | undefined,
    targetErrors: Errors,
    targetLocale: Locale,
    targetLabels: ActionLabels,
    runState: RunState<R>,
  ): ActionSnapshot<R> {
    const { error } = runState
    const decision = checkAction(targetAction, fixedTarget, {
      session: targetSession,
      notAllowed: targetLabels.notAllowed,
    })
    return {
      status: runState.status,
      isPending: runState.status === ActionStatus.pending || targetAction.running({ session: targetSession }),
      decision,
      error,
      errorText: error !== undefined ? targetErrors.text(error, targetLocale, targetLabels.errors) : undefined,
      place: error !== undefined ? targetErrors.place(error, { operation: Operation.mutation }) : undefined,
      result: runState.result,
    }
  }

  let runStateCell: { get: () => RunState<R>; set: (next: RunState<R>) => void } | undefined
  let refuseRun: ((failure: ActionRefusedError) => void) | undefined

  const base = defineController<ActionSnapshot<R>, Attempting<ActionControllerActions<R, E>, R>>(
    (ctx) => {
      ctrlCtx = ctx
      const state = ctx.state<RunState<R>>(idleRun)
      runStateCell = state

      // Spec: a reset (an app test's `reset()`) aborts the runs in flight, whose late answers change nothing.
      const inFlight = new Set<AbortController>()
      ctx.onReset(() => {
        for (const abort of inFlight) abort.abort()
        inFlight.clear()
      })

      const reset = (): void => {
        state.set(idleRun)
      }
      refuseRun = (failure) => {
        const error = { ...action.failureOf(errors.classify(failure)), message: failure.decision.reason }
        state.set({ status: ActionStatus.error, result: undefined, error })
      }

      const attempt = (input?: unknown, submitOptions: ActionSubmitOptions = {}): Promise<R> => {
        const chosen = onTarget(target, submitOptions.on)
        const { optimistic, joined } = submitOptions
        const session = submitOptions.session ?? layerSession
        state.set({ status: ActionStatus.pending, result: undefined, error: undefined })
        const abort = new AbortController()
        inFlight.add(abort)
        const { signal } = abort
        const work = perform(
          client,
          action,
          chosen,
          input,
          { session, errors, audit, optimistic, labels, signal, joined },
          submitOptions.idempotencyKey,
        )
        const running = ctx.track(
          untilAborted(work, signal).then((outcome) => {
            inFlight.delete(abort)
            if (outcome.ok) {
              state.set({ status: ActionStatus.success, result: outcome.result, error: undefined })
              return outcome.result
            }
            state.set({ status: ActionStatus.error, result: undefined, error: outcome.error })
            throw outcome.failure
          }),
        )
        return running
      }

      const run = (input?: unknown, submitOptions?: ActionSubmitOptions): Promise<ActionResult<R, E>> =>
        attempt(input, submitOptions).then(
          (value) => ({ ok: true, value }),
          (failure: unknown) => {
            const error = state.get().error ?? action.failureOf(errors.classify(failure))
            return failedRun<E>(failure, error, errors.text(error, locale, labels.errors), (failed) =>
              errors.fieldTexts(failed, locale),
            )
          },
        )

      return {
        read: () => buildSnapshot(action, target, layerSession, errors, locale, labels, state.get()),
        actions: { run, [actionAttempt]: attempt, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameActionSnapshot, scope: options.scope, name: "action" },
  )

  function sync(inputs: ActionBindingInputs<T, I, R, E>): void {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      inputs.target === target &&
      inputs.session === layerSession &&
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
    layerSession = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    audit = inputs.audit
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ActionBindingInputs<T, I, R, E>): ActionSnapshot<R> {
    const nextTarget = inputs.target ?? noTarget
    const unchanged =
      inputs.source === source &&
      nextTarget === target &&
      inputs.session === layerSession &&
      inputs.errors === errors &&
      inputs.locale === locale &&
      inputs.labels === labels &&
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

  const controller: Attempting<ActionController<R, E>, R> = {
    ...base,
    run: base.actions.run,
    [actionAttempt]: base.actions[actionAttempt],
    reset: base.actions.reset,
    get actionId() {
      return action.id
    },
  }

  function refuse(failure: ActionRefusedError): void {
    refuseRun?.(failure)
  }

  return { controller, snapshotFor, sync, refuse }
}

/**
 * Headless controller for an `Action` built on `defineController`: handles permission checks, `Concurrency.block`,
 * retry `Idempotency.key`, optimistic cache updates and rollback, audit logging, `settled()` and `reset()`,
 * with no React dependency. `useAction` is a thin React binding over the same controller.
 */
export function createAction<T, I, R, E extends string | number = never>(
  source: Action<T, I, R, E>,
  options: ActionControllerOptions<T>,
): ActionController<R, E> {
  return createActionBinding(source, withTarget(options)).controller
}
