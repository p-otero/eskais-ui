import { FieldKind } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import type { FieldCheck } from "../forms/field-checks.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { AnyResource, FieldDef, Option, ResolvedField } from "../resource/resource-types.ts"
import { schemaFields } from "../resource/resource-schema.ts"

type Values = Record<string, unknown>

/**
 * What an action's input field shows that its schema can't say, keyed by the input's path: a label, a masked input
 * (`as: FieldKind.password`), options loaded from the server, a field only in the form (`transient`) and a rule over
 * the form (`validate`).
 */
export type ActionFieldDef = Pick<
  FieldDef<Values>,
  "label" | "placeholder" | "as" | "options" | "valueLabels" | "values" | "hidden" | "readOnly" | "colSpan"
> & {
  description?: Text
  multiple?: boolean
  /** Only in the form, never sent: a repeated password. The input schema never sees it. */
  transient?: boolean
  /** A rule over the whole form, on submit and when the field loses focus: `validate: matches("password")`. */
  validate?: FieldCheck
}

export type ActionFields = Readonly<Record<string, ActionFieldDef>>

type FieldSource = {
  readonly locale: Locale | undefined
  readonly options: {
    readonly input?: unknown
    readonly fields?: ActionFields | undefined
    readonly resource?: AnyResource | undefined
  }
}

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

function optionsOf(
  def: ActionFieldDef,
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

function kindOf(def: ActionFieldDef, base: ResolvedField<Values>) {
  if (def.as !== undefined) return def.as
  if (def.values) return def.values.list.length <= 4 ? FieldKind.radio : FieldKind.select
  if (def.options !== undefined && base.kind === FieldKind.text) return FieldKind.select
  return base.kind
}

function merged(def: ActionFieldDef, base: ResolvedField<Values>, locale: Locale | undefined): ResolvedField<Values> {
  const options = optionsOf(def, base, locale)
  const description = resolveText(def.description, locale) ?? base.description
  const placeholder = resolveText(def.placeholder, locale)
  const { readOnly, hidden } = def
  return {
    ...base,
    label: resolveText(def.label, locale) ?? base.label,
    kind: kindOf(def, base),
    multiple: def.multiple ?? base.multiple,
    colSpan: def.colSpan ?? base.colSpan,
    ...(readOnly === undefined ? {} : { readOnly: isFunction(readOnly) ? readOnly : readOnly ? always : never }),
    ...(hidden === undefined ? {} : { hidden: isFunction(hidden) ? hidden : hidden ? always : never }),
    ...(description === undefined ? {} : { description }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(options === undefined ? {} : { options }),
    ...(def.transient === true ? { transient: true } : {}),
    ...(def.validate ? { validate: def.validate } : {}),
  }
}

/**
 * An action's form fields: its input schema's, with its resource's labels, and its `fields` over them. A declared key
 * the schema lacks (a `transient` repeat of a password) goes right after the declared key before it.
 */
export function actionFields(action: FieldSource): ResolvedField<Values>[] {
  const { locale, options } = action
  const resource = options.resource?.in(locale)
  const fromSchema = schemaFields(options.input, options.resource?.options.introspect).map((field) => ({
    ...field,
    label: resource?.fieldLabel(field.key) ?? field.label,
  }))
  const declared = Object.entries(options.fields ?? {})
  const fields = [...fromSchema]
  let previous: string | undefined
  for (const [key, def] of declared) {
    const at = fields.findIndex((field) => field.key === key)
    if (at === -1) {
      const after = previous === undefined ? -1 : fields.findIndex((field) => field.key === previous)
      const made = merged(def, blank(key), locale)
      if (after === -1) fields.push(made)
      else fields.splice(after + 1, 0, made)
    } else fields[at] = merged(def, fields[at]!, locale)
    previous = key
  }
  return fields
}
