import { readable } from "../core/readable.ts"
import { isBoolean, isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { localeOr } from "../i18n/app-locale.ts"
import { isMessageRef, lookup, resolveText, type Locale, type MessageValues, type Text } from "../i18n/locale.ts"
import type { AnyResource } from "./resource-types.ts"

export type ResourceTexts = {
  readonly locale: Locale | undefined
  text(value: Text | undefined): string | undefined
  /** A message takes `values` besides its own. */
  filled(text: Text | undefined, values: MessageValues): string | undefined
  own(path: string, values?: MessageValues): string | undefined
  field(path: string): string | undefined
  /** After the resource's own `fields.<path>`: the schema's `title`, then the shared `fields.<path>`. */
  shared(path: string, title: string | undefined): string | undefined
  /** `shared`, then the path itself. */
  fallback(path: string, title: string | undefined): string
  related(resource: AnyResource): AnyResource
  valueLabel(field: string, labels: Readonly<Record<string, Text>> | undefined): (value: string) => string | undefined
}

/** A record's plain fields, as a message's values. */
export function plainValues(record: unknown): MessageValues {
  if (!isRecord(record)) return {}
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => isString(value) || isNumber(value) || isBoolean(value)),
  )
}

export function resourceTexts(key: string, locale: Locale | undefined): ResourceTexts {
  const own = (path: string, values?: MessageValues) => lookup(locale, `resources.${key}.${path}`, values)
  const text = (value: Text | undefined) => resolveText(value, locale)
  const common = (path: string) => lookup(locale, `fields.${path}`)
  return {
    locale,
    text,
    filled(value, values) {
      if (value === undefined || isString(value) || isFunction(value)) return text(value)
      if (!isMessageRef(value)) return undefined
      return localeOr(locale).t(value.key, { ...values, ...value.values })
    },
    own,
    field: (path) => own(`fields.${path}`) ?? own(`fields.${path}.label`),
    shared: (path, title) => title ?? common(path),
    fallback: (path, title) => title ?? common(path) ?? readable(path),
    related: (resource) => resource.in(locale),
    valueLabel: (field, labels) => (value) => text(labels?.[value]) ?? own(`values.${field}.${value}`),
  }
}
