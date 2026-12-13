"use client"

import {
  AppActionRefusedError,
  failedError,
  refusalReason,
  RefusalSubject,
  refuseUnknown,
  ResourceAction,
  unavailableError,
  type Board as BoardDefinition,
  type BoardLabels,
  type View,
} from "@eskais/app-sdk"
import { useAgentSession, useBoard, useResourceLayer } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, type ReactNode } from "react"

import { Board, BoardColumn, BoardItem, BoardItemHandle } from "@/components/ui/board"
import { ErrorState } from "@/components/ui/error-state"
import { Link } from "@/components/ui/link"
import { renderCell } from "@/components/ui/resource-cell"
import { resourceBoard, type ResourceBoardHandle } from "@/components/ui/resource-board-primitive"
import { ResourceFilters, type ResourceFiltersProps } from "@/components/ui/resource-filters"
import { useCanRead, useRecordLink } from "@/components/ui/resource-kit"
import { ResourceSavedViews } from "@/components/ui/resource-saved-views"
import { ResourceViewAgent } from "@/components/ui/resource-view-agent"
import { SkeletonLine } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { useNow } from "@/components/ui/use-now"
import { isOneOf } from "@/lib/narrow"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const { Root: AgentRoot } = createParts(resourceBoard, { root: "span" })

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
  /** The bar of saved views and presets: `true` (default) the bar, `false` none, or a node of your own in its place. */
  toolbar?: ReactNode
  /** How the search and the filters show, as a `ResourceTable`'s; `ServerDataTableFilterUi.none` hides them. */
  filterUi?: ResourceFiltersProps<T, Id, F>["filterUi"]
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

/**
 * A `defineBoard` as columns of cards under the view's search, filters and saved views, as a `ResourceTable`'s: drag a card by its handle, or press Space on the handle and use the arrows,
 * and the move is saved at once and put back if it fails. Columns that refuse the card (the way there, a full
 * column) are skipped, and cards the session can't update can't be picked up. Agents get "Tasks cards" with `move`,
 * `open` and `cards`, refused with why, and the view's filters and search on "Tasks list".
 */
function ResourceBoard<T, F, Id>({
  board: given,
  view: viewProp,
  filter,
  card,
  onCardOpen,
  toolbar = true,
  filterUi,
  labels: labelsProp,
  className,
}: ResourceBoardProps<T, F, Id>) {
  const state = useBoard(given, { ...(viewProp ? { view: viewProp } : {}), ...(filter ? { filter } : {}) })
  const { board, lists, rows, columns, view } = state
  const { labels: data, session, localeCode, errors, locale, resource } = useResourceLayer(board.resource)
  const agentSession = useAgentSession()
  const labels = { ...data.board, ...labelsProp }
  const other = resource.label(2)
  const record = useRecordLink(resource)
  const canRead = useCanRead()
  const now = useNow()
  const fields = board.cardFields()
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
    .filter((row) => resource.check(ResourceAction.update, row, { session }) !== true)
    .map((row) => resource.idKey(resource.idOf(row)))
  const open =
    onCardOpen ??
    (record
      ? (row: T) => {
          record(row).follow()
        }
      : undefined)

  const refuse = (action: string, reason: string) => unavailableError(action, reason, data.refusal)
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
  const fail = (raw: unknown) => {
    const error = errors.classify(raw)
    toast.error(data.failed, { description: `${errors.text(error, locale, data.errors)} ${data.reverted}` })
  }
  const handle: ResourceBoardHandle = {
    refusal: data.refusal,
    checkMove: (raw, column) =>
      refusalReason(state.checkMove(cardOf("move", raw), columnOf("move", column).value, { session: agentSession })),
    move: (raw, column) =>
      state
        .move(cardOf("move", raw), columnOf("move", column).value, { session: agentSession })
        .catch((error: unknown) => {
          if (error instanceof AppActionRefusedError) throw error
          throw failedError("move", errors.text(errors.classify(error), locale, data.errors), error)
        }),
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

  const body = (row: T) =>
    card ? (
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
              {renderCell(column, row, { labels: data, locale: localeCode, now, canRead })}
            </dd>
          </div>
        ))}
      </dl>
    ) : null

  // Perf: the same element per card while one is carried, so an arrow key renders the card that moves and not all of them.
  const cards = new Map(
    rows.map((row) => {
      const id = resource.idKey(resource.idOf(row))
      const title = resource.title(row)
      const link = onCardOpen ? undefined : record?.(row)
      return [
        id,
        <BoardItem key={id} value={id}>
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
            {body(row)}
          </div>
        </BoardItem>,
      ]
    }),
  )

  return (
    <div data-slot="resource-board" className={cn("flex min-w-0 flex-col gap-group", className)}>
      <ResourceViewAgent view={view} />
      <div data-slot="resource-board-toolbar" className="flex flex-wrap items-center gap-items empty:hidden">
        <ResourceFilters resource={board.resource} view={view} {...(filterUi === undefined ? {} : { filterUi })} />
        {toolbar === true ? (
          <div className="ms-auto flex flex-wrap items-center gap-items empty:hidden">
            <ResourceSavedViews view={view} snapshot={view.getSnapshot()} />
          </div>
        ) : (
          toolbar
        )}
      </div>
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
            return row !== undefined && (board.columnOf(row) === list || state.checkMove(row, list) === true)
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
            state.move(row, details.to).catch(fail)
          }}
        >
          {columns.map((column) => {
            const count = lists[column.value]?.length ?? 0
            return (
              <BoardColumn
                key={column.value}
                value={column.value}
                title={column.label}
                headingLevel={2}
                empty={state.isLoading ? <ResourceBoardSkeleton label={data.loading} /> : data.empty(other)}
                {...(column.tone !== undefined && isOneOf(tones, column.tone) ? { tone: column.tone } : {})}
                {...(column.wipLimit === undefined ? {} : { count: labels.wip(count, column.wipLimit) })}
                data-full={column.wipLimit !== undefined && count >= column.wipLimit ? "" : undefined}
              >
                {(ids) => ids.map((id) => cards.get(id))}
              </BoardColumn>
            )
          })}
        </Board>
      )}
    </div>
  )
}

export { ResourceBoard }
export type { ResourceBoardProps }
