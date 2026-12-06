import { lookup, resolveText, type Locale, type MessageValues, type Text } from "../i18n/locale.ts"
import type { AnyResource } from "./resource-types.ts"

export type ResourceTexts = {
  readonly locale: Locale | undefined
  text(value: Text | undefined): string | undefined
  own(path: string, values?: MessageValues): string | undefined
  field(path: string): string | undefined
  related(resource: AnyResource): AnyResource
  valueLabel(field: string, labels: Readonly<Record<string, Text>> | undefined): (value: string) => string | undefined
}

export function resourceTexts(key: string, locale: Locale | undefined): ResourceTexts {
  const own = (path: string, values?: MessageValues) => lookup(locale, `resources.${key}.${path}`, values)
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
