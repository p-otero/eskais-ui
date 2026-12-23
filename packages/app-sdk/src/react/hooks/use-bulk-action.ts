"use client"

import { reasonOf } from "../../core/decision.ts"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

import type { Action } from "../../action/action.ts"
import { actionTargetOf, type ActionOn } from "../../action/action-on.ts"
import type { ActionResult } from "../../action/action-result.ts"
import type { BulkResult } from "../../action/bulk.ts"
import { createBulkActionBinding, type BulkActionBindingInputs, type BulkSelection } from "../bulk-action-controller.ts"
import { useDataLayer } from "../data-layer.tsx"
import type { ActionState, InputArgs } from "./use-action.ts"
import { TargetKind } from "../../core/constants.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

const noTarget = { kind: TargetKind.none } as const

export type { BulkSelection }

export type UseBulkActionOptions = { selection?: BulkSelection | undefined }

export type BulkActionState<T, E extends string | number = never, I = unknown> = Omit<
  ActionState<BulkResult<T>, I, E>,
  "run" | "props"
> & {
  /**
   * Runs it on `on`, rows or `view.selection.on(rows)`; the rows that failed stay selected, the others leave the
   * selection. Never rejects.
   */
  run(on: ActionOn<T>, ...input: InputArgs<I>): Promise<ActionResult<BulkResult<T>, E>>
  /** Runs it on the failed rows only, each with its own idempotency key; with none, runs nothing. Never rejects. */
  retryFailed(...input: InputArgs<I>): Promise<ActionResult<BulkResult<T>, E>>
  failed: BulkResult<T>["failed"]
}

export function useBulkAction<T, I, E extends string | number = never>(
  action: Action<T, I, BulkResult<T>, E>,
  options: UseBulkActionOptions = {},
): BulkActionState<T, E, I> {
  const layer = useDataLayer()
  const labels = actionLabelsOf(layer.locale)
  const client = useQueryClient()
  const { selection } = options
  const [binding] = useState(() =>
    createBulkActionBinding(action, {
      client,
      selection,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
      autoStart: false,
    }),
  )
  const inputs: BulkActionBindingInputs<T, I, E> = {
    source: action,
    selection,
    session: layer.session,
    errors: layer.errors,
    locale: layer.locale,
    labels,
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
      labels,
      audit: layer.audit,
    })
  }, [binding, action, layer.session, layer.errors, layer.locale, labels, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const run = useCallback(
    (on: ActionOn<T>, ...[input]: InputArgs<I>) => binding.runWith(actionTargetOf(on), input, selection),
    [binding, selection],
  )
  const retryFailed = useCallback(
    (...[input]: InputArgs<I>) => binding.retryFailedWith(input, selection),
    [binding, selection],
  )
  return {
    ...snapshot,
    reason: reasonOf(snapshot.decision),
    visible: action.visibleFor(noTarget, { session: layer.session }),
    run,
    retryFailed,
    reset: binding.controller.reset,
  }
}
