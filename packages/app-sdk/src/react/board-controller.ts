import {
  hashKey,
  notifyManager,
  QueryObserver,
  type DefaultedQueryObserverOptions,
  type QueryClient,
  type QueryKey,
  type QueryObserverResult,
} from "@tanstack/query-core"

import type { Audit } from "../audit/audit.ts"
import type { Board, BoardColumn } from "../board/board.ts"
import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { TargetKind, Operation } from "../core/constants.ts"
import type { ActionLabels } from "../core/data-labels.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { type Decision, isAllowed, unavailableError } from "../core/decision.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { actionLabelsOf } from "../i18n/labels.ts"
import type { Locale } from "../i18n/locale.ts"
import { pathsOf } from "../resource/column-paths.ts"
import { listAll } from "../resource/list-all.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { defineView, type View } from "../view/view.ts"
import type { WorkflowStep } from "../workflow/workflow-types.ts"
import { attemptAction } from "./action-controller.ts"
import { keptData } from "./kept-data.ts"
import { relationContext } from "./relation-context.ts"

export type BoardMoveRun = {
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** What the column asks for (`move.into`), by field: checked by its schema, and its errors are the failure's `fields`. */
  input?: Readonly<Record<string, unknown>> | undefined
}

export type BoardSnapshot<T, F, Id> = {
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
}

export type BoardControllerActions<T> = {
  refetch: () => void
  /** `board.checkMove` with the cards on the board, for the controller's session or an agent's. */
  checkMove: (row: T, to: string, options?: BoardMoveRun) => Decision
  /** The step a move there takes, for your own markup: `asks` says it needs an input, and `action` is its form's. */
  stepTo: (row: T, to: string, options?: Pick<BoardMoveRun, "session">) => WorkflowStep<T> | undefined
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `ActionRefusedError` before anything changes.
   */
  move: (row: T, to: string, options?: BoardMoveRun) => Promise<unknown>
}

export type BoardControllerOptions<T, F, Id> = {
  client: QueryClient
  /** Its filters and search; a `defineView` with the board's `view` options by default. */
  view?: View<T, F, Id> | undefined
  /** Always applies, under the view's. */
  filter?: Partial<F> | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type BoardController<T, F, Id> = Controller<BoardSnapshot<T, F, Id>, BoardControllerActions<T>> &
  BoardControllerActions<T> & {
    readonly boardId: string
  }

export type BoardBindingInputs<T, F, Id> = {
  source: Board<T, F, Id>
  view: View<T, F, Id>
  filter: Partial<F> | undefined
  enabled: boolean
  session: Session | undefined
  errors: Errors
  locale: Locale
  labels: ActionLabels
  audit: Audit | undefined
}

export type BoardBinding<T, F, Id> = {
  controller: BoardController<T, F, Id>
  snapshotFor: (inputs: BoardBindingInputs<T, F, Id>) => BoardSnapshot<T, F, Id>
  sync: (inputs: BoardBindingInputs<T, F, Id>) => void
  /** Asks for the cards before anything subscribes, unless the client has them or has asked. */
  ask: () => void
}

type BoardPage<T> = { items: T[]; truncated: boolean }
type BuiltBoard<T> = {
  queryHash: string
  options: DefaultedQueryObserverOptions<BoardPage<T>, Error, BoardPage<T>, BoardPage<T>, QueryKey>
}

const noRows: readonly never[] = []

function makeBoardConfig<T, F, Id>(
  client: QueryClient,
  board: Board<T, F, Id>,
  view: View<T, F, Id>,
  fixedFilter: Partial<F> | undefined,
  enabled: boolean,
  session: Session | undefined,
  errors: Errors,
): BuiltBoard<T> {
  const viewState = view.getState()
  const filter = board.resource.filterOf({ ...view.filter(), ...fixedFilter })
  const search = viewState.search === "" ? undefined : viewState.search
  const scope = sessionScope(session)
  const boardKey = [...board.resource.queryKey, "board", board.id]
  const queryKey = [...boardKey, filter, search, board.limit, scope]
  const defaulted = client.defaultQueryOptions<BoardPage<T>, Error, BoardPage<T>, BoardPage<T>, QueryKey>({
    queryKey,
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
              paths: pathsOf(board.cardFields()),
            },
          ),
        { operation: Operation.query, signal, session },
      )
      return { items: all.rows, truncated: all.truncated }
    },
    placeholderData: keptData(boardKey, [scope]),
    retry: false,
    staleTime: board.resource.staleTime,
    enabled,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(queryKey), options: defaulted }
}

function sameBoardSnapshot<T, F, Id>(a: BoardSnapshot<T, F, Id>, b: BoardSnapshot<T, F, Id>): boolean {
  return (
    a.board === b.board &&
    a.view === b.view &&
    Object.is(a.columns, b.columns) &&
    Object.is(a.lists, b.lists) &&
    Object.is(a.rows, b.rows) &&
    a.truncated === b.truncated &&
    a.isLoading === b.isLoading &&
    a.isFetching === b.isFetching &&
    Object.is(a.error, b.error)
  )
}

export function createBoardBinding<T, Id, F>(
  initialSource: Board<T, F, Id>,
  options: BoardControllerOptions<T, F, Id>,
): BoardBinding<T, F, Id> {
  const { client } = options
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let labels = options.labels ?? actionLabelsOf(locale)
  let board = source.in(locale)
  let view = options.view ?? defineView(board.resource, board.options.view)
  const initialViewState = view.getState()
  let fixedFilter = options.filter
  let enabled = options.enabled !== false
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let audit = options.audit

  let current = makeBoardConfig(client, board, view, fixedFilter, enabled, session, errors)
  const observer = new QueryObserver<BoardPage<T>, Error, BoardPage<T>, BoardPage<T>, QueryKey>(client, current.options)

  let lastRawError: unknown = null
  let lastMappedError: ServiceError | undefined
  function mapError(raw: unknown): ServiceError | undefined {
    if (raw === null || raw === undefined) {
      lastRawError = null
      lastMappedError = undefined
      return undefined
    }
    if (raw === lastRawError) return lastMappedError
    lastRawError = raw
    lastMappedError = toServiceError(raw)
    return lastMappedError
  }

  let columnsBoard: Board<T, F, Id> | undefined
  let cachedColumns: readonly BoardColumn[] | undefined
  function columnsOf(targetBoard: Board<T, F, Id>): readonly BoardColumn[] {
    if (cachedColumns !== undefined && columnsBoard === targetBoard) return cachedColumns
    columnsBoard = targetBoard
    cachedColumns = targetBoard.columns()
    return cachedColumns
  }

  let listsBoard: Board<T, F, Id> | undefined
  let listsRows: readonly T[] | undefined
  let cachedLists: Readonly<Record<string, readonly T[]>> | undefined
  function listsOf(targetBoard: Board<T, F, Id>, rows: readonly T[]): Readonly<Record<string, readonly T[]>> {
    if (cachedLists !== undefined && listsBoard === targetBoard && listsRows === rows) return cachedLists
    listsBoard = targetBoard
    listsRows = rows
    cachedLists = targetBoard.group(rows)
    return cachedLists
  }

  function buildSnapshot(
    targetBoard: Board<T, F, Id>,
    targetView: View<T, F, Id>,
    targetEnabled: boolean,
    result: QueryObserverResult<BoardPage<T>, Error>,
  ): BoardSnapshot<T, F, Id> {
    const rows = result.data?.items ?? noRows
    return {
      board: targetBoard,
      view: targetView,
      columns: columnsOf(targetBoard),
      lists: listsOf(targetBoard, rows),
      rows,
      truncated: result.data?.truncated ?? false,
      isLoading: result.isPending && targetEnabled,
      isFetching: result.isFetching,
      error: mapError(result.error),
    }
  }

  let ctrlCtx: ControllerContext | undefined
  let stopView: (() => void) | undefined

  function refreshQueryOptions(): void {
    current = makeBoardConfig(client, board, view, fixedFilter, enabled, session, errors)
    observer.setOptions(current.options)
  }

  function syncViewSubscription(): void {
    stopView?.()
    stopView = undefined
    if (ctrlCtx === undefined || !ctrlCtx.isActive()) return
    stopView = view.subscribe(() => {
      refreshQueryOptions()
      ctrlCtx?.notify()
    })
  }

  const stepTo = (row: T, to: string, stepOptions: Pick<BoardMoveRun, "session"> = {}): WorkflowStep<T> | undefined =>
    board.workflow.stepTo(row, to, {
      session: stepOptions.session ?? session,
      notAllowed: labels.notAllowed,
    })

  const base = defineController<BoardSnapshot<T, F, Id>, BoardControllerActions<T>>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)

      ctx.isBusy(
        () => observer.getCurrentResult().isFetching,
        () => observer.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stopQuery = observer.subscribe(batched)
        observer.updateResult()
        syncViewSubscription()
        return () => {
          stopQuery()
          stopView?.()
          stopView = undefined
        }
      })

      ctx.onReset(() => {
        view.setState(initialViewState)
        refreshQueryOptions()
      })

      const currentRows = (): readonly T[] =>
        (ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)).data?.items ??
        noRows

      const refetch = (): void => {
        if (!ctx.isDisposed()) void observer.refetch()
      }

      const checkMove = (row: T, to: string, moveOptions: BoardMoveRun = {}): Decision =>
        board.checkMove(row, to, {
          session: moveOptions.session ?? session,
          notAllowed: labels.notAllowed,
          rows: currentRows(),
        })

      const move = (row: T, to: string, moveOptions: BoardMoveRun = {}): Promise<unknown> => {
        const allowed = checkMove(row, to, moveOptions)
        if (!isAllowed(allowed)) return Promise.reject(unavailableError(board.move.id, allowed.reason, labels.refusal))
        return ctx.track(
          attemptAction(
            client,
            board.move,
            { kind: TargetKind.row, row },
            { ...moveOptions.input, to },
            {
              session: moveOptions.session ?? session,
              errors,
              audit,
            },
          ),
        )
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(board, view, enabled, result)
        },
        readServer: () => buildSnapshot(board, view, enabled, observer.getOptimisticResult(current.options)),
        actions: { refetch, checkMove, stepTo, move },
      }
    },
    { autoStart: options.autoStart, equal: sameBoardSnapshot, scope: options.scope, name: "board" },
  )

  function sync(inputs: BoardBindingInputs<T, F, Id>): void {
    const relocalize = inputs.source !== source || inputs.locale !== locale
    const nextBoard = relocalize ? inputs.source.in(inputs.locale) : board
    const next = makeBoardConfig(
      client,
      nextBoard,
      inputs.view,
      inputs.filter,
      inputs.enabled,
      inputs.session,
      inputs.errors,
    )
    const viewChanged = inputs.view !== view
    const unchanged =
      !relocalize &&
      !viewChanged &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.labels === labels &&
      inputs.audit === audit &&
      next.queryHash === current.queryHash
    if (unchanged) return

    source = inputs.source
    locale = inputs.locale
    board = nextBoard
    view = inputs.view
    fixedFilter = inputs.filter
    enabled = inputs.enabled
    session = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    audit = inputs.audit
    current = next
    if (viewChanged) syncViewSubscription()
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function ask(): void {
    // Spec: the observer already made the query, so one nobody asked for is there with no answer yet.
    const known = client.getQueryState(current.options.queryKey)
    if (enabled && (known === undefined || (known.dataUpdatedAt === 0 && known.errorUpdatedAt === 0)))
      void client.prefetchQuery(current.options)
  }

  function snapshotFor(inputs: BoardBindingInputs<T, F, Id>): BoardSnapshot<T, F, Id> {
    const relocalize = inputs.source !== source || inputs.locale !== locale
    const nextBoard = relocalize ? inputs.source.in(inputs.locale) : board
    const next = makeBoardConfig(
      client,
      nextBoard,
      inputs.view,
      inputs.filter,
      inputs.enabled,
      inputs.session,
      inputs.errors,
    )
    const matchesCommitted =
      !relocalize &&
      inputs.view === view &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(nextBoard, inputs.view, inputs.enabled, observer.getOptimisticResult(next.options))
  }

  const controller: BoardController<T, F, Id> = {
    ...base,
    refetch: base.actions.refetch,
    checkMove: base.actions.checkMove,
    stepTo: base.actions.stepTo,
    move: base.actions.move,
    get boardId() {
      return board.id
    },
  }

  return { controller, snapshotFor, sync, ask }
}

/**
 * Headless controller for a `Board` built on `defineController`: loads all matching cards (up to `limit`) under the
 * view's filters and search, groups them by column, checks WIP limits and workflow transitions, and runs optimistic
 * card moves with rollback, `settled()` and `reset()`, with no React dependency. `useBoard` is a thin React binding
 * over the same controller.
 */
export function createBoard<T, Id, F>(
  source: Board<T, F, Id>,
  options: BoardControllerOptions<T, F, Id>,
): BoardController<T, F, Id> {
  return createBoardBinding(source, options).controller
}
