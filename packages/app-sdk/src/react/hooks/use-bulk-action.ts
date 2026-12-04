"use client"

import { useCallback } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import { failedTarget, type BulkResult } from "../../action/bulk.ts"
import { useAction, type ActionState } from "./use-action.ts"

/** What keeps the rows selected: a view's `selection`, or anything with `select(ids)`. */
export type BulkSelection = { select(ids: readonly string[]): void }

export type UseBulkActionOptions = { selection?: BulkSelection | undefined }

export type BulkActionState<T> = Omit<ActionState<BulkResult<T>>, "run"> & {
  /** Runs it on `target`; the rows that failed stay selected, the others leave the selection. */
  run(target: ActionTarget<T>, input?: unknown): Promise<BulkResult<T> | undefined>
  /** Runs it again on the rows that failed only, with each row's idempotency key. */
  retryFailed(input?: unknown): Promise<BulkResult<T> | undefined>
  /** The rows that failed last time, with their reasons. */
  failed: BulkResult<T>["failed"]
}

/** A `defineBulkAction` run over selected rows, reporting per row and offering a retry of the failed ones. */
export function useBulkAction<T, I>(
  action: Action<T, I, BulkResult<T>>,
  options: UseBulkActionOptions = {},
): BulkActionState<T> {
  const { run: runAction, ...state } = useAction(action)
  const resource = action.options.resource
  const { selection } = options
  const last = state.result

  const settle = useCallback(
    (result: BulkResult<T> | undefined) => {
      if (result && selection && resource)
        selection.select(result.failed.map((entry) => resource.idKey(resource.idOf(entry.row))))
      return result
    },
    [resource, selection],
  )

  const run = useCallback(
    async (target: ActionTarget<T>, input?: unknown) => settle(await runAction(input, { target })),
    [runAction, settle],
  )

  const retryFailed = useCallback(
    async (input?: unknown) => {
      if (!last || last.failed.length === 0) return last
      const key = last.idempotencyKey
      return settle(
        await runAction(input, { target: failedTarget(last), ...(key === undefined ? {} : { idempotencyKey: key }) }),
      )
    },
    [last, runAction, settle],
  )

  return { ...state, run, retryFailed, failed: last?.failed ?? [] }
}
