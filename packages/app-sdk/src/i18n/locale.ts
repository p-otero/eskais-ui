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
  /** `UTC` when left out. */
  readonly timeZone?: string | undefined
}

const messageRef = Symbol.for("@eskais/app-sdk/message")

/** Resolved with the `DataLayer`'s locale. */
export type MessageRef = { readonly [messageRef]: true; readonly key: string; readonly values?: MessageValues }

/** A function is called at render with the `DataLayer`'s locale. */
export type Text = string | MessageRef | ((t: Translate, locale: Locale | undefined) => string)

export function msg(key: string, values?: MessageValues): MessageRef {
  return Object.freeze({ [messageRef]: true as const, key, ...(values === undefined ? {} : { values }) })
}

export function isMessageRef(value: unknown): value is MessageRef {
  return isRecord(value) && messageRef in value
}

const keyOnly: Translate = (key) => key

/** Without a locale, a message shows its key. */
export function resolveText(text: Text, locale: Locale | undefined): string
export function resolveText(text: Text | undefined, locale: Locale | undefined): string | undefined
export function resolveText(text: Text | undefined, locale: Locale | undefined): string | undefined {
  if (text === undefined || isString(text)) return text
  if (isFunction(text)) return text(locale?.t ?? keyOnly, locale)
  return locale ? locale.t(text.key, text.values) : text.key
}

export type TextRefusal = { allowed: false; reason: Text }

export function refusalIn(
  answer: boolean | TextRefusal | undefined,
  locale: Locale | undefined,
): boolean | { allowed: false; reason: string } | undefined {
  if (answer === undefined || answer === true || answer === false) return answer
  return { allowed: false, reason: resolveText(answer.reason, locale) }
}

/** `undefined` when `locale` lacks the key. */
export function lookup(locale: Locale | undefined, key: string, values?: MessageValues): string | undefined {
  return locale?.has(key) === true ? locale.t(key, values) : undefined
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
}

function createLocale(
  code: string,
  messages: unknown,
  from: Locale | Catalog | undefined,
  zone: string | undefined,
): Locale {
  const own = flatten(messages, "", new Map())
  for (const message of own.values()) checkMessage(message)
  const base = from === undefined ? undefined : isLocale(from) ? from : createLocale(code, from, undefined, zone)
  const timeZone = zone ?? base?.timeZone
  const has = (key: string) => own.has(key) || base?.has(key) === true
  const t: Translate = (key, values) => {
    const message = own.get(key)
    if (message !== undefined) return formatMessage(message, values, code, timeZone)
    return base ? base.t(key, values) : key
  }
  return Object.freeze({ code, t, has, ...(timeZone === undefined ? {} : { timeZone }) })
}

function defineLocaleLoose(code: string, options: LocaleOptions = {}): Locale {
  return createLocale(code, options.messages, options.base, options.timeZone)
}

function defineLocaleStrict<const Resources extends readonly AnyResource[]>(
  code: string,
  options: {
    resources: Resources
    messages: StrictMessages<Resources>
    base?: Locale | Catalog
    timeZone?: string
  },
): Locale {
  return createLocale(code, options.messages, options.base, options.timeZone)
}

/**
 * `messages` override `base` key by key and are checked here; an invalid one throws. `defineLocale.strict` requires
 * every key by type: each message, and each name, field and enum value of its `resources`.
 */
export const defineLocale = Object.assign(defineLocaleLoose, { strict: defineLocaleStrict })

export type { Messages, MessagesInput, StrictMessages }
