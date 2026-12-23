import { isFunction, isRecord, isString } from "../core/guards.ts"
import { englishLocale } from "./app-locale.ts"
import { localeOr } from "./current-locale.ts"
import type { Locale, MessageValues, Translate } from "./define-locale.ts"
import type { Decision } from "../core/decision.ts"
import { showScope } from "./locale-scopes.ts"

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

export const messageRef = Symbol.for("@eskais/app-sdk/message")

const formattedValue = Symbol.for("@eskais/app-sdk/formatted")

/** A `defineWords` sentence in the source language, for a language whose catalog lacks its key. */
export type MessageSource = {
  readonly scope: string
  readonly in: (locale: Locale, values: MessageValues) => string
}

/** Resolved with the app's language, or the locale it's given. */
export type MessageRef = {
  readonly [messageRef]: true
  readonly key: string
  readonly values?: MessageValues
  readonly source?: MessageSource
}

/** A message's value that words itself in the language the message shows in. */
export type Formatted = { readonly [formattedValue]: true; in(locale: Locale): string }

/** A value for a message's placeholder, worded in the language it shows in: `formatted(({ code }) => list(code))`. */
export function formatted(format: (locale: Locale) => string): Formatted {
  return Object.freeze({ [formattedValue]: true as const, in: format })
}

const isFormatted = (value: unknown): value is Formatted => isRecord(value) && formattedValue in value

/** A function is called when the text shows, with the app's language or the locale it's given. */
export type Text = string | MessageRef | ((t: Translate, locale: Locale | undefined) => string)

export function msg(key: string, values?: MessageValues): MessageRef {
  englishLocale()
  return Object.freeze({ [messageRef]: true as const, key, ...(values === undefined ? {} : { values }) })
}

export function isMessageRef(value: unknown): value is MessageRef {
  return isRecord(value) && messageRef in value
}

function valueIn(value: unknown, locale: Locale): unknown {
  if (isMessageRef(value)) return messageText(value, locale)
  return isFormatted(value) ? value.in(locale) : value
}

/** `message` in `locale`: the catalog's words, else its own source's. `given` are values under the message's. */
export function messageText(message: MessageRef, locale: Locale, given?: MessageValues): string {
  const { key, source } = message
  const values =
    given === undefined && message.values === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries({ ...given, ...message.values }).map(([name, value]) => [name, valueIn(value, locale)]),
        )
  if (source === undefined) return locale.t(key, values)
  void showScope(locale, source.scope)
  return locale.has(key) ? locale.t(key, values) : source.in(locale, values ?? {})
}

/** In the app's language unless given a `locale`. */
export function resolveText(text: Text, locale?: Locale): string
export function resolveText(text: Text | undefined, locale?: Locale): string | undefined
export function resolveText(text: Text | undefined, locale?: Locale): string | undefined {
  if (text === undefined || isString(text)) return text
  const words = localeOr(locale)
  if (isFunction(text)) return text(words.t, words)
  return messageText(text, words)
}

export type TextRefusal = { allowed: false; reason: Text; key?: string | undefined }

export function refusalIn(
  answer: boolean | TextRefusal | undefined,
  locale?: Locale,
): boolean | { allowed: false; reason: string; key?: string } | undefined
export function refusalIn(
  answer: boolean | TextRefusal | Decision | undefined,
  locale?: Locale,
): boolean | { allowed: false; reason: string; key?: string } | Decision | undefined
export function refusalIn(
  answer: boolean | TextRefusal | Decision | undefined,
  locale?: Locale,
): boolean | { allowed: false; reason: string; key?: string } | Decision | undefined {
  if (answer === undefined || answer === true || answer === false || "kind" in answer) return answer
  const reason = resolveText(answer.reason, locale)
  const key = isMessageRef(answer.reason) ? answer.reason.key : answer.key
  return key === undefined ? { allowed: false, reason } : { allowed: false, reason, key }
}

/** `undefined` when the locale (the app's when `undefined`) lacks the key. */
export function lookup(locale: Locale | undefined, key: string, values?: MessageValues): string | undefined {
  const words = localeOr(locale)
  return words.has(key) ? words.t(key, values) : undefined
}

/** Whether a definition's word answers in the active language by itself: a message or a function, not a plain text. */
export const wordsItself = (given: unknown): boolean => given !== undefined && !isString(given)

/**
 * A definition's word in a language: a plain text is the source language's, so the translation at `key` goes before it;
 * a message or a function words itself.
 */
export function wordIn(given: Text | undefined, key: string, locale: Locale | undefined): string | undefined {
  return (wordsItself(given) ? undefined : lookup(locale, key)) ?? resolveText(given, locale)
}
