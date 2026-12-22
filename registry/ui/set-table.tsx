"use client"

import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { Fragment, useId, type ComponentProps, type ReactNode } from "react"
import { CheckIcon, MinusIcon, PlusIcon, RotateCcwIcon, TrashIcon, UndoIcon } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { fieldSurfaceClassName } from "@/components/ui/field"
import {
  cellKey,
  formatCell,
  hasPrevious,
  placeOf,
  type SetTableColumn,
  type SetTableSet,
  type SetTableValues,
} from "@/components/ui/set-table-model"
import { setTable } from "@/components/ui/set-table-primitive"
import type { SetTableView } from "@/components/ui/set-table-state"
import { setTableRemoval } from "@/components/ui/set-table-removal-primitive"
import {
  SetTableChangeReason,
  type SetTableChangeDetails,
  type SetTableOptions,
  type SetTableRowName,
  type SetTableText,
} from "@/components/ui/set-table-types"
import { ControlTooltip } from "@/components/ui/tooltip"
import { useTypingLocale } from "@/lib/locale"
import { cn, cnState } from "@/lib/utils"

const { Row, Offer, Cell, Step } = createParts(setTable, {
  root: "div",
  row: "tr",
  offer: "tr",
  cell: "input",
  step: "button",
})
const { Root: RemovalRoot } = createParts(setTableRemoval, { root: "span" })

type SetTableProps = Omit<PartProps<"div">, "children" | "onChange"> &
  Pick<SetTableOptions, "kinds" | "createSet"> & {
    /** Names the table, like the exercise. */
    label: string
    sets: readonly SetTableSet[]
    columns: readonly SetTableColumn[]
    onSetsChange: NonNullable<SetTableOptions["onSetsChange"]>
    createSet: NonNullable<SetTableOptions["createSet"]>
    /** For reading and writing numbers; the page's language by default. */
    locale?: string
    text: SetTableText
  }

function FullRowCell({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <td colSpan={columns} className="py-inline">
      {children}
    </td>
  )
}

function StepButton({ direction, label }: { direction: "increase" | "decrease"; label: string }) {
  return (
    <ControlTooltip label={label} iconOnly>
      <Step
        value={direction}
        aria-label={label}
        className={cnState(
          // oxlint-disable-next-line shadcn/require-static-classes -- the Button's own variants, on a step
          buttonVariants({ variant: "secondary", size: "icon" }),
          "touch-manipulation pointer-coarse:size-(--control-height-touch)",
        )}
      >
        {direction === "increase" ? <PlusIcon /> : <MinusIcon />}
      </Step>
    </ControlTooltip>
  )
}

type Names = { row: string; cell: (column: SetTableColumn) => string }

function CellContent({
  set,
  column,
  name,
  locale,
  withPrevious,
  text,
}: {
  set: SetTableSet
  column: SetTableColumn
  name: string
  locale: string
  withPrevious: boolean
  text: SetTableText
}) {
  const previousId = useId()
  const previous = formatCell(set.previous?.[column.id], column, locale)
  return (
    <>
      <Cell
        value={cellKey(set.id, column.id)}
        set={set.id}
        column={column.id}
        type="text"
        inputMode={column.inputMode ?? "decimal"}
        autoComplete="off"
        enterKeyHint="done"
        aria-label={name}
        aria-describedby={previous === "" ? undefined : previousId}
        className={cn(
          fieldSurfaceClassName,
          // oxlint-disable-next-line shadcn/no-arbitrary-values -- keeps the row's tools in view under the cell being typed in
          "h-control-lg w-full min-w-0 scroll-mb-[calc(2*var(--control-height-touch))] rounded-control px-px text-center text-entry font-medium tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring data-active:border-input-strong pointer-coarse:h-(--control-height-touch)",
        )}
      />
      {withPrevious ? (
        <span id={previousId} className="block min-h-lh truncate text-center text-caption text-muted-foreground">
          {previous === "" ? null : (
            <>
              <span aria-hidden="true">{previous}</span>
              <span className="sr-only">
                {text.previous(column.unit === undefined ? previous : `${previous} ${column.unit}`)}
              </span>
            </>
          )}
        </span>
      ) : null}
    </>
  )
}

function Tools({
  set,
  view,
  names,
  text,
  items,
  onRemove,
  onRepeat,
}: {
  set: SetTableSet
  view: SetTableView
  names: Names
  text: SetTableText
  items: readonly { value: string; label: string }[]
  onRemove: (set: unknown, event?: Event) => unknown
  onRepeat: (set: string, event: Event) => unknown
}) {
  const column = view.columns.find((candidate) => candidate.id === view.active?.column) ?? view.columns[0]
  if (!column) return null
  const cell = names.cell(column)
  return (
    <tr data-slot="set-table-tools">
      <FullRowCell columns={view.columns.length + 2}>
        <span className="flex items-center justify-between gap-items">
          <span className="flex shrink-0 items-center gap-inline">
            <StepButton direction="decrease" label={text.decrease(cell)} />
            <StepButton direction="increase" label={text.increase(cell)} />
          </span>
          <span className="flex min-w-0 items-center gap-inline">
            {hasPrevious(set, view.columns) ? (
              <Button
                variant="outline"
                className="min-w-0 shrink px-inset-item pointer-coarse:h-(--control-height-touch)"
                onClick={(event) => {
                  onRepeat(set.id, event.nativeEvent)
                }}
              >
                <RotateCcwIcon className="rtl:-scale-x-100" />
                <span className="truncate">{text.repeat}</span>
              </Button>
            ) : null}
            <RemovalRoot
              aria-label={text.removeConfirm}
              data-agent-confirm={text.removeConfirm}
              items={items}
              onRemove={onRemove}
              className="inline-flex shrink-0"
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label={text.remove(names.row)}
                className="pointer-coarse:size-(--control-height-touch)"
                onClick={(event) => {
                  onRemove(set.id, event.nativeEvent)
                }}
              >
                <TrashIcon />
              </Button>
            </RemovalRoot>
          </span>
        </span>
      </FullRowCell>
    </tr>
  )
}

function RemovedOffer({
  id,
  columns,
  message,
  text,
  onUndo,
}: {
  id: string
  columns: number
  message: string
  text: SetTableText
  onUndo: (event: Event) => void
}) {
  return (
    <Offer value={id}>
      <FullRowCell columns={columns}>
        <span className="flex items-center justify-between gap-items rounded-control bg-muted ps-control-x text-body-sm">
          <span className="min-w-0 truncate">{message}</span>
          <Button
            variant="ghost"
            className="pointer-coarse:h-(--control-height-touch)"
            onClick={(event) => {
              onUndo(event.nativeEvent)
            }}
          >
            <UndoIcon className="rtl:-scale-x-100" />
            {text.undo}
          </Button>
        </span>
      </FullRowCell>
    </Offer>
  )
}

function TableHead({ columns, text }: { columns: readonly SetTableColumn[]; text: SetTableText }) {
  const headClassName = "pb-inline text-center align-bottom text-caption font-medium text-muted-foreground"
  return (
    <thead>
      <tr>
        <th scope="col" className={cn(headClassName, "w-14 truncate text-start")}>
          {text.set}
        </th>
        {columns.map((column) => (
          <th key={column.id} scope="col" className={cn(headClassName, "px-px")}>
            <span className="block truncate">{column.label}</span>
            {column.unit === undefined ? null : <span className="block truncate font-normal">{column.unit}</span>}
          </th>
        ))}
        <th scope="col" className={cn(headClassName, "w-13")}>
          <span className="sr-only">{text.done}</span>
        </th>
      </tr>
    </thead>
  )
}

/**
 * Sets of numbers, one row each: type or step a cell, fill a row with last time's values, tick it done, add and remove.
 * Controlled: `onSetsChange` always gets the whole new list. A typed number stays in the table until the edit ends.
 */
function SetTable({
  label,
  sets,
  columns,
  onSetsChange,
  createSet,
  kinds,
  locale: ownLocale,
  text,
  className,
  ...props
}: SetTableProps) {
  const locale = useTypingLocale(ownLocale)
  const handle = usePrimitive(setTable, { sets, columns, onSetsChange, createSet, kinds, locale, text })
  const { api } = handle
  const rowNames = (list: readonly SetTableSet[], index: number): Names => {
    const kind = list[index]?.kind
    const row = text.row({
      id: list[index]?.id ?? "",
      number: index + 1,
      kind: kind === undefined ? undefined : kinds?.[kind],
    })
    return { row, cell: (column) => text.cell(row, column.label) }
  }

  const body = (view: SetTableView) => {
    const items = view.sets.map((set, index) => ({ value: set.id, label: rowNames(view.sets, index).row }))
    const withPrevious = view.sets.some((set) => hasPrevious(set, view.columns))
    const offerAt = view.removed ? placeOf(view.sets, view.removed) : -1
    const { removed } = view
    const removedNames = removed
      ? rowNames([...view.sets.slice(0, removed.index), removed.set], Math.min(removed.index, view.sets.length))
      : undefined
    const offer =
      removed && removedNames ? (
        <RemovedOffer
          key={`removed:${removed.set.id}`}
          id={removed.set.id}
          columns={view.columns.length + 2}
          message={text.removed(removedNames.row)}
          text={text}
          onUndo={(event) => {
            api.undo(event)
          }}
        />
      ) : null
    return (
      <>
        <table className="w-full table-fixed border-separate border-spacing-x-1 border-spacing-y-0">
          <TableHead columns={view.columns} text={text} />
          <tbody>
            {view.sets.map((set, index) => {
              const names = rowNames(view.sets, index)
              const kind = set.kind === undefined ? undefined : kinds?.[set.kind]
              return (
                <Fragment key={set.id}>
                  {offerAt === index ? offer : null}
                  <Row value={set.id} className="group/set-row">
                    <th scope="row" className="pt-inline text-start align-top font-normal">
                      <span className="flex min-h-control-lg flex-col justify-center pointer-coarse:min-h-(--control-height-touch)">
                        <span className="sr-only">{names.row}</span>
                        <span aria-hidden="true" className="text-body font-medium tabular-nums">
                          {index + 1}
                        </span>
                        {kind === undefined ? null : (
                          <span aria-hidden="true" className="text-caption wrap-anywhere text-muted-foreground">
                            {kind}
                          </span>
                        )}
                      </span>
                    </th>
                    {view.columns.map((column) => (
                      <td key={column.id} className="pt-inline align-top">
                        <CellContent
                          set={set}
                          column={column}
                          name={names.cell(column)}
                          locale={view.locale}
                          withPrevious={withPrevious}
                          text={text}
                        />
                      </td>
                    ))}
                    <td className="pt-inline align-top">
                      <Checkbox
                        checked={set.done}
                        aria-label={text.complete(names.row)}
                        className="mx-auto flex size-control-lg rounded-control pointer-coarse:size-(--control-height-touch) [&_svg]:size-5"
                        onCheckedChange={(checked, details) => {
                          if (!api.complete(set.id, checked === true, details.event)) details.cancel()
                        }}
                      >
                        <CheckboxIndicator>
                          <CheckIcon className="size-5" strokeWidth={3} />
                        </CheckboxIndicator>
                      </Checkbox>
                    </td>
                  </Row>
                  {view.current === set.id ? (
                    <Tools
                      set={set}
                      view={view}
                      names={names}
                      text={text}
                      items={items}
                      onRemove={(target, event) => api.remove(target, event)}
                      onRepeat={(target, event) => api.repeat(target, event)}
                    />
                  ) : null}
                </Fragment>
              )
            })}
            {offerAt === view.sets.length ? offer : null}
          </tbody>
        </table>
        <Button
          variant="outline"
          className="w-full pointer-coarse:h-(--control-height-touch)"
          onClick={(event) => {
            api.add(event.nativeEvent)
          }}
        >
          <PlusIcon />
          {text.add}
        </Button>
      </>
    )
  }

  const rootProps: ComponentProps<"div"> = { "aria-label": label, className: cn("flex flex-col gap-items", className) }
  return usePart(handle, "root", {}, { ...props, ...rootProps, children: body }, "div")
}

export { SetTable, SetTableChangeReason }
export type {
  SetTableChangeDetails,
  SetTableColumn,
  SetTableProps,
  SetTableRowName,
  SetTableSet,
  SetTableText,
  SetTableValues,
}
