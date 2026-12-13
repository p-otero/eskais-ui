import { isFunction, isRecord, isString } from "../core/guards.ts"
import { localeOr } from "./app-locale.ts"
import type { Locale, MessageValues, Translate } from "./define-locale.ts"

export {
  defineLocale,
  flattenCatalog,
  type Catalog,
  type Locale,
  type LocaleOptions,
  type Messages,
  type MessagesInput,
  type MessageValues,
  type StrictMessages,
  type Translate,
} from "./define-locale.ts"

const messageRef = Symbol.for("@eskais/app-sdk/message")

/** Resolved with the app's language, or the locale it's given. */
export type MessageRef = { readonly [messageRef]: true; readonly key: string; readonly values?: MessageValues }

/** A function is called when the text shows, with the app's language or the locale it's given. */
export type Text = string | MessageRef | ((t: Translate, locale: Locale | undefined) => string)

export function msg(key: string, values?: MessageValues): MessageRef {
  return Object.freeze({ [messageRef]: true as const, key, ...(values === undefined ? {} : { values }) })
}

export function isMessageRef(value: unknown): value is MessageRef {
  return isRecord(value) && messageRef in value
}

/** In the app's language unless given a `locale`. */
export function resolveText(text: Text, locale?: Locale): string
export function resolveText(text: Text | undefined, locale?: Locale): string | undefined
export function resolveText(text: Text | undefined, locale?: Locale): string | undefined {
  if (text === undefined || isString(text)) return text
  const words = localeOr(locale)
  if (isFunction(text)) return text(words.t, words)
  return words.t(text.key, text.values)
}

export type TextRefusal = { allowed: false; reason: Text }

export function refusalIn(
  answer: boolean | TextRefusal | undefined,
  locale?: Locale,
): boolean | { allowed: false; reason: string } | undefined {
  if (answer === undefined || answer === true || answer === false) return answer
  return { allowed: false, reason: resolveText(answer.reason, locale) }
}

/** `undefined` when the locale (the app's when `undefined`) lacks the key. */
export function lookup(locale: Locale | undefined, key: string, values?: MessageValues): string | undefined {
  const words = localeOr(locale)
  return words.has(key) ? words.t(key, values) : undefined
}
