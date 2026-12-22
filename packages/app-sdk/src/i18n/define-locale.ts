import { isFunction, isRecord, isString } from "../core/guards.ts"
import { flattenInto } from "./catalog.ts"
import { notifyLocale, packageEnglish } from "./current-locale.ts"
import { createScopes, type LocaleScopes, type ScopeLoader } from "./locale-scopes.ts"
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
  /** The words that load with what shows them; `undefined` for a language that has them all from the start. */
  readonly scopes?: LocaleScopes | undefined
}

export type Catalog = { readonly [key: string]: string | Catalog }

export function flattenCatalog(catalog: Catalog, prefix = ""): Record<string, string> {
  return Object.fromEntries(flattenInto(catalog, prefix, new Map()))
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
  /**
   * The translations of each scope (a resource's key, a `defineWords`' name), loaded when something of it first shows,
   * so a screen's words come with the screen: `{ customers: () => import("./es/customers.ts") }`.
   */
  words?: Readonly<Record<string, ScopeLoader>>
}

type Where = { timeZone?: string | undefined }

function createLocale(
  code: string,
  messages: unknown,
  from: Locale | Catalog | undefined,
  where: Where,
  loaders: Readonly<Record<string, ScopeLoader>> = {},
): Locale {
  const own = flattenInto(messages, "", new Map())
  for (const message of own.values()) checkMessage(message)
  const base = from === undefined ? undefined : isLocale(from) ? from : createLocale(code, from, undefined, where)
  const timeZone = where.timeZone ?? base?.timeZone
  const translated = new Map<string, string>()
  const wordsOf = (key: string) => own.get(key) ?? translated.get(key)
  const has = (key: string) => wordsOf(key) !== undefined || base?.has(key) === true
  const source = (key: string): string | undefined => wordsOf(key) ?? base?.source?.(key)
  const t: Translate = (key, values) => {
    const message = wordsOf(key)
    if (message !== undefined) return formatMessage(message, values, code, timeZone)
    // Spec: a language with no `base` words the package's own keys (`std`) in the package's English.
    return (base ?? packageEnglish).t(key, values)
  }
  const view = (): Locale =>
    Object.freeze({
      code,
      t,
      has,
      source,
      ...(timeZone === undefined ? {} : { timeZone }),
      ...(scopes === undefined ? {} : { scopes }),
    })
  const scopes: LocaleScopes | undefined =
    base?.scopes === undefined && Object.keys(loaders).length === 0
      ? undefined
      : createScopes({
          code,
          loaders,
          base: base?.scopes,
          add(words) {
            for (const [key, message] of words) {
              checkMessage(message)
              translated.set(key, message)
            }
          },
          view,
          changed: notifyLocale,
        })
  return scopes?.latest() ?? view()
}

function defineLocaleLoose(code: string, options: LocaleOptions = {}): Locale {
  return createLocale(code, options.messages, options.base, options, options.words)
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
  return createLocale(code, options.messages, options.base, options)
}

/**
 * `messages` override `base` key by key and are checked here; an invalid one throws. `defineLocale.strict` requires
 * every key by type: each message, and each name, field and enum value of its `resources`.
 */
export const defineLocale = Object.assign(defineLocaleLoose, { strict: defineLocaleStrict })

export type { Messages, MessagesInput, StrictMessages }
