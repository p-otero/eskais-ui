"use client"

import {
  FieldKind,
  LinesLayout,
  linesTotal,
  type LinesLabels,
  type LinesTotal,
  type ResolvedField,
} from "@eskais/app-sdk"
import { useDataLayer, useFormat } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { useFormState } from "react-hook-form"

import { Button } from "@/components/ui/button"
import { FormField, useFormFieldArray, useFormWatch } from "@/components/ui/form"
import { errorAt, errorText, useFormContext } from "@/components/ui/form-context"
import { Input } from "@/components/ui/input"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { resourceLines, type ResourceLinesHandle } from "@/components/ui/resource-lines-primitive"
import { Select } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { narrowQuery, useMediaQuery } from "@/components/ui/use-media-query"
import { isRecord, stringOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: LinesRoot } = createParts(resourceLines, { root: "div" })

type Line = Record<string, unknown>
type Column = ResolvedField<Line>

const MoveDirection = { up: "up", down: "down" } as const
type MoveDirection = (typeof MoveDirection)[keyof typeof MoveDirection]

type ResourceLinesProps = {
  /** The lines' path in the form's values: `lines`. */
  name: string
  label: string
  description?: string
  /** One per column: the fields of the resource's `FieldKind.rows` field. */
  fields: readonly Column[]
  readOnly?: boolean
  /** A running total under the lines, formatted in the `DataLayer`'s language. */
  total?: LinesTotal
  /** A new line's values. Empty by default. */
  newLine?: () => Line
  /**
   * `LinesLayout.table` by default, and `groups` on a narrow screen: each line as a group named "Line 1" with labelled
   * fields. Given, it stays at every width.
   */
  layout?: LinesLayout
  /** This form's own words over the catalog's: `add` ("Add line"), `remove`, `line`, `total`. */
  labels?: Partial<LinesLabels>
  /** A cell's own control, inside its `FormField`, like a `NativeSelect` that reads "Name (SKU)"; `undefined` keeps the default. */
  control?: (column: Column, line: number) => ReactElement | undefined
  className?: string
}

const focusable = 'input:not([type="hidden"]), select, textarea, [role="combobox"]'

const isAmount = (column: Column) => column.kind === FieldKind.number || column.kind === FieldKind.currency

function cellControl(column: Column, readOnly: boolean): ReactElement {
  if (isAmount(column))
    return (
      <NumberInput min={column.min} max={column.max} readOnly={readOnly}>
        <NumberInputGroup>
          <NumberInputControl className="w-0 text-end" />
        </NumberInputGroup>
      </NumberInput>
    )
  const target = column.kind === FieldKind.resource ? column.resource?.() : undefined
  if (target) return <ResourceCombobox resource={target} disabled={readOnly} />
  if (column.kind === FieldKind.select || column.kind === FieldKind.radio)
    return <Select size="sm" options={Array.isArray(column.options) ? column.options : []} disabled={readOnly} />
  return <Input readOnly={readOnly} />
}

// Workaround: react-hook-form gives a field that registers without a value its default; a line added where one was
// removed would show the removed line's values, so each new line holds an empty value for every column.
function emptyLine(columns: readonly Column[]): Line {
  return Object.fromEntries(
    columns.map((column): [string, unknown] => {
      if (column.kind === FieldKind.switch || column.kind === FieldKind.checkbox) return [column.key, false]
      if (column.multiple || column.kind === FieldKind.tags) return [column.key, []]
      if (column.kind === FieldKind.text || column.kind === FieldKind.textarea || column.kind === FieldKind.email)
        return [column.key, ""]
      return [column.key, null]
    }),
  )
}

function picked(columns: readonly Column[], values: unknown): Line {
  if (!isRecord(values)) return {}
  return Object.fromEntries(
    columns.flatMap((column) => (column.key in values ? [[column.key, values[column.key]]] : [])),
  )
}

function lineSummary(columns: readonly Column[], line: unknown) {
  if (!isRecord(line)) return ""
  return columns
    .flatMap((column) => {
      const value = line[column.key]
      return value === undefined || value === null || value === "" ? [] : [`${column.label}: ${stringOf(value)}`]
    })
    .join(", ")
}

type LineButtonsProps = {
  index: number
  count: number
  readOnly: boolean
  text: LinesLabels
  onMove: (index: number, direction: MoveDirection) => void
  onRemove: (index: number) => void
}

function LineButtons({ index, count, readOnly, text, onMove, onRemove }: LineButtonsProps) {
  return (
    <div className="flex items-center gap-inline">
      <Button
        variant="ghost"
        size="icon"
        data-move={MoveDirection.up}
        aria-label={text.moveUp(index + 1)}
        disabled={readOnly || index === 0}
        onClick={() => {
          onMove(index, MoveDirection.up)
        }}
      >
        <ArrowUpIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        data-move={MoveDirection.down}
        aria-label={text.moveDown(index + 1)}
        disabled={readOnly || index === count - 1}
        onClick={() => {
          onMove(index, MoveDirection.down)
        }}
      >
        <ArrowDownIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={text.remove(index + 1)}
        disabled={readOnly}
        onClick={() => {
          onRemove(index)
        }}
      >
        <Trash2Icon />
      </Button>
    </div>
  )
}

/**
 * A record's lines edited and saved with its form: add, remove and move them by buttons named by the line's number,
 * a running total, each line's errors on its cell. Add focuses the new line and Remove gives the focus back to Add.
 * Agents use the lines' group: `add(values)`, `remove(line)`, `moveUp(line)`, `moveDown(line)`, refused with why.
 */
function ResourceLines({
  name,
  label,
  description,
  fields: columns,
  readOnly = false,
  total,
  newLine,
  layout: givenLayout,
  labels: ownLabels,
  control,
  className,
}: ResourceLinesProps) {
  const { labels } = useDataLayer()
  const text: LinesLabels = { ...labels.lines, ...ownLabels }
  const fmt = useFormat()
  const form = useFormContext("ResourceLines")
  const { errors } = useFormState({ control: form.form.control, name })
  const lines = useFormFieldArray(name, { keyName: "fieldKey" })
  const watched: unknown = useFormWatch(name)
  const values: unknown[] = Array.isArray(watched) ? watched : []
  const [announcement, setAnnouncement] = useState("")
  const body = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const labelId = useId()
  const descriptionId = useId()
  const shown = columns.filter((column) => !column.hidden({}))
  const count = lines.fields.length
  const narrow = useMediaQuery(narrowQuery)
  const layout = givenLayout ?? (narrow ? LinesLayout.groups : LinesLayout.table)
  const grouped = layout === LinesLayout.groups

  const listError = errorAt(errors, name)
  const ownError = listError && typeof listError.message === "string" ? listError : errorAt(errors, `${name}.root`)
  const listMessage = ownError ? errorText(ownError, name, label, form.messages) : undefined

  const indexOf = (line: string) => {
    const number = Number(line)
    return Number.isInteger(number) && number >= 1 && number <= count ? number - 1 : undefined
  }

  const lineElement = (index: number) => body.current?.querySelector(`[data-line="${String(index + 1)}"]`)

  const focusMove = (index: number, direction: MoveDirection) => {
    const row = lineElement(index)
    const wanted = row?.querySelector<HTMLButtonElement>(`[data-move="${direction}"]:not(:disabled)`)
    const other = row?.querySelector<HTMLButtonElement>("[data-move]:not(:disabled)")
    ;(wanted ?? other)?.focus()
  }

  const move = (index: number, direction: MoveDirection, focus: boolean) => {
    const to = direction === MoveDirection.up ? index - 1 : index + 1
    flushSync(() => {
      lines.move(index, to)
    })
    setAnnouncement(text.moved(index + 1, to + 1))
    if (focus) focusMove(to, direction)
  }

  const append = (given: Line | undefined, focus: boolean) => {
    flushSync(() => {
      lines.append({ ...emptyLine(columns), ...newLine?.(), ...given })
    })
    if (focus) lineElement(count)?.querySelector<HTMLElement>(focusable)?.focus()
  }

  const remove = (index: number, focus: boolean) => {
    flushSync(() => {
      lines.remove(index)
    })
    if (focus) addButton.current?.focus()
  }

  const handle: ResourceLinesHandle = {
    refusal: labels.refusal,
    entries: () =>
      lines.fields.map((_field, index) => {
        const summary = lineSummary(shown, values[index])
        return {
          value: String(index + 1),
          label: summary === "" ? text.line(index + 1) : `${text.line(index + 1)}: ${summary}`,
        }
      }),
    add(given) {
      if (readOnly) return text.readOnly
      append(picked(shown, given), false)
      return true
    },
    remove(line) {
      if (readOnly) return text.readOnly
      const index = indexOf(line)
      if (index === undefined) return text.noLine(line)
      remove(index, false)
      return true
    },
    moveUp(line) {
      if (readOnly) return text.readOnly
      const index = indexOf(line)
      if (index === undefined) return text.noLine(line)
      if (index === 0) return text.first(index + 1)
      move(index, MoveDirection.up, false)
      return true
    },
    moveDown(line) {
      if (readOnly) return text.readOnly
      const index = indexOf(line)
      if (index === undefined) return text.noLine(line)
      if (index === count - 1) return text.last(index + 1)
      move(index, MoveDirection.down, false)
      return true
    },
  }

  const sum = total ? linesTotal(values, (line) => (isRecord(line) ? total.amount(line) : 0)) : undefined
  const sumText =
    sum === undefined ? undefined : total?.currency === undefined ? fmt.number(sum) : fmt.currency(sum, total.currency)

  const cell = (column: Column, index: number, fieldLabel: string, hiddenLabel: boolean): ReactNode => (
    <FormField
      name={`${name}.${String(index)}.${column.key}`}
      label={fieldLabel}
      className={hiddenLabel ? "[&>[data-slot=field-label]]:sr-only" : "min-w-0 flex-1"}
    >
      {control?.(column, index + 1) ?? cellControl(column, readOnly || column.readOnly(undefined))}
    </FormField>
  )
  const buttons = (index: number) => (
    <LineButtons
      index={index}
      count={count}
      readOnly={readOnly}
      text={text}
      onMove={(at, direction) => {
        move(at, direction, true)
      }}
      onRemove={(at) => {
        remove(at, true)
      }}
    />
  )

  return (
    <LinesRoot
      handle={handle}
      aria-labelledby={labelId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      data-layout={layout}
      data-invalid={listMessage === undefined ? undefined : ""}
      className={cn("flex min-w-0 flex-col gap-items sm:col-span-2", className)}
    >
      <span id={labelId} className="text-body-sm font-medium">
        {label}
      </span>
      {description === undefined ? null : (
        <span id={descriptionId} className="text-body-sm text-muted-foreground">
          {description}
        </span>
      )}
      <div ref={body} className="flex min-w-0 flex-col gap-items">
        {grouped ? (
          <>
            {count === 0 ? <p className="text-body-sm text-muted-foreground">{text.empty}</p> : null}
            {lines.fields.map((field, index) => (
              <fieldset
                key={field.fieldKey}
                data-slot="resource-lines-line"
                data-line={index + 1}
                className="flex min-w-0 flex-wrap items-end gap-items rounded-control border px-inset-item py-inset-item"
              >
                <legend className="sr-only">{text.line(index + 1)}</legend>
                {shown.map((column) => (
                  <div
                    key={column.key}
                    className={cn("flex min-w-0 flex-1", isAmount(column) ? "basis-28" : "basis-56")}
                  >
                    {cell(column, index, column.label, false)}
                  </div>
                ))}
                <div className="ms-auto">{buttons(index)}</div>
              </fieldset>
            ))}
            {sumText === undefined ? null : (
              <p data-slot="resource-lines-total" className="text-end font-medium tabular-nums">
                {text.total} <output aria-live="polite">{sumText}</output>
              </p>
            )}
          </>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {shown.map((column) => (
                  <TableHead key={column.key} className={cn(isAmount(column) && "text-end")}>
                    {column.label}
                  </TableHead>
                ))}
                <TableHead>
                  <span className="sr-only">{labels.actions}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {count === 0 ? (
                <TableRow>
                  <TableCell colSpan={shown.length + 1} className="text-muted-foreground">
                    {text.empty}
                  </TableCell>
                </TableRow>
              ) : null}
              {lines.fields.map((field, index) => (
                <TableRow key={field.fieldKey} data-slot="resource-lines-line" data-line={index + 1}>
                  {shown.map((column) => (
                    <TableCell
                      key={column.key}
                      className={cn("align-top", isAmount(column) ? "w-32 min-w-28" : "min-w-48")}
                    >
                      {cell(column, index, `${column.label} ${String(index + 1)}`, true)}
                    </TableCell>
                  ))}
                  <TableCell className="align-top">{buttons(index)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            {sumText === undefined ? null : (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={shown.length} className="overflow-visible text-end font-medium">
                    <span className="sticky end-(--item-padding-x) inline-block">
                      {text.total}{" "}
                      <output data-slot="resource-lines-total" aria-live="polite" className="ms-group tabular-nums">
                        {sumText}
                      </output>
                    </span>
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            )}
          </Table>
        )}
      </div>
      {listMessage === undefined ? null : (
        <p role="alert" data-slot="resource-lines-error" className="text-body-sm text-destructive">
          {listMessage}
        </p>
      )}
      <div>
        <Button
          ref={addButton}
          variant="outline"
          size="sm"
          disabled={readOnly}
          onClick={() => {
            append(undefined, true)
          }}
        >
          <PlusIcon />
          {text.add}
        </Button>
      </div>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </LinesRoot>
  )
}

export { ResourceLines }
export type { ResourceLinesProps }
