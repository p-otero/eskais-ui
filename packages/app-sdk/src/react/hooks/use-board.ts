"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { ActionTargetKind, Operation } from "../../core/constants.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRefusal, unavailableError, type Allowed } from "../../core/refusal.ts"
import type { Board, BoardColumn } from "../../board/board.ts"
import { listAll } from "../../resource/list-all.ts"
import { sessionScope } from "../../session/scope.ts"
import type { View } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"
import { runAction } from "./use-action.ts"
import { useView } from "./use-view.ts"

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
  /** More cards matched than the board's `max`. */
  truncated: boolean
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** `board.checkMove` with the session and the cards on the board. */
  checkMove(row: T, to: string): Allowed
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `AppActionRefusedError` before anything changes.
   */
  move(row: T, to: string): Promise<unknown>
}

type BoardPage<T> = { items: T[]; truncated: boolean }

const noRows: readonly never[] = []

/**
 * A board's cards, read whole (up to its `max`) under the view's filters and search and grouped by column; cached
 * under the resource's key, so a save, a live event or `invalidateResource` reloads it.
 */
export function useBoard<T, Id, F>(
  source: Board<T, F, Id>,
  read: UseBoardOptions<T, F, Id> = {},
): BoardState<T, F, Id> {
  const layer = useDataLayer()
  const { session, errors, labels } = layer
  const board = useMemo(() => source.in(layer.i18n), [source, layer.i18n])
  const { view, state } = useView(board.resource, read.view, board.options.view)
  const client = useQueryClient()
  const filter = board.resource.filterOf({ ...view.filter(), ...read.filter })
  const search = state.search === "" ? undefined : state.search
  const result = useQuery({
    queryKey: [...board.resource.queryKey, "board", board.id, filter, search, board.max, sessionScope(session)],
    queryFn: async ({ signal }): Promise<BoardPage<T>> => {
      const all = await errors.run(
        (context) =>
          listAll(board.resource, context, { filter, ...(search === undefined ? {} : { search }), max: board.max }),
        { operation: Operation.query, signal, session },
      )
      return { items: all.rows, truncated: all.truncated }
    },
    retry: false,
    staleTime: board.resource.staleTime,
    enabled: read.enabled !== false,
  })
  const rows = result.data?.items ?? noRows
  const lists = useMemo(() => board.group(rows), [board, rows])
  const checkMove = (row: T, to: string) => board.checkMove(row, to, { session, notAllowed: labels.notAllowed, rows })
  const { refetch } = result
  return {
    board,
    view,
    columns: board.columns(),
    lists,
    rows,
    truncated: result.data?.truncated ?? false,
    isLoading: result.isPending && read.enabled !== false,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
    checkMove,
    async move(row, to) {
      const allowed = checkMove(row, to)
      if (isRefusal(allowed)) throw unavailableError(board.move.id, allowed.reason, labels.refusal)
      return runAction(client, board.move, { kind: ActionTargetKind.row, row }, { to }, { session, errors })
    },
  }
}
