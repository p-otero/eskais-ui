import { isFunction, isRecord, isString } from "../core/guards.ts"
import { checkMessage, formatMessage, type MessageValues } from "./format.ts"
import type { Messages, MessagesInput, StrictMessages } from "./messages.ts"
import type { AnyResource } from "../resource/resource-types.ts"

export type { MessageValues }

/** The key itself when no catalog has it. */
export type Translate = (key: string, values?: MessageValues) => string

export type Locale = {
  readonly code: string
  readonly t: Translate
  readonly has: (key: string) => boolean
  /** The ICU message `t` formats for `key`, as written; `undefined` when no catalog has it. */
  readonly source?: ((key: string) => string | undefined) | undefined
  /** `UTC` when left out. */
  readonly timeZone?: string | undefined
  /** The ISO 4217 code money shows in when a column or a call names none: `USD`. */
  readonly currency?: string | undefined
}

export type Catalog = { readonly [key: string]: string | Catalog }

function flatten(catalog: unknown, prefix: string, into: Map<string, string>) {
  if (!isRecord(catalog)) return into
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix === "" ? key : `${prefix}.${key}`
    if (isString(value)) into.set(path, value)
    else flatten(value, path, into)
  }
  return into
}

export function flattenCatalog(catalog: Catalog, prefix = ""): Record<string, string> {
  return Object.fromEntries(flatten(catalog, prefix, new Map()))
}

function isLocale(value: unknown): value is Locale {
  return isRecord(value) && isString(value.code) && isFunction(value.t) && isFunction(value.has)
}

export type LocaleOptions = {
  /** Where a key `messages` leaves out comes from. */
  base?: Locale | Catalog
  messages?: MessagesInput
  /** `UTC` when neither this nor `base` has one. */
  timeZone?: string
  /** The ISO 4217 code money shows in (`ColumnKind.currency`, `useFormat().currency`); `base`'s when left out. */
  currency?: string
}

type Where = { timeZone?: string | undefined; currency?: string | undefined }

function createLocale(code: string, messages: unknown, from: Locale | Catalog | undefined, where: Where): Locale {
  const own = flatten(messages, "", new Map())
  for (const message of own.values()) checkMessage(message)
  const base = from === undefined ? undefined : isLocale(from) ? from : createLocale(code, from, undefined, where)
  const timeZone = where.timeZone ?? base?.timeZone
  const currency = where.currency ?? base?.currency
  const has = (key: string) => own.has(key) || base?.has(key) === true
  const source = (key: string): string | undefined => own.get(key) ?? base?.source?.(key)
  const t: Translate = (key, values) => {
    const message = own.get(key)
    if (message !== undefined) return formatMessage(message, values, code, timeZone)
    return base ? base.t(key, values) : key
  }
  return Object.freeze({
    code,
    t,
    has,
    source,
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(currency === undefined ? {} : { currency }),
  })
}

function defineLocaleLoose(code: string, options: LocaleOptions = {}): Locale {
  return createLocale(code, options.messages, options.base, options)
}

function defineLocaleStrict<const Resources extends readonly AnyResource[]>(
  code: string,
  options: {
    resources: Resources
    messages: StrictMessages<Resources>
    base?: Locale | Catalog
    timeZone?: string
    currency?: string
  },
): Locale {
  return createLocale(code, options.messages, options.base, options)
}

/**
 * `messages` override `base` key by key and are checked here; an invalid one throws. `defineLocale.strict` requires
 * every key by type: each message, and each name, field and enum value of its `resources`.
 */
export const defineLocale = Object.assign(defineLocaleLoose, { strict: defineLocaleStrict })

export type { Messages, MessagesInput, StrictMessages }
