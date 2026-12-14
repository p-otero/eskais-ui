"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { ActionTargetKind, Operation } from "../../core/constants.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRefusal, unavailableError, type Allowed } from "../../core/refusal.ts"
import type { Board, BoardColumn } from "../../board/board.ts"
import { listAll } from "../../resource/list-all.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { View } from "../../view/view.ts"
import type { WorkflowStep } from "../../workflow/workflow.ts"
import { useDataLayer } from "../data-layer.tsx"
import { keptData } from "../kept-data.ts"
import { relationContext } from "../relation-context.ts"
import { runAction } from "./use-action.ts"
import { useView } from "./use-view.ts"

export type UseBoardOptions<T, F, Id> = {
  /** Its filters and search; a `defineView` with the board's `view` options, in the URL, by default. */
  view?: View<T, F, Id>
  /** Always applies, under the view's. */
  filter?: Partial<F>
  enabled?: boolean
}

export type BoardMoveRun = {
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** What the column asks for (`move.into`), by field: checked by its schema, and its errors are the failure's `fields`. */
  input?: Readonly<Record<string, unknown>> | undefined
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
  checkMove(row: T, to: string, options?: BoardMoveRun): Allowed
  /** The step a move there takes, for your own markup: `asks` says it needs an input, and `action` is its form's. */
  stepTo(row: T, to: string, options?: Pick<BoardMoveRun, "session">): WorkflowStep<T> | undefined
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `AppActionRefusedError` before anything changes.
   */
  move(row: T, to: string, options?: BoardMoveRun): Promise<unknown>
}

type BoardPage<T> = { items: T[]; truncated: boolean }

const noRows: readonly never[] = []

/**
 * A board's cards, read whole (up to its `limit`) under the view's filters and search and grouped by column; cached
 * under the resource's key, so a save, a live event or `invalidateResource` reloads it.
 */
export function useBoard<T, Id, F>(
  source: Board<T, F, Id>,
  read: UseBoardOptions<T, F, Id> = {},
): BoardState<T, F, Id> {
  const layer = useDataLayer()
  const { session, errors, labels } = layer
  const board = useMemo(() => source.in(layer.locale), [source, layer.locale])
  const { view, state } = useView(board.resource, read.view, board.options.view)
  const client = useQueryClient()
  const filter = board.resource.filterOf({ ...view.filter(), ...read.filter })
  const search = state.search === "" ? undefined : state.search
  const scope = sessionScope(session)
  const boardKey = [...board.resource.queryKey, "board", board.id]
  const result = useQuery({
    queryKey: [...boardKey, filter, search, board.limit, scope],
    queryFn: async ({ signal }): Promise<BoardPage<T>> => {
      const all = await errors.run(
        (context) =>
          listAll(
            board.resource,
            { ...relationContext(client, session), ...context },
            {
              filter,
              ...(search === undefined ? {} : { search }),
              limit: board.limit,
              paths: board.cardFields().map((column) => column.key),
            },
          ),
        { operation: Operation.query, signal, session },
      )
      return { items: all.rows, truncated: all.truncated }
    },
    placeholderData: keptData(boardKey, [scope]),
    retry: false,
    staleTime: board.resource.staleTime,
    enabled: read.enabled !== false,
  })
  const rows = result.data?.items ?? noRows
  const lists = useMemo(() => board.group(rows), [board, rows])
  const checkMove = (row: T, to: string, options: BoardMoveRun = {}) =>
    board.checkMove(row, to, { session: options.session ?? session, notAllowed: labels.notAllowed, rows })
  const { refetch } = result
  const stepTo = (row: T, to: string, options: Pick<BoardMoveRun, "session"> = {}) =>
    board.workflow.stepTo(row, to, { session: options.session ?? session, notAllowed: labels.notAllowed })
  return {
    board,
    view,
    columns: board.columns(),
    lists,
    rows,
    truncated: result.data?.truncated ?? false,
    isLoading: result.isPending && read.enabled !== false,
    isFetching: result.isFetching,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
    checkMove,
    stepTo,
    async move(row, to, options = {}) {
      const allowed = checkMove(row, to, options)
      if (isRefusal(allowed)) throw unavailableError(board.move.id, allowed.reason, labels.refusal)
      return runAction(
        client,
        board.move,
        { kind: ActionTargetKind.row, row },
        { ...options.input, to },
        {
          ...layer,
          session: options.session ?? session,
        },
      )
    },
  }
}
