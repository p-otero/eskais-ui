import type { ResolvedColumn, ResolvedField } from "@eskais/app-sdk"
import type { ReactNode } from "react"

import type { CellOptions } from "@/components/ui/field-format"
import type { FilterControl } from "@/lib/filter-schema"
import { LoadStart, lazyModule, type LazyModule } from "@/lib/lazy-module"
import { isRecord } from "@/lib/narrow"

/** The column a cell draws, as the resource resolved it. */
type CellColumn = Omit<ResolvedColumn<unknown>, "cell" | "value" | "display">

/** What a field's cell gets. `value` is never empty: an empty one reads as the column's `empty`. */
type FieldCellProps<V = unknown> = {
  value: V
  row: Readonly<Record<string, unknown>>
  /** The value as text: the choice's label, the field's `display`, a number in the reader's language. */
  text: string
  column: CellColumn
  options: CellOptions
}

/** Draws a field's value in a table, a card or a record's page. */
type FieldCell<V = unknown> = (props: FieldCellProps<V>) => ReactNode

/** The field a control edits, as the resource resolved it. */
type ControlField = Omit<ResolvedField<unknown>, "readOnly" | "hidden" | "render">

/** What a field's control gets, inside its `Field`: the label, the description and the error are drawn around it. */
type FieldControlProps<V = unknown> = {
  value: V | null | undefined
  onChange: (value: V | null | undefined) => void
  /** For a control a person types in: the field was left, so its checks run. */
  onBlur: () => void
  name: string
  required: boolean
  disabled: boolean
  /** Shown and not editable. */
  readOnly: boolean
  field: ControlField
  /** The record the form edits; `undefined` in a create, and for a field inside a group. */
  row: unknown
  /** The saved record the form's values go over, for an amount whose currency is in it and not in the form. */
  record: unknown
  /** The row's, for money. */
  currency: string | undefined
  /** In a line of a table: no unit, and a smaller control. */
  inLine: boolean
}

type FieldControlComponent<V = unknown> = (props: FieldControlProps<V>) => ReactNode

/**
 * How a control sits in its field: `box` under its label, `text` a box whose label can float in it, `checked` before
 * its label, `own` without a field around it, for one that draws its label itself.
 */
const ControlLayout = { box: "box", text: "text", checked: "checked", own: "own" } as const
type ControlLayout = (typeof ControlLayout)[keyof typeof ControlLayout]

/** What an editor opened in place gets, in a table's cell, for a value that is chosen rather than typed. */
type CellEditorProps = {
  field: ControlField
  row: unknown
  value: unknown
  /** The title of a record chosen a moment ago, until the row brings it. */
  shown?: string | undefined
  label: string
  onChoose: (choice: { value: unknown; label?: string | undefined }) => void
  onOpenChange: (open: boolean, details: { reason: string }) => void
}

const CellPressReason = { trigger: "trigger-press" } as const

/** The press that opened the cell, as UI SDK's controllers take it. */
type CellPress = { reason: typeof CellPressReason.trigger; event: Event }

/** An editor for one opening of a cell, and what opens it as a press would, with the focus in it. */
type CellEditorOpening = {
  Editor: (props: CellEditorProps) => ReactNode
  open: (press: CellPress) => void
}

/** A control's module: `export default` the control, and how it sits when it isn't a box. */
type FieldControlModule<V = unknown> = {
  default: FieldControlComponent<V>
  layout?: ControlLayout | ((field: ControlField) => ControlLayout)
  /** Takes the form's full width, always or for some of its fields. */
  wide?: boolean | ((field: ControlField) => boolean)
  /** Opens the control in place in a table's cell. */
  openInCell?: () => CellEditorOpening
}

/** A field's control, loaded with the form that shows it. */
type FieldControl<V = unknown> = LazyModule<FieldControlModule<V>>

// Spec: no "use client" here or in the `field-*` modules, and no hook of React's. A resource's definition is also read
// on the server, where a function of a client module can't be called.
/**
 * A control that loads once, with the first form that shows it: `lazyControl(() => import("./rating-control"))`. The
 * module's default export is the control.
 */
function lazyControl<V>(load: () => Promise<FieldControlModule<V>>): FieldControl<V> {
  return lazyModule(load, { start: LoadStart.used })
}

const isComponent = (value: unknown): value is (props: unknown) => ReactNode =>
  typeof value === "function" || (isRecord(value) && "$$typeof" in value)

const isControl = (value: unknown): value is FieldControl =>
  isRecord(value) && typeof value.load === "function" && typeof value.subscribe === "function"

/** The cell a column's field brought, `undefined` for a column no field declared. */
function cellOf(ui: { readonly cell: unknown } | undefined): FieldCell | undefined {
  return isComponent(ui?.cell) ? ui.cell : undefined
}

const cellEditorClassName = "h-control-sm min-h-0 w-full bg-popover px-inline py-0 text-body"

/** The control a field brought. */
function controlOf(ui: { readonly control: unknown } | undefined): FieldControl | undefined {
  return isControl(ui?.control) ? ui.control : undefined
}

/** The filter control a field brought; without one, its kind of filter has the filter bar's own. */
function filterControlOf(ui: { readonly filter?: unknown } | undefined): FilterControl | undefined {
  return isComponent(ui?.filter) ? ui.filter : undefined
}

export { cellEditorClassName, cellOf, CellPressReason, ControlLayout, controlOf, filterControlOf, lazyControl }
export type {
  CellColumn,
  CellEditorOpening,
  CellEditorProps,
  CellPress,
  ControlField,
  FieldCell,
  FieldCellProps,
  FieldControl,
  FieldControlComponent,
  FieldControlModule,
  FieldControlProps,
}
