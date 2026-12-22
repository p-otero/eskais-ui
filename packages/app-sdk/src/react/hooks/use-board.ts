"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { Board, BoardColumn } from "../../board/board.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { Decision } from "../../core/decision.ts"
import type { View } from "../../view/view.ts"
import type { WorkflowStep } from "../../workflow/workflow-types.ts"
import { createBoardBinding, type BoardBindingInputs, type BoardMoveRun } from "../board-controller.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useView } from "./use-view.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

export type { BoardMoveRun }

const never = () => () => {}
const inBrowser = () => false
const inServerHtml = () => true

export type UseBoardOptions<T, F, Id> = {
  /** Its filters and search; a `defineView` with the board's `view` options, in the URL, by default. */
  view?: View<T, F, Id>
  /** Always applies, under the view's. */
  filter?: Partial<F>
  enabled?: boolean
}

export type BoardState<T, F, Id> = {
  /** Worded in the layer's language. */
  board: Board<T, F, Id>
  view: View<T, F, Id>
  columns: readonly BoardColumn[]
  /** Each column's cards, in order, the moves in flight already shown. */
  lists: Readonly<Record<string, readonly T[]>>
  rows: readonly T[]
  /** More cards matched than the board's `limit`. */
  truncated: boolean
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** `board.checkMove` with the cards on the board, for the `DataLayer`'s session or an agent's. */
  checkMove(row: T, to: string, options?: BoardMoveRun): Decision
  /** The step a move there takes, for your own markup: `asks` says it needs an input, and `action` is its form's. */
  stepTo(row: T, to: string, options?: Pick<BoardMoveRun, "session">): WorkflowStep<T> | undefined
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `ActionRefusedError` before anything changes.
   */
  move(row: T, to: string, options?: BoardMoveRun): Promise<unknown>
}

/**
 * A board's cards, read whole (up to its `limit`) under the view's filters and search and grouped by column; cached
 * under the resource's key, so a save, a live event or `invalidateResource` reloads it.
 */
export function useBoard<T, Id, F>(
  source: Board<T, F, Id>,
  read: UseBoardOptions<T, F, Id> = {},
): BoardState<T, F, Id> {
  const layer = useDataLayer()
  const labels = actionLabelsOf(layer.locale)
  const board = useMemo(() => source.in(layer.locale), [source, layer.locale])
  const { view } = useView(board.resource, read.view, board.options.view)
  const client = useQueryClient()
  const enabled = read.enabled !== false
  const hydrating = useSyncExternalStore(never, inBrowser, inServerHtml)
  const [binding] = useState(() => {
    const created = createBoardBinding(source, {
      client,
      view,
      filter: read.filter,
      enabled,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
      autoStart: false,
    })
    // Perf: the cards are asked for in the first render, beside whatever the screen loads, not once it's on the page.
    // Spec: not while it takes over the server's HTML, a render React may throw away with its client and try again.
    if (!hydrating) created.ask()
    return created
  })
  const inputs: BoardBindingInputs<T, F, Id> = {
    source,
    view,
    filter: read.filter,
    enabled,
    session: layer.session,
    errors: layer.errors,
    locale: layer.locale,
    labels,
    audit: layer.audit,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      source,
      view,
      filter: read.filter,
      enabled,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      labels,
      audit: layer.audit,
    })
  }, [binding, source, view, read.filter, enabled, layer.session, layer.errors, layer.locale, labels, layer.audit])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    refetch: binding.controller.refetch,
    checkMove: binding.controller.checkMove,
    stepTo: binding.controller.stepTo,
    move: binding.controller.move,
  }
}
