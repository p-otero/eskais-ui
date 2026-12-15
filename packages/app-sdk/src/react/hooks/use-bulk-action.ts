"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action, ActionTarget } from "../../action/action.ts"
import type { BulkResult } from "../../action/bulk.ts"
import { createBulkActionBinding, type BulkActionBindingInputs, type BulkSelection } from "../bulk-action-controller.ts"
import { useDataLayer } from "../data-layer.tsx"
import type { ActionState } from "./use-action.ts"

export type { BulkSelection }

export type UseBulkActionOptions = { selection?: BulkSelection | undefined }

export type BulkActionState<T> = Omit<ActionState<BulkResult<T>>, "run"> & {
  /** Runs it on `target`; the rows that failed stay selected, the others leave the selection. */
  run(target: ActionTarget<T>, input?: unknown): Promise<BulkResult<T> | undefined>
  /** Runs it on the failed rows only, each with its own idempotency key. */
  retryFailed(input?: unknown): Promise<BulkResult<T> | undefined>
  failed: BulkResult<T>["failed"]
}

export function useBulkAction<T, I>(
  action: Action<T, I, BulkResult<T>>,
  options: UseBulkActionOptions = {},
): BulkActionState<T> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const { selection } = options
  const [binding] = useState(() =>
    createBulkActionBinding(action, {
      client,
      selection,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: BulkActionBindingInputs<T, I> = {
    source: action,
    selection,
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
      source: action,
      selection: undefined,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels: layer.labels,
      approvals: layer.approvals,
      audit: layer.audit,
    })
  }, [binding, action, layer.session, layer.errors, layer.locale, layer.labels, layer.approvals, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const run = useCallback(
    (target: ActionTarget<T>, input?: unknown) => binding.runWith(target, input, selection),
    [binding, selection],
  )
  const retryFailed = useCallback((input?: unknown) => binding.retryFailedWith(input, selection), [binding, selection])
  return {
    ...snapshot,
    run,
    retryFailed,
    reset: binding.controller.reset,
  }
}
