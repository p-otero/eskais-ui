import { isFunction, isOneOf, isRecord, valuesOf } from "../core/guards.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { Option, ToneName } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/schema.ts"
import { IssueCode } from "../i18n/messages.ts"

export type ValuesOptions<V extends string> = {
  /** A catalog prefix: a value's label is `<messages>.<value>`, as `resources.orders.values.status.paid`. */
  messages?: string
  /** Over the catalog. */
  labels?: Partial<Readonly<Record<V, Text>>>
  tones?: Partial<Readonly<Record<V, ToneName>>>
  /** Default the object's order. */
  order?: readonly V[]
}

export type ValueChoice<V extends string> = {
  only?: readonly V[]
  except?: readonly V[]
  /** A first option with the value `""`, for "any" in a filter or a native select. */
  all?: Text
}

export type Values<V extends string = string> = {
  readonly list: readonly V[]
  readonly definition: ValuesOptions<V>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Values<V>
  is(value: unknown): value is V
  /** A value from the URL or a form: one of the values, or `undefined`. */
  parse(raw: unknown): V | undefined
  /** `labels`, then the catalog, then the value itself. */
  label(value: string): string
  /** `undefined` when neither `labels` nor the catalog has it. */
  ownLabel(value: string): string | undefined
  tone(value: string): ToneName | undefined
  readonly tones: Partial<Readonly<Record<V, ToneName>>> | undefined
  options(choice?: ValueChoice<V>): Option[]
  /** Accepts one of the values; the issue is the catalog's `issues.invalid`. */
  readonly schema: StandardSchema<unknown, V>
}

// oxlint-disable-next-line typescript/no-explicit-any -- a column, field or workflow takes the values of any enum
export type AnyValues = Values<any>

export function isValues(value: unknown): value is AnyValues {
  return isRecord(value) && Array.isArray(value.list) && isFunction(value.options)
}

/**
 * An enum declared once, as the `as const` object its type comes from: its labels, tones and order serve a column, a
 * filter, a form's options, a badge and a workflow's states.
 */
export function defineValues<const Enum extends Record<string, string>>(
  values: Enum,
  options: ValuesOptions<Enum[keyof Enum]> = {},
): Values<Enum[keyof Enum]> {
  type V = Enum[keyof Enum]
  const list: readonly V[] = options.order ?? valuesOf(values)
  const is = (value: unknown): value is V => isOneOf(list, value)
  const localized = new WeakMap<Locale, Values<V>>()

  function make(locale: Locale | undefined): Values<V> {
    const ownLabel = (value: string) => {
      const declared = is(value) ? options.labels?.[value] : undefined
      return (
        resolveText(declared, locale) ??
        (options.messages === undefined ? undefined : lookup(locale, `${options.messages}.${value}`))
      )
    }
    const label = (value: string) => ownLabel(value) ?? value
    const made: Values<V> = {
      list,
      definition: options,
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
      tone: (value) => (is(value) ? options.tones?.[value] : undefined),
      tones: options.tones,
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
              : { issues: [{ message: lookup(locale, `issues.${IssueCode.invalid}`) ?? IssueCode.invalid }] },
        },
      },
    }
    return made
  }

  const definition = make(undefined)
  return definition
}
