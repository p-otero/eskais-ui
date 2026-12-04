import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import type { MessageValues } from "./format.ts"
import type { Locale, Translate } from "./locale.ts"

export type AdapterOptions = {
  /** The BCP 47 code `Intl` formats numbers and dates with; give it, so the server and the browser agree. */
  locale: string
  /** Where a key the library lacks comes from: `defineLocale("es", { messages: es })`. */
  base?: Locale
  /** The IANA zone `format` shows dates in: next-intl's `useTimeZone()` or `await getTimeZone()`. */
  timeZone?: string
}

function adapt(
  code: string,
  own: Translate,
  ownHas: (key: string) => boolean,
  base: Locale | undefined,
  zone: string | undefined,
): Locale {
  const has = (key: string) => ownHas(key) || base?.has(key) === true
  const t: Translate = (key, values) => {
    if (ownHas(key)) return own(key, values)
    return base ? base.t(key, values) : key
  }
  const timeZone = zone ?? base?.timeZone
  return Object.freeze({ code, t, has, ...(timeZone === undefined ? {} : { timeZone }) })
}

/** A value next-intl formats: what `t`'s second argument takes. */
export type NextIntlValue = string | number | boolean | Date | null | undefined

// Spec: a method's parameters are bivariant, so a `t` typed for the app's own messages (next-intl's `AppConfig`)
// still passes, as React's types do with `bivarianceHack`.
type Bivariant<Call extends (...args: never[]) => unknown> = {
  call(...args: Parameters<Call>): ReturnType<Call>
}["call"]

/** next-intl's `t`, from `useTranslations("eskais")` or `await getTranslations("eskais")`. */
export type NextIntlTranslator = Bivariant<(key: string, values?: Record<string, NextIntlValue>) => string> & {
  has?: Bivariant<(key: string) => boolean>
  raw?: Bivariant<(key: string) => unknown>
}

function nextIntlValues(values: MessageValues): Record<string, NextIntlValue> {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]): [string, NextIntlValue] => [
      name,
      value === null ||
      value === undefined ||
      value instanceof Date ||
      isString(value) ||
      isNumber(value) ||
      isBoolean(value)
        ? value
        : String(value),
    ]),
  )
}

/**
 * next-intl's translator as the App SDK's locale, in a client component (`useTranslations("eskais")`) or on the
 * server (`await getTranslations("eskais")` for `navPage` and `generateMetadata`). next-intl formats the ICU messages
 * itself. Merge the shipped catalog under your namespace in `i18n/request.ts` so every key is there:
 * `messages.eskais = { ...es, ...mine.eskais }`.
 */
export function fromNextIntl(t: NextIntlTranslator, options: AdapterOptions): Locale {
  const has = (key: string) => (t.has ? t.has(key) && (t.raw ? isString(t.raw(key)) : true) : true)
  return adapt(
    options.locale,
    (key, values) => t(key, values === undefined ? undefined : nextIntlValues(values)),
    has,
    options.base,
    options.timeZone,
  )
}

/** An i18next instance, with `i18next-icu` so it reads ICU MessageFormat. */
export type I18nextLike = {
  readonly language: string
  t(key: string, options?: Record<string, unknown>): unknown
  exists(key: string, options?: Record<string, unknown>): boolean
}

/**
 * An i18next instance as the App SDK's locale. The catalogs are ICU MessageFormat, so add `i18next-icu`. `namespace`
 * is where the App SDK's keys live (`eskais` by default); the locale's code is `i18n.language` unless given.
 */
export function fromI18next(i18n: I18nextLike, options: Partial<AdapterOptions> & { namespace?: string } = {}): Locale {
  const ns = options.namespace ?? "eskais"
  const own: Translate = (key, values?: MessageValues) => {
    const text = i18n.t(key, { ...values, ns })
    return isString(text) ? text : key
  }
  const has = (key: string) => i18n.exists(key, { ns }) && isString(i18n.t(key, { ns, returnObjects: true }))
  return adapt(options.locale ?? i18n.language, own, has, options.base, options.timeZone)
}

/** FormatJS's `IntlShape`, from `createIntl` or react-intl's `useIntl()`. */
export type IntlShapeLike = {
  readonly locale: string
  readonly messages: Readonly<Record<string, unknown>>
  formatMessage(descriptor: { id: string }, values?: Record<string, unknown>): string
}

/**
 * FormatJS (react-intl) as the App SDK's locale. FormatJS keys are flat, so the App SDK's are prefixed:
 * `eskais.create`, `eskais.resources.orders.one` (`prefix` changes it; `""` for none).
 */
export function fromIntl(intl: IntlShapeLike, options: Partial<AdapterOptions> & { prefix?: string } = {}): Locale {
  const prefix = options.prefix ?? "eskais"
  const id = (key: string) => (prefix === "" ? key : `${prefix}.${key}`)
  const has = (key: string) => isRecord(intl.messages) && id(key) in intl.messages
  return adapt(
    options.locale ?? intl.locale,
    (key, values) => intl.formatMessage({ id: id(key) }, values === undefined ? undefined : { ...values }),
    has,
    options.base,
    options.timeZone,
  )
}
