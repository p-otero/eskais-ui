import { readable } from "../core/readable.ts"
import { isBoolean, isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { fieldsEn } from "../i18n/catalog-en-parts.ts"
import { localeOr, ownLookup } from "../i18n/current-locale.ts"
import {
  isMessageRef,
  lookup,
  messageText,
  resolveText,
  type Locale,
  type MessageValues,
  type Text,
} from "../i18n/locale.ts"
import type { AnyResource } from "./resource-types.ts"

const english = { fields: fieldsEn }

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
  valueLabel(field: string): (value: string) => string | undefined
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
  const common = (path: string) => ownLookup(english, locale, `fields.${path}`)
  return {
    locale,
    text,
    filled(value, values) {
      if (value === undefined || isString(value) || isFunction(value)) return text(value)
      if (!isMessageRef(value)) return undefined
      return messageText(value, localeOr(locale), values)
    },
    own,
    field: (path) => own(`fields.${path}`) ?? own(`fields.${path}.label`),
    shared: (path, title) => title ?? common(path),
    fallback: (path, title) => title ?? common(path) ?? readable(path),
    related: (resource) => resource.in(locale),
    valueLabel: (field) => (value) => own(`values.${field}.${value}`),
  }
}
