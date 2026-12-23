import type { QueryClient } from "@tanstack/query-core"
import { isAllowed } from "../core/decision.ts"

import type { Action, ActionTarget } from "../action/action.ts"
import type { ActionResult } from "../action/action-result.ts"
import { failedRows, type BulkResult } from "../action/bulk.ts"
import { actionTargetOf, onOfTarget, type ActionOn } from "../action/action-on.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { createActionBinding, type ActionBindingInputs, type ActionSnapshot } from "./action-controller.ts"

export type BulkSelection = { select(ids: readonly string[]): void }

export type BulkActionSnapshot<T> = ActionSnapshot<BulkResult<T>> & {
  failed: BulkResult<T>["failed"]
}

export type BulkActionControllerActions<T, E extends string | number = never> = {
  /**
   * Runs it on `on`, rows or `view.selection.on(rows)`; the rows that failed stay selected, the others leave the
   * selection. Never rejects.
   */
  run: (on: ActionOn<T>, input?: unknown) => Promise<ActionResult<BulkResult<T>, E>>
  /** Runs it on the failed rows only, each with its own idempotency key; with none, runs nothing. Never rejects. */
  retryFailed: (input?: unknown) => Promise<ActionResult<BulkResult<T>, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

export type BulkActionControllerOptions = {
  client: QueryClient
  selection?: BulkSelection | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type BulkActionController<T, E extends string | number = never> = Controller<
  BulkActionSnapshot<T>,
  BulkActionControllerActions<T, E>
> &
  BulkActionControllerActions<T, E> & {
    readonly actionId: string
  }

export type BulkActionBindingInputs<T, I, E extends string | number = never> = {
  source: Action<T, I, BulkResult<T>, E>
  selection: BulkSelection | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: ActionLabels
  audit: Audit | undefined
}

export type BulkActionBinding<T, I, E extends string | number = never> = {
  controller: BulkActionController<T, E>
  snapshotFor: (inputs: BulkActionBindingInputs<T, I, E>) => BulkActionSnapshot<T>
  sync: (inputs: BulkActionBindingInputs<T, I, E>) => void
  runWith: (
    target: ActionTarget<T>,
    input: unknown,
    selectionOverride?: BulkSelection | undefined,
  ) => Promise<ActionResult<BulkResult<T>, E>>
  retryFailedWith: (
    input: unknown,
    selectionOverride?: BulkSelection | undefined,
  ) => Promise<ActionResult<BulkResult<T>, E>>
}

const emptyFailed: BulkResult<never>["failed"] = []

function toBulkSnapshot<T>(snap: ActionSnapshot<BulkResult<T>>): BulkActionSnapshot<T> {
  return { ...snap, failed: snap.result?.failed ?? emptyFailed }
}

function sameSnapshot<T>(a: BulkActionSnapshot<T>, b: BulkActionSnapshot<T>): boolean {
  const sameAllowed =
    isAllowed(a.decision) || isAllowed(b.decision) ? a.decision === b.decision : a.decision.reason === b.decision.reason
  return (
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.place === b.place &&
    Object.is(a.result, b.result) &&
    Object.is(a.failed, b.failed)
  )
}

export function createBulkActionBinding<T, I, E extends string | number = never>(
  initialSource: Action<T, I, BulkResult<T>, E>,
  options: BulkActionControllerOptions,
): BulkActionBinding<T, I, E> {
  let source = initialSource
  const defaultSelection = options.selection
  const actionBinding = createActionBinding(initialSource, {
    client: options.client,
    session: options.session,
    errors: options.errors,
    locale: options.locale,
    labels: options.labels,
    audit: options.audit,
    autoStart: false,
  })

  let ctrlCtx: ControllerContext | undefined

  function settleSelection(
    result: ActionResult<BulkResult<T>, E>,
    selection: BulkSelection | undefined,
  ): ActionResult<BulkResult<T>, E> {
    const resource = source.options.resource
    if (result.ok && selection && resource) {
      selection.select(result.value.failed.map((entry) => resource.idKey(resource.idOf(entry.row))))
    }
    return result
  }

  let runImpl: BulkActionBinding<T, I, E>["runWith"] | undefined
  let retryImpl: BulkActionBinding<T, I, E>["retryFailedWith"] | undefined

  const base = defineController<BulkActionSnapshot<T>, BulkActionControllerActions<T, E>>(
    (ctx) => {
      ctrlCtx = ctx
      const inner = ctx.own(actionBinding.controller)

      const runWith = async (
        target: ActionTarget<T>,
        input?: unknown,
        selection: BulkSelection | undefined = defaultSelection,
      ): Promise<ActionResult<BulkResult<T>, E>> => {
        const result = await ctx.track(inner.run(input, { on: onOfTarget(target) }))
        return settleSelection(result, selection)
      }

      const retryFailedWith = async (
        input?: unknown,
        selection: BulkSelection | undefined = defaultSelection,
      ): Promise<ActionResult<BulkResult<T>, E>> => {
        const last = inner.getState().result
        if (!last || last.failed.length === 0) return { ok: true, value: last ?? { succeeded: [], failed: [] } }
        const key = last.idempotencyKey
        const result = await ctx.track(
          inner.run(input, {
            on: failedRows(last),
            ...(key === undefined ? {} : { idempotencyKey: key }),
          }),
        )
        return settleSelection(result, selection)
      }

      runImpl = runWith
      retryImpl = retryFailedWith

      const run = (on: ActionOn<T>, input?: unknown) => runWith(actionTargetOf(on), input)
      const retryFailed = (input?: unknown) => retryFailedWith(input)
      const reset = () => inner.reset()

      return {
        read: () => toBulkSnapshot(inner.getState()),
        readServer: () => toBulkSnapshot(inner.getServerState()),
        actions: { run, retryFailed, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope, name: "bulkAction" },
  )

  function toActionInputs(inputs: BulkActionBindingInputs<T, I, E>): ActionBindingInputs<T, I, BulkResult<T>, E> {
    return {
      source: inputs.source,
      target: undefined,
      session: inputs.session,
      errors: inputs.errors,
      locale: inputs.locale,
      labels: inputs.labels,
      audit: inputs.audit,
    }
  }

  function sync(inputs: BulkActionBindingInputs<T, I, E>): void {
    source = inputs.source
    actionBinding.sync(toActionInputs(inputs))
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: BulkActionBindingInputs<T, I, E>): BulkActionSnapshot<T> {
    const snap = actionBinding.snapshotFor(toActionInputs(inputs))
    return { ...snap, failed: snap.result?.failed ?? emptyFailed }
  }

  const controller: BulkActionController<T, E> = {
    ...base,
    run: base.actions.run,
    retryFailed: base.actions.retryFailed,
    reset: base.actions.reset,
    get actionId() {
      return actionBinding.controller.actionId
    },
  }

  return {
    controller,
    snapshotFor,
    sync,
    runWith: (target, input, selection) => runImpl!(target, input, selection),
    retryFailedWith: (input, selection) => retryImpl!(input, selection),
  }
}

/**
 * Headless controller for a bulk `Action` built on `defineController` (composing `createAction` via `ctx.own`):
 * runs bulk targets, keeps failed rows selected via `selection`, retries only failed rows with their idempotency key,
 * and supports `settled()` and `reset()`, with no React dependency. `useBulkAction` is a thin React binding over the
 * same controller.
 */
export function createBulkAction<T, I, E extends string | number = never>(
  action: Action<T, I, BulkResult<T>, E>,
  options: BulkActionControllerOptions,
): BulkActionController<T, E> {
  return createBulkActionBinding(action, options).controller
}
