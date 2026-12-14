"use client"

import {
  checkField,
  currencyOf,
  FieldKind,
  numberStep,
  shownField,
  valueAt,
  type DataLabels,
  type Option,
  type ResolvedField,
  type Session,
} from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { cloneElement, type FocusEvent, type ReactElement } from "react"
import { useWatch } from "react-hook-form"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { FieldSet } from "@/components/ui/field"
import { FormField, useFormInstance } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NumberInput, NumberInputControl, NumberInputGroup, NumberInputUnit } from "@/components/ui/number-input"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { bindingOf, numberKeypad, renderOwn } from "@/components/ui/resource-field-binding"
import { kindControl, timeControl } from "@/components/ui/resource-field-controls"
import { dateLabels, embeddedTitles, useCanRead } from "@/components/ui/resource-kit"
import { ResourceLines } from "@/components/ui/resource-lines"
import { RecurrenceControl } from "@/components/ui/resource-recurrence"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { TokenInput, TokenInputEditor } from "@/components/ui/token-input"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { useKeptAmounts } from "@/components/ui/use-resource-amounts"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

type Values = Readonly<Record<string, unknown>>

type FieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** The record under the form's values, for an amount whose currency isn't a field of it; `row` by default. */
  record?: unknown
  disabled?: boolean
  /** Where a nested field's values start: the key of the object field it's in. */
  path?: string
}

const checkType = "check"

const fullRowKinds: ReadonlySet<FieldKind> = new Set([
  FieldKind.textarea,
  FieldKind.markdown,
  FieldKind.tags,
  FieldKind.file,
  FieldKind.image,
])

type BlurProps = { onBlur?: (event: FocusEvent) => void }

// Workaround: methods, so a resolved field's `hidden` and `readOnly` over its row type fit.
type FieldRules = {
  hidden(values: Values, context?: RuleContext): boolean
  readOnly(row: unknown, context?: RuleContext): boolean
}

type RuleContext = { row: unknown; values: unknown; session: Session | undefined }

const over = (values: Values, record: unknown) => (isRecord(record) ? { ...record, ...values } : values)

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
      const asked = { row: context.row, values, session }
      const { currency } = field
      return {
        hidden: rules.hidden(values, asked),
        readOnly: rules.readOnly(context.row, asked),
        currency: typeof currency === "function" ? currencyIn(field, values, all, context) : currency,
      }
    },
  })
}

function currencyIn<T>(field: ResolvedField<T>, values: Values, all: Values, context: FieldContext<T>) {
  const record = over(all, context.record ?? context.row)
  return currencyOf(field, context.path === undefined ? record : values, record)
}

function useBlurCheck<T>(field: ResolvedField<T>, context: FieldContext<T>) {
  const form = useFormInstance()
  const { locale, session } = useDataLayer()
  if (!field.validate) return undefined
  return () => {
    const message = checkField(field, form.getValues(), locale, { row: context.row, session })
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

function currencySymbol(currency: string, locale: string) {
  const parts = new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(1)
  const at = parts.findIndex((part) => part.type === "currency")
  return { text: parts[at]?.value ?? currency, beforeAmount: at < parts.findIndex((part) => part.type === "integer") }
}

function controlFor<T>(
  field: ResolvedField<T>,
  readOnly: boolean,
  labels: DataLabels,
  options: readonly Option[],
  localeCode: string,
  row?: T,
  currency?: string,
): ReactElement<BlurProps> {
  const placeholder = field.placeholder
  const symbol = field.kind === FieldKind.currency ? currencySymbol(currency ?? "EUR", localeCode) : undefined
  switch (field.kind) {
    case FieldKind.textarea:
    case FieldKind.markdown:
      return <Textarea readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.email:
      return <Input type="email" autoComplete="email" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.password:
      return <Input type="password" readOnly={readOnly} placeholder={placeholder} />
    case FieldKind.number:
    case FieldKind.currency: {
      const shown = shownField({ ...field, currency })
      return (
        <NumberInput min={shown.min} max={shown.max} step={numberStep(shown)} snap={false} readOnly={readOnly}>
          <NumberInputGroup>
            {symbol?.beforeAmount === true ? (
              <NumberInputUnit className="ps-control-x pe-0">{symbol.text}</NumberInputUnit>
            ) : null}
            <NumberInputControl
              placeholder={placeholder}
              inputMode={numberKeypad(shown)}
              className={cn("pe-control-x text-start", symbol?.beforeAmount === true ? "ps-inline" : "ps-control-x")}
            />
            {symbol?.beforeAmount === false ? <NumberInputUnit>{symbol.text}</NumberInputUnit> : null}
          </NumberInputGroup>
        </NumberInput>
      )
    }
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

function ResourceField<T>({ field, context }: { field: ResolvedField<T>; context: FieldContext<T> }) {
  const canRead = useCanRead()
  const { labels, localeCode } = useDataLayer()
  const { options } = useFieldOptions(field.options)
  const onBlur = useBlurCheck(field, context)
  const rules = useFieldRules(field, context)
  if (rules.hidden) return null
  const unreadable =
    field.relation !== undefined && field.kind === FieldKind.resource && !canRead(field.relation.target())
  const readOnly = rules.readOnly || context.disabled === true || unreadable
  const render = field.render
  const span = field.colSpan === 2 || fullRowKinds.has(field.kind) ? "col-span-full" : undefined
  if (field.kind === FieldKind.object)
    return (
      <FieldSet legend={field.label} description={field.description} className="col-span-full grid gap-group">
        {(field.fields ?? []).map((child) => (
          <ResourceField
            key={child.key}
            field={{
              ...child,
              key: `${field.key}.${child.key}`,
              ...(child.altField === undefined ? {} : { altField: `${field.key}.${child.altField}` }),
            }}
            context={{ row: undefined, record: context.record ?? context.row, disabled: readOnly, path: field.key }}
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
        record={context.record ?? context.row}
      />
    )
  if (field.kind === FieldKind.recurrence && !render)
    return (
      <FormField
        name={field.key}
        label={field.label}
        description={field.description}
        className="col-span-full"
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
      {...bindingOf(field, rules.currency)}
    >
      {withBlur(controlFor(field, readOnly, labels, options, localeCode, context.row, rules.currency), onBlur)}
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
  useKeptAmounts(fields, context.record ?? context.row)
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
