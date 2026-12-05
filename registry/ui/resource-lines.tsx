"use client"

import { FieldKind, linesTotal, type LinesTotal, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer, useFormat } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useId, useRef, useState, type ReactElement } from "react"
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
import { isRecord } from "@/lib/narrow"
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
  className?: string
}

function cellControl(column: Column, readOnly: boolean): ReactElement {
  if (column.kind === FieldKind.number || column.kind === FieldKind.currency)
    return (
      <NumberInput min={column.min} max={column.max} readOnly={readOnly}>
        <NumberInputGroup>
          <NumberInputControl />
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
      return value === undefined || value === null || value === "" ? [] : [`${column.label}: ${String(value)}`]
    })
    .join(", ")
}

/**
 * The lines of a record edited in its form, saved with it: an order's products, quantities and unit costs. Add,
 * remove and move lines up or down with buttons named by the line's number; a running total; each line's errors,
 * from the schema or the server (`lines[2].quantity`), on its cell. Agents use the lines' group: `add(values)`,
 * `remove(line)`, `moveUp(line)` and `moveDown(line)` by the line's number, refused with why.
 */
function ResourceLines({
  name,
  label,
  description,
  fields: columns,
  readOnly = false,
  total,
  newLine,
  className,
}: ResourceLinesProps) {
  const { labels } = useDataLayer()
  const text = labels.lines
  const fmt = useFormat()
  const form = useFormContext("ResourceLines")
  const { errors } = useFormState({ control: form.form.control, name })
  const lines = useFormFieldArray(name, { keyName: "fieldKey" })
  const watched: unknown = useFormWatch(name)
  const values: unknown[] = Array.isArray(watched) ? watched : []
  const [announcement, setAnnouncement] = useState("")
  const body = useRef<HTMLTableSectionElement>(null)
  const labelId = useId()
  const descriptionId = useId()
  const shown = columns.filter((column) => !column.hidden({}))
  const count = lines.fields.length

  const listError = errorAt(errors, name)
  const ownError = listError && typeof listError.message === "string" ? listError : errorAt(errors, `${name}.root`)
  const listMessage = ownError ? errorText(ownError, name, label, form.messages) : undefined

  const indexOf = (line: string) => {
    const number = Number(line)
    return Number.isInteger(number) && number >= 1 && number <= count ? number - 1 : undefined
  }

  const focusMove = (index: number, direction: MoveDirection) => {
    const row = body.current?.querySelector(`[data-line="${String(index + 1)}"]`)
    const wanted = row?.querySelector<HTMLButtonElement>(`[data-move="${direction}"]:not(:disabled)`)
    const other = row?.querySelector<HTMLButtonElement>("[data-move]:not(:disabled)")
    ;(wanted ?? other)?.focus()
  }

  const move = (index: number, direction: MoveDirection, focus: boolean) => {
    const to = direction === MoveDirection.up ? index - 1 : index + 1
    flushSync(() => lines.move(index, to))
    setAnnouncement(text.moved(index + 1, to + 1))
    if (focus) focusMove(to, direction)
  }

  const handle: ResourceLinesHandle = {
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
      lines.append({ ...emptyLine(columns), ...newLine?.(), ...picked(shown, given) })
      return true
    },
    remove(line) {
      if (readOnly) return text.readOnly
      const index = indexOf(line)
      if (index === undefined) return text.noLine(line)
      lines.remove(index)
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

  return (
    <LinesRoot
      handle={handle}
      aria-labelledby={labelId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      data-slot="resource-lines"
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
      <Table>
        <TableHeader>
          <TableRow>
            {shown.map((column) => (
              <TableHead key={column.key}>{column.label}</TableHead>
            ))}
            <TableHead>
              <span className="sr-only">{labels.actions}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={body}>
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
                <TableCell key={column.key} className="align-top">
                  <FormField
                    name={`${name}.${String(index)}.${column.key}`}
                    label={`${column.label} ${String(index + 1)}`}
                    className="[&>[data-slot=field-label]]:sr-only"
                  >
                    {cellControl(column, readOnly || column.readOnly(undefined))}
                  </FormField>
                </TableCell>
              ))}
              <TableCell className="align-top">
                <div className="flex items-center gap-inline">
                  <Button
                    variant="ghost"
                    size="icon"
                    data-move={MoveDirection.up}
                    aria-label={text.moveUp(index + 1)}
                    disabled={readOnly || index === 0}
                    onClick={() => move(index, MoveDirection.up, true)}
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    data-move={MoveDirection.down}
                    aria-label={text.moveDown(index + 1)}
                    disabled={readOnly || index === count - 1}
                    onClick={() => move(index, MoveDirection.down, true)}
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={labels.removeRow(index + 1)}
                    disabled={readOnly}
                    onClick={() => lines.remove(index)}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        {sum === undefined ? null : (
          <TableFooter>
            <TableRow>
              <TableCell colSpan={shown.length} className="text-end font-medium">
                {text.total}
              </TableCell>
              <TableCell data-slot="resource-lines-total" className="font-medium tabular-nums">
                <output aria-live="polite">
                  {total?.currency === undefined ? fmt.number(sum) : fmt.currency(sum, total.currency)}
                </output>
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
      {listMessage === undefined ? null : (
        <p role="alert" data-slot="resource-lines-error" className="text-body-sm text-destructive">
          {listMessage}
        </p>
      )}
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={readOnly}
          onClick={() => lines.append({ ...emptyLine(columns), ...newLine?.() })}
        >
          <PlusIcon />
          {labels.addRow}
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
