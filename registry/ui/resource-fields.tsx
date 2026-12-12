"use client"

import {
  checkField,
  FieldKind,
  RelationKind,
  valueAt,
  type DataLabels,
  type Option,
  type ResolvedField,
  type Session,
} from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { cloneElement, isValidElement, type FocusEvent, type ReactElement, type ReactNode } from "react"
import { useWatch } from "react-hook-form"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { FieldSet } from "@/components/ui/field"
import { FormField, useFormInstance, type FormFieldState } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import {
  choosesNumbers,
  dateLabels,
  kindControl,
  numberChoice,
  timeControl,
} from "@/components/ui/resource-field-controls"
import { useCanRead } from "@/components/ui/resource-kit"
import { ResourceLines } from "@/components/ui/resource-lines"
import { RecurrenceControl } from "@/components/ui/resource-recurrence"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { TokenInput, TokenInputEditor } from "@/components/ui/token-input"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

type Values = Readonly<Record<string, unknown>>

type FieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** @deprecated Fields read the form's values as they change. */
  values?: Partial<T>
  disabled?: boolean
  /** Where a nested field's values start: the key of the object field it's in. */
  path?: string
}

const checkType = "check"

type BlurProps = { onBlur?: (event: FocusEvent) => void }

// Workaround: methods, so a resolved field's `hidden` and `readOnly` over its row type fit.
type FieldRules = {
  hidden(values: Values, context?: RuleContext): boolean
  readOnly(row: unknown, context?: RuleContext): boolean
}

type RuleContext = { row: unknown; values: unknown; session: Session | undefined }

// Perf: `compute` re-renders the field only when its `hidden` or `readOnly` answer changes, not on every keystroke.
function useFieldRules<T>(field: ResolvedField<T>, context: FieldContext<T>) {
  const form = useFormInstance()
  const { session } = useDataLayer()
  const rules: FieldRules = field
  return useWatch({
    control: form.control,
    compute: (all: Values) => {
      const scoped = context.path === undefined ? all : valueAt(all, context.path)
      const values = isRecord(scoped) ? scoped : {}
      const asked = { row: context.row, values, session }
      return { hidden: rules.hidden(values, asked), readOnly: rules.readOnly(context.row, asked) }
    },
  })
}

function useBlurCheck<T>(field: ResolvedField<T>, context: FieldContext<T>) {
  const form = useFormInstance()
  const { i18n, session } = useDataLayer()
  if (!field.validate) return undefined
  return () => {
    const message = checkField(field, form.getValues(), i18n, { row: context.row, session })
    if (message !== undefined) form.setError(field.key, { type: checkType, message })
    else if (form.getFieldState(field.key).error?.type === checkType) form.clearErrors(field.key)
  }
}

function withBlur(control: ReactElement<BlurProps>, onBlur: (() => void) | undefined) {
  if (!onBlur) return control
  const own = control.props.onBlur
  return cloneElement(control, {
    onBlur: (event: FocusEvent) => {
      own?.(event)
      onBlur()
    },
  })
}

function embeddedTitles<T>(field: ResolvedField<T>, row: T | undefined): Record<string, string> | undefined {
  const relation = field.relation
  if (relation === undefined || !isRecord(row)) return undefined
  const target = relation.target()
  const titleOf = (record: unknown) => {
    const title: unknown = isRecord(record) ? target.title(record) : undefined
    return typeof title === "string" && title !== "" ? title : undefined
  }
  const held = row[relation.name]
  if (relation.kind === RelationKind.belongsTo) {
    const id = row[relation.key]
    const title = titleOf(held)
    return id === undefined || id === null || title === undefined ? undefined : { [target.idKey(id)]: title }
  }
  if (relation.kind !== RelationKind.manyToMany || !Array.isArray(held)) return undefined
  const entries = held.flatMap((record: unknown): [string, string][] => {
    const title = titleOf(record)
    return title === undefined ? [] : [[target.idKey(target.idOf(record)), title]]
  })
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

function controlFor<T>(
  field: ResolvedField<T>,
  readOnly: boolean,
  labels: DataLabels,
  options: readonly Option[],
  row?: T,
): ReactElement<BlurProps> {
  const placeholder = field.placeholder
  switch (field.kind) {
    case FieldKind.textarea:
    case FieldKind.markdown:
      return <Textarea readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.email:
      return <Input type="email" autoComplete="email" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.password:
      return <Input type="password" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.number:
    case FieldKind.currency:
      return (
        <NumberInput min={field.min} max={field.max} readOnly={readOnly}>
          <NumberInputGroup>
            <NumberInputControl placeholder={placeholder} />
          </NumberInputGroup>
        </NumberInput>
      )
    case FieldKind.date:
      return <DatePicker readOnly={readOnly} placeholder={placeholder} labels={dateLabels(labels)} />
    case FieldKind.time:
      return timeControl(readOnly)
    case FieldKind.select:
      return (
        <Select
          options={options}
          multiple={field.multiple || undefined}
          placeholder={placeholder}
          disabled={readOnly}
        />
      )
    case FieldKind.radio:
      return (
        <RadioGroup disabled={readOnly} className="flex flex-wrap gap-items">
          {options.map((option) => (
            <Label key={option.value} className="pointer-coarse:min-h-(--control-height-touch)">
              <Radio value={option.value}>
                <RadioIndicator />
              </Radio>
              {option.label}
            </Label>
          ))}
        </RadioGroup>
      )
    case FieldKind.switch:
      return <Switch disabled={readOnly} />
    case FieldKind.checkbox:
      return (
        <Checkbox disabled={readOnly}>
          <CheckboxIndicator />
        </Checkbox>
      )
    case FieldKind.tags:
      return (
        <TokenInput tokenType="label" readOnly={readOnly}>
          <TokenInputEditor placeholder={placeholder} />
        </TokenInput>
      )
    case FieldKind.resource: {
      const target = field.resource?.()
      return target ? (
        <ResourceCombobox
          resource={target}
          create={field.create}
          multiple={field.multiple || undefined}
          valueLabels={embeddedTitles(field, row)}
          placeholder={placeholder}
          disabled={readOnly}
        />
      ) : (
        <Input readOnly={readOnly} placeholder={placeholder} />
      )
    }
    default:
      return <Input readOnly={readOnly} placeholder={placeholder} />
  }
}

function renderOwn<T>(field: ResolvedField<T>, state: FormFieldState): ReactNode {
  const own = field.render?.(state)
  return isValidElement(own) || typeof own === "string" ? own : null
}

function ResourceField<T>({ field, context }: { field: ResolvedField<T>; context: FieldContext<T> }) {
  const canRead = useCanRead()
  const { labels } = useDataLayer()
  const { options } = useFieldOptions(field.options)
  const onBlur = useBlurCheck(field, context)
  const rules = useFieldRules(field, context)
  if (rules.hidden) return null
  const unreadable =
    field.relation !== undefined && field.kind === FieldKind.resource && !canRead(field.relation.target())
  const readOnly = rules.readOnly || context.disabled === true || unreadable
  const render = field.render
  const span = field.colSpan === 2 ? "sm:col-span-2" : undefined
  if (field.kind === FieldKind.object)
    return (
      <FieldSet legend={field.label} description={field.description} className={cn("grid gap-group sm:col-span-2")}>
        {(field.fields ?? []).map((child) => (
          <ResourceField
            key={child.key}
            field={{ ...child, key: `${field.key}.${child.key}` }}
            context={{ row: undefined, disabled: readOnly, path: field.key }}
          />
        ))}
      </FieldSet>
    )
  if (field.kind === FieldKind.rows)
    return (
      <ResourceLines
        name={field.key}
        label={field.label}
        description={field.description}
        fields={field.fields ?? []}
        readOnly={readOnly}
        total={field.total}
        layout={field.layout}
      />
    )
  if (field.kind === FieldKind.recurrence && !render)
    return (
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className={cn("sm:col-span-2", span)}
        render={(state) => <RecurrenceControl field={field} state={state} readOnly={readOnly} />}
      />
    )
  const own = render ? undefined : kindControl(field, readOnly)
  if (own)
    return (
      <FormField name={field.key} label={field.label} description={field.description} className={span} render={own} />
    )
  if (render)
    return (
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className={span}
        render={(state) => renderOwn(field, state)}
      />
    )
  return (
    <FormField
      name={field.key}
      label={field.label}
      description={field.description}
      className={span}
      {...(choosesNumbers(field) ? { bind: numberChoice } : {})}
    >
      {withBlur(controlFor(field, readOnly, labels, options, context.row), onBlur)}
    </FormField>
  )
}

function ResourceFields<T>({
  fields,
  context,
  grid = false,
}: {
  fields: readonly ResolvedField<T>[]
  context: FieldContext<T>
  grid?: boolean
}) {
  const layout = cn("grid gap-group", grid && "sm:grid-cols-2")
  const groups: { name: string | undefined; description: string | undefined; fields: ResolvedField<T>[] }[] = []
  for (const field of fields) {
    const last = groups.at(-1)
    if (last && last.name === field.group) last.fields.push(field)
    else groups.push({ name: field.group, description: field.groupDescription, fields: [field] })
  }
  return (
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
  )
}

export { ResourceField, ResourceFields }
export type { FieldContext }
