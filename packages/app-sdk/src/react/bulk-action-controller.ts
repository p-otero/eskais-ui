import type { QueryClient } from "@tanstack/react-query"

import type { Action, ActionTarget } from "../action/action.ts"
import { failedTarget, type BulkResult } from "../action/bulk.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import type { Audit } from "../audit/audit.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import type { DataLabels } from "../core/data-labels.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Session } from "../session/session.ts"
import { createActionBinding, type ActionBindingInputs, type ActionSnapshot } from "./action-controller.ts"

export type BulkSelection = { select(ids: readonly string[]): void }

export type BulkActionSnapshot<T> = ActionSnapshot<BulkResult<T>> & {
  failed: BulkResult<T>["failed"]
}

export type BulkActionControllerActions<T> = {
  /** Runs it on `target`; the rows that failed stay selected, the others leave the selection. */
  run: (target: ActionTarget<T>, input?: unknown) => Promise<BulkResult<T> | undefined>
  /** Runs it on the failed rows only, each with its own idempotency key. */
  retryFailed: (input?: unknown) => Promise<BulkResult<T> | undefined>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

export type BulkActionControllerOptions = {
  client: QueryClient
  selection?: BulkSelection | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: DataLabels | undefined
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type BulkActionController<T> = Controller<BulkActionSnapshot<T>, BulkActionControllerActions<T>> &
  BulkActionControllerActions<T> & {
    readonly actionId: string
  }

export type BulkActionBindingInputs<T, I> = {
  source: Action<T, I, BulkResult<T>>
  selection: BulkSelection | undefined
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: DataLabels
  approvals: ApprovalSource | undefined
  audit: Audit | undefined
}

export type BulkActionBinding<T, I> = {
  controller: BulkActionController<T>
  snapshotFor: (inputs: BulkActionBindingInputs<T, I>) => BulkActionSnapshot<T>
  sync: (inputs: BulkActionBindingInputs<T, I>) => void
  runWith: (
    target: ActionTarget<T>,
    input: unknown,
    selectionOverride?: BulkSelection | undefined,
  ) => Promise<BulkResult<T> | undefined>
  retryFailedWith: (input: unknown, selectionOverride?: BulkSelection | undefined) => Promise<BulkResult<T> | undefined>
}

const emptyFailed: BulkResult<never>["failed"] = []

function toBulkSnapshot<T>(snap: ActionSnapshot<BulkResult<T>>): BulkActionSnapshot<T> {
  return { ...snap, failed: snap.result?.failed ?? emptyFailed }
}

function sameSnapshot<T>(a: BulkActionSnapshot<T>, b: BulkActionSnapshot<T>): boolean {
  const sameAllowed =
    a.allowed === true || b.allowed === true ? a.allowed === b.allowed : a.allowed.reason === b.allowed.reason
  return (
    a.status === b.status &&
    a.isPending === b.isPending &&
    sameAllowed &&
    Object.is(a.error, b.error) &&
    a.errorText === b.errorText &&
    a.feedback === b.feedback &&
    Object.is(a.result, b.result) &&
    Object.is(a.failed, b.failed)
  )
}

export function createBulkActionBinding<T, I>(
  initialSource: Action<T, I, BulkResult<T>>,
  options: BulkActionControllerOptions,
): BulkActionBinding<T, I> {
  let source = initialSource
  const defaultSelection = options.selection
  const actionBinding = createActionBinding(initialSource, {
    client: options.client,
    session: options.session,
    errors: options.errors,
    locale: options.locale,
    labels: options.labels,
    approvals: options.approvals,
    audit: options.audit,
    autoStart: false,
  })

  let ctrlCtx: ControllerContext | undefined

  function settleSelection(
    result: BulkResult<T> | undefined,
    selection: BulkSelection | undefined,
  ): BulkResult<T> | undefined {
    const resource = source.options.resource
    if (result && selection && resource) {
      selection.select(result.failed.map((entry) => resource.idKey(resource.idOf(entry.row))))
    }
    return result
  }

  let runImpl:
    | ((
        target: ActionTarget<T>,
        input?: unknown,
        selection?: BulkSelection | undefined,
      ) => Promise<BulkResult<T> | undefined>)
    | undefined
  let retryImpl:
    | ((input?: unknown, selection?: BulkSelection | undefined) => Promise<BulkResult<T> | undefined>)
    | undefined

  const base = defineController<BulkActionSnapshot<T>, BulkActionControllerActions<T>>(
    (ctx) => {
      ctrlCtx = ctx
      const inner = ctx.own(actionBinding.controller)

      const runWith = async (
        target: ActionTarget<T>,
        input?: unknown,
        selection: BulkSelection | undefined = defaultSelection,
      ): Promise<BulkResult<T> | undefined> => {
        const result = await ctx.track(inner.run(input, { target }))
        return settleSelection(result, selection)
      }

      const retryFailedWith = async (
        input?: unknown,
        selection: BulkSelection | undefined = defaultSelection,
      ): Promise<BulkResult<T> | undefined> => {
        const last = inner.getState().result
        if (!last || last.failed.length === 0) return last
        const key = last.idempotencyKey
        const result = await ctx.track(
          inner.run(input, {
            target: failedTarget(last),
            ...(key === undefined ? {} : { idempotencyKey: key }),
          }),
        )
        return settleSelection(result, selection)
      }

      runImpl = runWith
      retryImpl = retryFailedWith

      const run = (target: ActionTarget<T>, input?: unknown) => runWith(target, input)
      const retryFailed = (input?: unknown) => retryFailedWith(input)
      const reset = () => inner.reset()

      return {
        read: () => toBulkSnapshot(inner.getState()),
        readServer: () => toBulkSnapshot(inner.getServerState()),
        actions: { run, retryFailed, reset },
      }
    },
    { autoStart: options.autoStart, equal: sameSnapshot, scope: options.scope },
  )

  function toActionInputs(inputs: BulkActionBindingInputs<T, I>): ActionBindingInputs<T, I, BulkResult<T>> {
    return {
      source: inputs.source,
      target: undefined,
      session: inputs.session,
      errors: inputs.errors,
      locale: inputs.locale,
      labels: inputs.labels,
      approvals: inputs.approvals,
      audit: inputs.audit,
    }
  }

  function sync(inputs: BulkActionBindingInputs<T, I>): void {
    source = inputs.source
    actionBinding.sync(toActionInputs(inputs))
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: BulkActionBindingInputs<T, I>): BulkActionSnapshot<T> {
    const snap = actionBinding.snapshotFor(toActionInputs(inputs))
    return { ...snap, failed: snap.result?.failed ?? emptyFailed }
  }

  const controller: BulkActionController<T> = {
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
export function createBulkAction<T, I>(
  action: Action<T, I, BulkResult<T>>,
  options: BulkActionControllerOptions,
): BulkActionController<T> {
  return createBulkActionBinding(action, options).controller
}
