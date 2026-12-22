"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { failedError, formErrorTexts, RefusalSubject, refuseUnknown } from "@eskais/app-sdk/blocks"
import { boardLabelsOf, paletteLabelsOf } from "@eskais/app-sdk"
import { DecisionKind, RefusalKind, ResourceAction, type BoardLabels, type Decision, type View } from "@eskais/app-sdk"
import { type Board as BoardDefinition } from "@eskais/app-sdk/features"
import { useAgentSession, useLabels } from "@eskais/app-sdk/react"
import { useBoard } from "@eskais/app-sdk/features/react"
import { useResourceLayer } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useCallback, useMemo, useState, type ReactNode } from "react"

import { Board, BoardColumn, BoardItemHandle } from "@/components/ui/board"
import { ErrorState } from "@/components/ui/error-state"
import { Link } from "@/components/ui/link"
import { renderCell } from "@/components/ui/resource-cell"
import {
  BoardMoveMenu,
  BoardQuestionDialog,
  movedInput,
  questionOf,
  questionPreload,
  type BoardQuestion,
} from "@/components/ui/resource-board-move"
import { ResourceBoardCard } from "@/components/ui/resource-board-card"
import { resourceBoard, type ResourceBoardHandle } from "@/components/ui/resource-board-primitive"
import { ResourceBoardTools } from "@/components/ui/resource-board-tools"
import type { ResourceFiltersProps } from "@/components/ui/resource-filters"
import { permitted, useCanRead, useRecordLink } from "@/components/ui/resource-kit"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import { ServerDataTableFilterUi } from "@/components/ui/server-data-table-parts"
import { SkeletonLine } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { useNow } from "@/components/ui/use-now"
import { isOneOf, isRecord } from "@/lib/narrow"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const { Root: AgentRoot } = createParts(resourceBoard, { root: "span" })

const noCards: readonly never[] = []

const tones = ["neutral", "info", "success", "warning", "destructive", "violet"] as const satisfies readonly Tone[]

type ResourceBoardProps<T, F, Id> = {
  board: BoardDefinition<T, F, Id>
  view?: View<T, F, Id>
  /** Always applies, under the view's filters. */
  filter?: Partial<F>
  /** The card's body under its title: the board's `card` fields by default. */
  card?: (row: T) => ReactNode
  /** Opening a card: its record's page through the router by default. */
  onCardOpen?: (row: T) => void
  /** Controls of your own above the columns. */
  toolbar?: ReactNode
  /** The picker of saved views and presets, with "Save view": by default when the view declares `presets`. */
  savedViews?: boolean
  /**
   * The search and the resource's filters above the columns: `ServerDataTableFilterUi.chips`, `search` or `bar`, as a
   * `ResourceTable`'s. Default `ServerDataTableFilterUi.none`.
   */
  filterUi?: ResourceFiltersProps<T, Id, F>["filterUi"]
  /** A menu on each card with the columns it can go to, for whoever doesn't drag. Default false. */
  moveMenu?: boolean
  /** Over the catalog's `board` texts. */
  labels?: Partial<BoardLabels>
  className?: string
}

function ResourceBoardSkeleton({ label }: { label: string }) {
  return (
    <span data-slot="resource-board-skeleton" className="flex w-full flex-col gap-inline">
      <span className="sr-only">{label}</span>
      <SkeletonLine className="text-body" />
      <SkeletonLine className="w-2/3 text-caption" />
    </span>
  )
}

function ColumnTotal({ label, text }: { label: string; text: string }) {
  return (
    <>
      {label}: <span className="font-medium text-foreground tabular-nums">{text}</span>
    </>
  )
}

/**
 * A `defineBoard` as columns of cards, and above them the search, filters and saved views it declares: a card moves by
 * its handle (drag it, or Space and the arrows), saved at once and put back if it fails. A column that asks
 * something first (`move.into`, a transition's `input` or `confirm`) opens its dialog, and closing it moves nothing.
 * Agents get "Tasks cards" with `move` (the answer to what a column asks is its third argument), `open` and `cards`.
 */
function ResourceBoard<T, F, Id>({
  board: given,
  view: viewProp,
  filter,
  card,
  onCardOpen,
  toolbar,
  savedViews,
  filterUi = ServerDataTableFilterUi.none,
  moveMenu = false,
  labels: labelsProp,
  className,
}: ResourceBoardProps<T, F, Id>) {
  const state = useBoard(given, { ...(viewProp ? { view: viewProp } : {}), ...(filter ? { filter } : {}) })
  const { board, lists, rows, columns, view } = state
  const { labels: data, session, localeCode, errors, locale, resource } = useResourceLayer(board.resource)
  const agentSession = useAgentSession()
  const boardLabels = useLabels(boardLabelsOf, board.resource)
  const paletteLabels = useLabels(paletteLabelsOf)
  const labels = useMemo(() => ({ ...boardLabels, ...labelsProp }), [boardLabels, labelsProp])
  const other = resource.label(2)
  const record = useRecordLink(resource)
  const canRead = useCanRead()
  const now = useNow()
  const [question, setQuestion] = useState<BoardQuestion | null>(null)
  const byId = useMemo(() => new Map(rows.map((row) => [resource.idKey(resource.idOf(row)), row])), [rows, resource])
  const value = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(lists).map(([column, cards]) => [
          column,
          cards.map((row) => resource.idKey(resource.idOf(row))),
        ]),
      ),
    [lists, resource],
  )
  const disabledKeys = rows
    .filter((row) => resource.check(ResourceAction.update, row, { session }).kind !== DecisionKind.allowed)
    .map((row) => resource.idKey(resource.idOf(row)))
  const open =
    onCardOpen ??
    (record
      ? (row: T) => {
          record(row).follow()
        }
      : undefined)

  const refuse = (action: string, reason: string) =>
    new ActionRefusedError(
      action,
      { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: reason },
      data.refusal,
    )
  const columnOf = (action: string, raw: unknown) => {
    const text = typeof raw === "string" ? raw.trim() : ""
    const found = columns.find(
      (column) => column.value === text || column.label.toLocaleLowerCase() === text.toLocaleLowerCase(),
    )
    if (!found)
      throw refuse(
        action,
        refuseUnknown(
          RefusalSubject.column,
          text,
          locale,
          columns.map((entry) => entry.label),
        ).reason,
      )
    return found
  }
  const cardOf = (action: string, raw: unknown) => {
    const text = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : ""
    const found =
      byId.get(text) ?? rows.find((row) => resource.title(row).toLocaleLowerCase() === text.toLocaleLowerCase())
    if (found === undefined) throw refuse(action, refuseUnknown(RefusalSubject.record, text, locale).reason)
    return found
  }
  const fail = useCallback(
    (raw: unknown) => {
      const error = errors.classify(raw)
      toast.error(data.failed, { description: `${errors.text(error, locale, data.errors)} ${data.reverted}` })
    },
    [errors, locale, data],
  )
  const failureText = (error: unknown) => {
    const { fields: onFields, root } = formErrorTexts(errors.classify(error), errors, {
      locale,
      fallback: data.errors,
    })
    const named = Object.entries(onFields).map(([key, message]) => `${key}: ${message}`)
    return [...(root === undefined ? [] : [root]), ...named].join("; ")
  }
  const handle: ResourceBoardHandle = {
    refusal: data.refusal,
    checkMove: (raw, column) => {
      const row = cardOf("move", raw)
      const to = columnOf("move", column).value
      const refused = decisionReason(state.checkMove(row, to, { session: agentSession }))
      if (refused !== undefined) return refused
      const step = state.stepTo(row, to, { session: agentSession })
      return step?.destructive === true ? paletteLabels.needsApproval(step.label) : undefined
    },
    async move(raw, column, answer) {
      const row = cardOf("move", raw)
      const to = columnOf("move", column).value
      const step = state.stepTo(row, to, { session: agentSession })
      const input = await movedInput(step, row, answer, { session: agentSession, locale })
      return state
        .move(row, to, { session: agentSession, ...(isRecord(input) ? { input } : {}) })
        .catch((error: unknown) => {
          if (error instanceof ActionRefusedError) throw error
          throw failedError("move", failureText(error), error)
        })
    },
    checkOpen: (raw) => {
      cardOf("open", raw)
      return open ? undefined : data.refusals.noRecordPage
    },
    open: (raw) => open?.(cardOf("open", raw)),
    cards: (column) => {
      const shown = column === undefined || column === null || column === "" ? columns : [columnOf("cards", column)]
      return shown.flatMap((entry) =>
        (lists[entry.value] ?? []).map((row) => ({
          id: resource.idKey(resource.idOf(row)),
          title: resource.title(row),
          column: entry.label,
        })),
      )
    },
    items: () =>
      columns.flatMap((entry) =>
        (lists[entry.value] ?? []).map((row) => ({
          value: resource.idKey(resource.idOf(row)),
          label: `${resource.title(row)} (${entry.label})`,
        })),
      ),
  }

  const preload = questionPreload(Object.values(board.workflow.actions))
  const menuState = moveMenu ? state : undefined

  const look = useCallback(
    (row: T) => {
      const title = resource.title(row)
      const link = onCardOpen ? undefined : record?.(row)
      const fields = permitted(board.cardFields(), session)
      const body = card ? (
        card(row)
      ) : fields.length > 0 ? (
        <dl
          data-slot="resource-board-card-fields"
          className="flex flex-col gap-inline text-caption text-muted-foreground"
        >
          {fields.map((column) => (
            <div key={column.key} className="flex min-w-0 items-center gap-inline">
              <dt className="sr-only">{column.label}</dt>
              <dd className="min-w-0 truncate">
                {renderCell(column, row, {
                  labels: data,
                  reader: { session, locale },
                  locale: localeCode,
                  now,
                  canRead,
                })}
              </dd>
            </div>
          ))}
        </dl>
      ) : null
      return (
        <>
          <BoardItemHandle label={title} />
          <div className="flex min-w-0 flex-1 flex-col gap-inline">
            {link ? (
              <Link
                href={link.href}
                onFollow={link.follow}
                variant="nav"
                className="truncate font-medium text-foreground"
              >
                {title}
              </Link>
            ) : (
              <span className="truncate font-medium">{title}</span>
            )}
            {body}
          </div>
          {menuState ? (
            <BoardMoveMenu
              state={menuState}
              row={row}
              label={labels.moveTo(title)}
              heading={resource.fieldLabel(board.field) ?? board.field}
              move={(target, to) =>
                menuState.move(target, to).catch((error: unknown) => {
                  fail(error)
                  throw error
                })
              }
              ask={setQuestion}
            />
          ) : null}
        </>
      )
    },
    [
      resource,
      onCardOpen,
      record,
      board,
      card,
      data,
      localeCode,
      locale,
      now,
      canRead,
      session,
      menuState,
      labels,
      fail,
      setQuestion,
    ],
  )

  // Perf: the same element per card while one is carried, so an arrow key renders the card that moves and not all of them.
  const cards = new Map(
    rows.map((row) => {
      const id = resource.idKey(resource.idOf(row))
      return [
        id,
        <ResourceBoardCard key={id} id={id} row={row} look={look} preload={preload} content={() => look(row)} />,
      ]
    }),
  )

  return (
    <div data-slot="resource-board" className={cn("flex min-w-0 flex-col gap-group", className)}>
      <ResourceViewAgent view={view} />
      <ResourceBoardTools
        resource={board.resource}
        view={view}
        filterUi={filterUi}
        savedViews={savedViews ?? view.presets.length > 0}
        toolbar={toolbar}
      />
      <AgentRoot handle={handle} aria-label={labels.cards(other)} className="sr-only" />
      {state.truncated ? (
        <output data-slot="resource-board-truncated" className="text-body-sm text-muted-foreground">
          {data.range({ from: 1, to: rows.length }, localeCode)}
        </output>
      ) : null}
      {state.error !== undefined && rows.length === 0 ? (
        <ErrorState
          title={data.errorTitle(other)}
          message={errors.text(errors.classify(state.error), locale, data.errors)}
          onRetry={state.refetch}
          labels={{ retry: data.retry }}
        />
      ) : (
        <Board
          aria-label={labels.name(other)}
          aria-busy={state.isFetching || undefined}
          value={value}
          order={columns.map((column) => column.value)}
          accepts={(key, list) => {
            const row = byId.get(key)
            return (
              row !== undefined &&
              (board.columnOf(row) === list || state.checkMove(row, list).kind === DecisionKind.allowed)
            )
          }}
          disabledKeys={disabledKeys}
          handle
          agentMoves={false}
          itemLabel={(key) => {
            const row = byId.get(key)
            return row === undefined ? undefined : resource.title(row)
          }}
          listLabel={(list) => columns.find((column) => column.value === list)?.label}
          onValueChange={(_lists, details) => {
            const row = byId.get(details.key)
            if (row === undefined || details.from === details.to) return
            const asked = questionOf(state, row, details.to)
            if (asked) setQuestion(asked)
            else state.move(row, details.to).catch(fail)
          }}
        >
          {columns.map((column) => {
            const held = lists[column.value] ?? noCards
            const count = held.length
            const total = board.totalOf(held)
            return (
              <BoardColumn
                key={column.value}
                value={column.value}
                title={column.label}
                headingLevel={2}
                empty={state.isLoading ? <ResourceBoardSkeleton label={data.loading} /> : data.empty(other)}
                {...(column.tone !== undefined && isOneOf(tones, column.tone) ? { tone: column.tone } : {})}
                {...(column.wipLimit === undefined ? {} : { count: labels.wip(count, column.wipLimit) })}
                {...(total && !state.isLoading
                  ? {
                      summary: (
                        <ColumnTotal
                          label={state.truncated ? labels.loadedTotal(total.label) : total.label}
                          text={total.text}
                        />
                      ),
                    }
                  : {})}
                data-full={column.wipLimit !== undefined && count >= column.wipLimit ? "" : undefined}
              >
                {(ids) => ids.map((id) => cards.get(id))}
              </BoardColumn>
            )
          })}
        </Board>
      )}
      {question ? (
        <BoardQuestionDialog
          question={question}
          onClose={() => {
            setQuestion(null)
          }}
        />
      ) : null}
    </div>
  )
}

export { ResourceBoard }
export type { ResourceBoardProps }
