import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import type { MessageValues } from "./format.ts"
import type { Locale, Translate } from "./locale.ts"

export type AdapterOptions = {
  /** The BCP 47 code `Intl` formats with. */
  locale: string
  /** Where a key the library lacks comes from. */
  base?: Locale
  /** The IANA zone dates show in; `UTC` without one. */
  timeZone?: string
  /** The ISO 4217 code money shows in when a column or a call names none. */
  currency?: string
}

function adapt(
  code: string,
  own: Translate,
  ownHas: (key: string) => boolean,
  base: Locale | undefined,
  where: { timeZone?: string | undefined; currency?: string | undefined },
): Locale {
  const has = (key: string) => ownHas(key) || base?.has(key) === true
  const t: Translate = (key, values) => {
    if (ownHas(key)) return own(key, values)
    return base ? base.t(key, values) : key
  }
  const timeZone = where.timeZone ?? base?.timeZone
  const currency = where.currency ?? base?.currency
  return Object.freeze({
    code,
    t,
    has,
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(currency === undefined ? {} : { currency }),
  })
}

export type NextIntlValue = string | number | boolean | Date | null | undefined

// Spec: a method's parameters are bivariant, so a `t` typed for the app's own messages (next-intl's `AppConfig`)
// still passes, as React's types do with `bivarianceHack`.
type Bivariant<Call extends (...args: never[]) => unknown> = {
  call(...args: Parameters<Call>): ReturnType<Call>
}["call"]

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

/** Works in a client component and on the server. Merge the shipped catalog under `t`'s namespace. */
export function fromNextIntl(t: NextIntlTranslator, options: AdapterOptions): Locale {
  const has = (key: string) => (t.has ? t.has(key) && (t.raw ? isString(t.raw(key)) : true) : true)
  return adapt(
    options.locale,
    (key, values) => t(key, values === undefined ? undefined : nextIntlValues(values)),
    has,
    options.base,
    options,
  )
}

export type I18nextLike = {
  readonly language: string
  t(key: string, options?: Record<string, unknown>): unknown
  exists(key: string, options?: Record<string, unknown>): boolean
}

/** Needs `i18next-icu`. `namespace` defaults to `eskais`, and the code to `i18n.language`. */
export function fromI18next(i18n: I18nextLike, options: Partial<AdapterOptions> & { namespace?: string } = {}): Locale {
  const ns = options.namespace ?? "eskais"
  const own: Translate = (key, values?: MessageValues) => {
    const text = i18n.t(key, { ...values, ns })
    return isString(text) ? text : key
  }
  const has = (key: string) => i18n.exists(key, { ns }) && isString(i18n.t(key, { ns, returnObjects: true }))
  return adapt(options.locale ?? i18n.language, own, has, options.base, options)
}

export type IntlShapeLike = {
  readonly locale: string
  readonly messages: Readonly<Record<string, unknown>>
  formatMessage(descriptor: { id: string }, values?: Record<string, unknown>): string
}

/** Keys are flat and prefixed: `eskais.create` by default, `prefix: ""` for none. */
export function fromIntl(intl: IntlShapeLike, options: Partial<AdapterOptions> & { prefix?: string } = {}): Locale {
  const prefix = options.prefix ?? "eskais"
  const id = (key: string) => (prefix === "" ? key : `${prefix}.${key}`)
  const has = (key: string) => isRecord(intl.messages) && id(key) in intl.messages
  return adapt(
    options.locale ?? intl.locale,
    (key, values) => intl.formatMessage({ id: id(key) }, values === undefined ? undefined : { ...values }),
    has,
    options.base,
    options,
  )
}
