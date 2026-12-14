import { FieldKind, JsonType, type CreateMode } from "../core/constants.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { FieldCheck } from "../forms/field-checks.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { resolveMoney, type Amount, type MoneyDef } from "../money/amount.ts"
import { declaredMoney } from "../resource/resource-relations.ts"
import type { AnyResource, FieldDef, Option, ResolvedField } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import type { ActionDefaults } from "./action-options.ts"
import { fieldReadOnly, hasFewChoices, moneyKind, schemaFields } from "../resource/resource-schema.ts"

type Values = Record<string, unknown>

/**
 * What an action's input field shows that its schema can't say, keyed by the input's path: a label, a masked input
 * (`as: FieldKind.password`), options loaded from the server, a record chosen by name (`resource`), a field only in
 * the form (`transient`) and a rule over the form (`validate`).
 */
export type ActionFieldDef<T = unknown> = Pick<
  FieldDef<Values>,
  "label" | "placeholder" | "as" | "options" | "valueLabels" | "values" | "readOnly" | "colSpan"
> &
  MoneyDef & {
    description?: Text
    /**
     * Left out of the form: always, or as a function of the form's values, the row the action runs on (`undefined` for a
     * global or bulk action) and the session: `hidden: (values, { row }) => row?.paid === true`.
     */
    hidden?: boolean | ((values: Partial<Values>, context: ActionFieldContext<T>) => boolean)
    multiple?: boolean
    /** A record chosen by its name, as a resource's own field: the input gets its id. */
    resource?: () => AnyResource
    /** For `resource`: creates what's typed, from the text or (`CreateMode.form`) in a form. */
    create?: boolean | CreateMode
    /** Only in the form, never sent: a repeated password. The input schema never sees it. */
    transient?: boolean
    /** A rule over the whole form, on submit and when the field loses focus: `validate: matches("password")`. */
    validate?: FieldCheck
  }

export type ActionFields<T = unknown> = Readonly<Record<string, ActionFieldDef<T>>>

/** What an action field's `hidden` is asked besides the form's values. */
export type ActionFieldContext<T> = { row: T | undefined; session: Session | undefined }

type FieldSource<T> = {
  readonly locale: Locale | undefined
  readonly options: {
    readonly input?: unknown
    readonly fields?: ActionFields<T> | undefined
    readonly resource?: AnyResource | undefined
  }
}

const noContext = { row: undefined, session: undefined }

const always = () => true
const never = () => false

function blank(key: string): ResolvedField<Values> {
  return {
    key,
    label: key,
    kind: FieldKind.text,
    required: false,
    multiple: false,
    readOnly: never,
    hidden: never,
    colSpan: 1,
  }
}

function optionsOf<T>(
  def: ActionFieldDef<T>,
  base: ResolvedField<Values>,
  locale: Locale | undefined,
): ResolvedField<Values>["options"] {
  const declared = def.options
  if (isFunction(declared)) return declared
  if (declared) return declared.map((option) => ({ value: option.value, label: resolveText(option.label, locale) }))
  const labels = def.valueLabels
  const label = (value: string, fallback: string) => resolveText(labels?.[value], locale) ?? fallback
  if (def.values) {
    const local = def.values.in(locale)
    return local.list.map((value: string) => ({ value, label: label(value, local.label(value)) }))
  }
  const given = base.options
  if (given === undefined || isFunction(given)) return given
  return given.map((option: Option) => ({ value: option.value, label: label(option.value, option.label) }))
}

function kindOf<T>(def: ActionFieldDef<T>, base: ResolvedField<Values>) {
  if (def.as !== undefined) return def.as
  if (def.resource) return FieldKind.resource
  if (def.values) return hasFewChoices(def.values.list) ? FieldKind.radio : FieldKind.select
  if (def.options !== undefined && base.kind === FieldKind.text) return FieldKind.select
  return moneyKind([def]) ?? base.kind
}

function hiddenOf<T>(hidden: ActionFieldDef<T>["hidden"], context: ActionFieldContext<T>) {
  if (!isFunction(hidden)) return hidden === true ? always : never
  return (values: Partial<Values>) => hidden(values, context)
}

function merged<T>(
  def: ActionFieldDef<T>,
  base: ResolvedField<Values>,
  locale: Locale | undefined,
  context: ActionFieldContext<T>,
): ResolvedField<Values> {
  const options = optionsOf(def, base, locale)
  const description = resolveText(def.description, locale) ?? base.description
  const placeholder = resolveText(def.placeholder, locale)
  const { readOnly, hidden } = def
  const kind = kindOf(def, base)
  const money = amountOn(resolveMoney([def, base], locale?.currency), context.row)
  const { currency: _currency, minorUnits: _minorUnits, ...rest } = base
  return {
    ...rest,
    label: resolveText(def.label, locale) ?? base.label,
    kind,
    ...(kind === FieldKind.currency || money.minorUnits === true ? money : {}),
    multiple: def.multiple ?? base.multiple,
    colSpan: def.colSpan ?? base.colSpan,
    ...(readOnly === undefined ? {} : { readOnly: fieldReadOnly(readOnly) }),
    ...(hidden === undefined ? {} : { hidden: hiddenOf(hidden, context) }),
    ...(description === undefined ? {} : { description }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(options === undefined ? {} : { options }),
    ...(def.resource ? { resource: def.resource } : {}),
    ...(def.create === undefined ? {} : { create: def.create }),
    ...(def.transient === true ? { transient: true } : {}),
    ...(def.validate ? { validate: def.validate } : {}),
  }
}

/** What an action's form opens with, for `context`'s row and session: its `defaults`. */
export function actionDefaults<T>(
  action: { readonly options: { readonly defaults?: ActionDefaults<T> | undefined } },
  context: ActionFieldContext<T> = noContext,
): Readonly<Record<string, unknown>> {
  const { defaults } = action.options
  return (isFunction(defaults) ? defaults(context.row, context.session) : defaults) ?? {}
}

function amountOn(money: Amount, row: unknown): Amount {
  const { currency, minorUnits } = money
  const asked = isFunction(currency)
    ? (values: unknown, record: unknown = values) => {
        const base = isRecord(row) && isRecord(record) ? { ...row, ...record } : record
        return currency(values === record ? base : values, base)
      }
    : currency
  return { ...(asked === undefined ? {} : { currency: asked }), ...(minorUnits === true ? { minorUnits } : {}) }
}

/**
 * An action's form fields: its input schema's, with its resource's labels and amounts (an input
 * `total` is money as the resource's `total` is), and its `fields` over them. A declared key
 * the schema lacks (a `transient` repeat of a password) goes right after the declared key before it. A field's `hidden`
 * is asked with `context`: the row the form acts on and the session.
 */
export function actionFields<T>(
  action: FieldSource<T>,
  context: ActionFieldContext<T> = noContext,
): ResolvedField<Values>[] {
  const { locale, options } = action
  const resource = options.resource?.in(locale)
  const fromSchema = schemaFields(options.input, options.resource?.options.introspect).map((field) => {
    const declaredHere = resource ? declaredMoney(resource.options, field.key) : []
    const kind =
      field.valueType === JsonType.number || field.valueType === JsonType.integer ? moneyKind(declaredHere) : undefined
    return {
      ...field,
      label: resource?.fieldLabel(field.key) ?? field.label,
      ...(kind === undefined ? {} : { kind, ...amountOn(resolveMoney(declaredHere, locale?.currency), context.row) }),
    }
  })
  const declared = Object.entries(options.fields ?? {})
  const fields = [...fromSchema]
  let previous: string | undefined
  for (const [key, def] of declared) {
    const at = fields.findIndex((field) => field.key === key)
    if (at === -1) {
      const after = previous === undefined ? -1 : fields.findIndex((field) => field.key === previous)
      const made = merged(def, blank(key), locale, context)
      if (after === -1) fields.push(made)
      else fields.splice(after + 1, 0, made)
    } else fields[at] = merged(def, fields[at]!, locale, context)
    previous = key
  }
  return fields
}
