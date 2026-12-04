import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { AnyResource } from "./resource-types.ts"

/** How a resource's definition turns into text in one locale: its own strings first, then `resources.<key>.…`. */
export type ResourceTexts = {
  readonly locale: Locale | undefined
  text(value: Text | undefined): string | undefined
  /** `resources.<key>.<path>` in the locale, when it has it. */
  own(path: string): string | undefined
  /**
   * A field's label: `resources.<key>.fields.<path>`, or its `label` when the path holds more (a subdocument's
   * fields, a relation's): `"shipping": { "label": "Envío", "city": "Ciudad" }`.
   */
  field(path: string): string | undefined
  related(resource: AnyResource): AnyResource
  /** A value's label: the definition's, then `resources.<key>.values.<field>.<value>`. */
  valueLabel(field: string, labels: Readonly<Record<string, Text>> | undefined): (value: string) => string | undefined
}

export function resourceTexts(key: string, locale: Locale | undefined): ResourceTexts {
  const own = (path: string) => lookup(locale, `resources.${key}.${path}`)
  const text = (value: Text | undefined) => resolveText(value, locale)
  return {
    locale,
    text,
    own,
    field: (path) => own(`fields.${path}`) ?? own(`fields.${path}.label`),
    related: (resource) => resource.in(locale),
    valueLabel: (field, labels) => (value) => text(labels?.[value]) ?? own(`values.${field}.${value}`),
  }
}
