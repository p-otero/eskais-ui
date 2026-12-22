"use client"

import { currencyOf, type ResolvedField, type Session, type StandardSchema } from "@eskais/app-sdk"
import { leftFieldProblem, RelationKind, valueAt, valuesOver } from "@eskais/app-sdk/blocks"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useWatch } from "react-hook-form"

import { FieldSet } from "@/components/ui/field"
import { FieldControlsGate } from "@/components/ui/field-controls-gate"
import { FieldFormControl, isWide } from "@/components/ui/field-form-control"
import { LinesCell } from "@/components/ui/field-lines-cell"
import { lazyControl } from "@/components/ui/field-parts"
import { useFormInstance } from "@/components/ui/form"
import { loadedControl } from "@/components/ui/use-field-controls"
import { useKeptAmounts } from "@/components/ui/use-resource-amounts"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

type Values = Readonly<Record<string, unknown>>

type FieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** The record under the form's values, for an amount whose currency isn't a field of it; `row` by default. */
  record?: unknown
  /** The related records `record` holds for their currency, the same object until they change. */
  related?: unknown
  disabled?: boolean
  /** What the form checks: what the app's own rules in it say of a field shows as it's left. */
  schema?: StandardSchema
  /** Where a nested field's values start: the key of the object field it's in. */
  path?: string
}

const checkType = "check"

// Workaround: methods, so a resolved field's `hidden` and `readOnly` over its row type fit.
type FieldRules = {
  hidden(values: Values, context?: RuleContext): boolean
  readOnly(row: unknown, context?: RuleContext): boolean
}

type RuleContext = { row: unknown; values: unknown; session: Session | undefined; record?: Values }

// Perf: `compute` re-renders the field only when its `hidden`, `readOnly` or currency changes, not on every keystroke.
function useFieldRules<T>(field: ResolvedField<T>, context: FieldContext<T>) {
  const form = useFormInstance()
  const { session } = useDataLayer()
  const rules: FieldRules = field
  return useWatch({
    control: form.control,
    compute: (all: Values) => {
      const scoped = context.path === undefined ? all : valueAt(all, context.path)
      const values = isRecord(scoped) ? scoped : {}
      const record = valuesOver(all, context.record ?? context.row)
      const asked = { row: context.row, values, session, record: isRecord(record) ? record : {} }
      const { currency } = field
      return {
        hidden: rules.hidden(values, asked),
        readOnly: rules.readOnly(context.row, asked),
        currency: typeof currency === "function" ? currencyIn(field, values, record, context) : currency,
      }
    },
  })
}

function currencyIn<T>(field: ResolvedField<T>, values: Values, record: unknown, context: FieldContext<T>) {
  return currencyOf(field, context.path === undefined ? record : values, record)
}

function useBlurCheck<T>(field: ResolvedField<T>, context: FieldContext<T>) {
  const form = useFormInstance()
  const { locale, session } = useDataLayer()
  const { row, schema } = context
  if (!field.validate && !schema) return undefined
  return () => {
    const message = leftFieldProblem(field, form.getValues(), locale, { row, session, schema })
    if (message !== undefined) form.setError(field.key, { type: checkType, message })
    else if (form.getFieldState(field.key).error?.type === checkType) form.clearErrors(field.key)
  }
}

/** One field as its own control draws it, inside `ResourceFields`, which waits for the controls. */
function ResourceField<T>({ field, context }: { field: ResolvedField<T>; context: FieldContext<T> }) {
  const onLeave = useBlurCheck(field, context)
  const rules = useFieldRules(field, context)
  if (rules.hidden) return null
  const module = loadedControl(field)
  return (
    <FieldFormControl
      field={field}
      module={module}
      row={context.row}
      record={context.record ?? context.row}
      readOnly={rules.readOnly || context.disabled === true}
      currency={rules.currency}
      inLine={false}
      onLeave={onLeave}
      className={field.colSpan === 2 || isWide(module, field) ? "col-span-full" : undefined}
    />
  )
}

// Perf: the lines' cell and control, not `lines({})`, whose call brings what reads related records into every form.
const rowsUi = {
  cell: LinesCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-lines-control")),
  "~kit": true,
} as const

// Spec: `hasMany` comes from App SDK, with nothing to draw it with; its rows are edited as a record's own lines are.
const withRows = <T,>(field: ResolvedField<T>): ResolvedField<T> =>
  field.ui === undefined && field.relation?.kind === RelationKind.hasMany ? { ...field, ui: rowsUi } : field

function ResourceFields<T>({
  fields: given,
  context,
  grid = false,
}: {
  fields: readonly ResolvedField<T>[]
  context: FieldContext<T>
  grid?: boolean
}) {
  const fields = given.map(withRows)
  useKeptAmounts(fields, context.record ?? context.row, context.related)
  const layout = cn("grid gap-group", grid && "sm:grid-cols-2")
  const groups: { name: string | undefined; description: string | undefined; fields: ResolvedField<T>[] }[] = []
  for (const field of fields) {
    const last = groups.at(-1)
    if (last && last.name === field.group) last.fields.push(field)
    else groups.push({ name: field.group, description: field.groupDescription, fields: [field] })
  }
  return (
    <FieldControlsGate fields={fields}>
      <div data-slot="resource-fields" className="flex flex-col gap-group">
        {groups.map((group) =>
          group.name === undefined ? (
            <div key={group.fields[0]?.key} className={layout}>
              {group.fields.map((field) => (
                <ResourceField key={field.key} field={field} context={context} />
              ))}
            </div>
          ) : (
            <FieldSet key={group.name} legend={group.name} description={group.description} className={layout}>
              {group.fields.map((field) => (
                <ResourceField key={field.key} field={field} context={context} />
              ))}
            </FieldSet>
          ),
        )}
      </div>
    </FieldControlsGate>
  )
}

export { ResourceField, ResourceFields }
export type { FieldContext }
