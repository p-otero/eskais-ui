import { fromKeys } from "../core/from-keys.ts"
import { isFunction, isOneOf, isRecord, isString, keysOf } from "../core/guards.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import { localeOr, ownLookup } from "../i18n/current-locale.ts"
import { isMessageRef, lookup, resolveText, wordIn, wordsItself, type Locale, type Text } from "../i18n/locale.ts"
import { IssueCode } from "../i18n/messages.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { Option, ToneName } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/schema.ts"

const english = { issues: issuesEn }

/** A value's words in the source language, or its words and its tone. */
export type ValueEntry = Text | { readonly label: Text; readonly tone?: ToneName }

export type ValueChoice<V extends string> = {
  only?: readonly V[]
  except?: readonly V[]
  /** A first option with the value `""`, for "any" in a filter or a native select. */
  all?: Text
}

export type Values<V extends string = string> = {
  /** The values by name, for code: `orderStatus.values.paid` is `"paid"`. */
  readonly values: { readonly [K in V]: K }
  readonly list: readonly V[]
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Values<V>
  is(value: unknown): value is V
  /** A value from the URL or a form: one of the values, or `undefined`. */
  parse(raw: unknown): V | undefined
  /** Its translation, else its own words. */
  label(value: V): string
  /** `label` for a value the type doesn't know, from a record or the URL: `undefined` when it isn't one of them. */
  ownLabel(value: string): string | undefined
  /** `undefined` for a value with no tone, or that isn't one of them. */
  tone(value: string): ToneName | undefined
  readonly tones: Partial<Readonly<Record<V, ToneName>>> | undefined
  options(choice?: ValueChoice<V>): Option[]
  /** Accepts one of the values; the issue is the catalog's `issues.invalid`. */
  readonly schema: StandardSchema<unknown, V>
  readonly "~words": { readonly [K in V]: string }
  /** A value's word as it was declared. */
  readonly "~given": (value: string) => Text | undefined
  readonly "~catalog": CatalogPlace
}

// oxlint-disable-next-line typescript/no-explicit-any -- a column, field or workflow takes the values of any enum
export type AnyValues = Values<any>

export function isValues(value: unknown): value is AnyValues {
  return isRecord(value) && Array.isArray(value.list) && isFunction(value.options)
}

type ValuesSource<V extends string> = {
  list: readonly V[]
  /** A value's word as it was declared. */
  given: (value: V) => Text | undefined
  /** Before a word is looked up in a language: loads the translations a screen may lack. */
  beforeWord?: (locale: Locale | undefined, key: string) => void
  tones: Partial<Readonly<Record<V, ToneName>>> | undefined
  catalog: CatalogPlace
}

function createValues<V extends string>({ list, given, beforeWord, tones, catalog }: ValuesSource<V>): Values<V> {
  const is = (value: unknown): value is V => isOneOf(list, value)
  const localized = new WeakMap<Locale, Values<V>>()
  const values = fromKeys<Values<V>["values"]>(list, (value) => value)

  function make(locale: Locale | undefined): Values<V> {
    const ownLabel = (value: string) => {
      if (!is(value)) return undefined
      const key = catalog.key(value)
      beforeWord?.(locale, key)
      return wordIn(given(value), key, locale)
    }
    const label = (value: string) => ownLabel(value) ?? value
    return {
      values,
      list,
      locale,
      in: (next) => {
        if (!next) return definition
        const known = localized.get(next)
        if (known) return known
        const fresh = make(next)
        localized.set(next, fresh)
        return fresh
      },
      is,
      parse: (raw) => (is(raw) ? raw : undefined),
      label,
      ownLabel,
      tone: (value) => (is(value) ? tones?.[value] : undefined),
      tones,
      options: (choice = {}) => {
        const kept = list.filter(
          (value) => (choice.only?.includes(value) ?? true) && !(choice.except?.includes(value) ?? false),
        )
        const all = resolveText(choice.all, locale)
        return [
          ...(all === undefined ? [] : [{ value: "", label: all }]),
          ...kept.map((value) => ({ value, label: label(value) })),
        ]
      },
      schema: {
        "~standard": {
          version: 1,
          vendor: "app-sdk",
          validate: (value) =>
            is(value)
              ? { value }
              : {
                  issues: [{ message: ownLookup(english, locale, `issues.${IssueCode.invalid}`) ?? IssueCode.invalid }],
                },
        },
      },
      get "~words"() {
        return fromKeys<Values<V>["~words"]>(list, label)
      },
      "~given": (value) => (is(value) ? given(value) : undefined),
      "~catalog": catalog,
    }
  }

  const definition = make(undefined)
  return definition
}

let defined = 0

// Spec: a `defineValues` has no name, so its words go under a number of its own, which no app writes.
function ownPlace(): CatalogPlace {
  defined += 1
  const prefix = `~values.${String(defined)}`
  return { scope: undefined, key: (path) => `${prefix}.${path}` }
}

/**
 * An enum declared once: its values, as the backend sends them, with their words in the app's source language and
 * their tones. `{ retail: "Retail" }`, or `{ paid: { label: "Paid", tone: Tone.info } }`, in the order they show.
 * They serve the badge, the select, the filter, a board's columns and a workflow's states.
 */
export function defineValues<const E extends Readonly<Record<string, ValueEntry>>>(
  entries: E,
): Values<keyof E & string> {
  type V = keyof E & string
  const labels = new Map<string, Text>()
  const tones: Partial<Record<V, ToneName>> = {}
  const list = keysOf(entries)
  for (const value of list) {
    const entry: ValueEntry = entries[value]!
    if (isString(entry) || isFunction(entry) || isMessageRef(entry)) labels.set(value, entry)
    else {
      labels.set(value, entry.label)
      if (entry.tone !== undefined) tones[value] = entry.tone
    }
  }
  return createValues<V>({
    list,
    tones: Object.keys(tones).length === 0 ? undefined : tones,
    catalog: ownPlace(),
    given: (value) => labels.get(value),
    beforeWord(locale, key) {
      const words = localeOr(locale)
      if (!words.has(key)) words.scopes?.loadRest()
    },
  })
}

/** A field's values in its resource: the catalog's words under `prefix`, else their own. */
export function valuesUnder<V extends string>(prefix: string, values: Values<V>): Values<V> {
  return createValues<V>({
    list: values.list,
    tones: values.tones,
    catalog: values["~catalog"],
    given(value) {
      const own = values["~given"](value)
      if (wordsItself(own)) return own
      return (_t, locale) => lookup(locale, `${prefix}.${value}`) ?? values.in(locale).ownLabel(value) ?? value
    },
  })
}

/**
 * Values worded by the catalog under `prefix`: the package's own enums, and a schema's that no `defineValues`
 * describes. `ownLabel` is `undefined` for one the catalog lacks.
 */
export function catalogValues<V extends string>(
  prefix: string,
  list: readonly V[],
  { labels, tones }: { labels?: Partial<Readonly<Record<V, Text>>> | undefined; tones?: Values<V>["tones"] } = {},
): Values<V> {
  return createValues<V>({
    list,
    tones,
    catalog: { scope: undefined, key: (path) => `${prefix}.${path}` },
    given: (value) => labels?.[value],
  })
}
