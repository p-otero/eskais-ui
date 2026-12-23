import { englishOf, registerEnglish } from "./current-locale.ts"
import type { Catalog, Locale, MessageValues, Translate } from "./define-locale.ts"

/**
 * One feature's labels in a language: `dataLabelsOf` for records and lists, `actionLabelsOf` for actions,
 * `boardLabelsOf`, `historyLabelsOf`… for the rest, each shipped with what uses it. Messages about a resource get its
 * `gender`; given the resource's key, a text under `resources.<key>` in the catalog words it for that resource. A text
 * the locale lacks comes from the feature's English.
 */
export type LabelsOf<Labels> = (locale: Locale, gender?: string, resource?: string) => Labels

/** What a feature's labels are built from: `one` and `other` word a resource's name for `{one}` and `{other}`. */
export type LabelWords = {
  t: Translate
  code: string
  gender: string
  /** The resource's key, whose texts under `resources.<key>` come first. */
  resource: string | undefined
  /** The locale given, before `resources.<key>` scoping: a field's own texts are looked up there. */
  given: Locale
  /** The locale with the resource's own texts first, and without the feature's English. */
  scoped: Locale
  lower: (text: string) => string
  one: (name: string) => MessageValues
  other: (name: string) => MessageValues
}

const NoGender = "other"

function scopedTo(locale: Locale, resource: string | undefined): Locale {
  if (resource === undefined) return locale
  const own = (key: string) => `resources.${resource}.${key}`
  return {
    ...locale,
    has: (key) => locale.has(own(key)) || locale.has(key),
    t: (key, values) => (locale.has(own(key)) ? locale.t(own(key), values) : locale.t(key, values)),
    source: (key) => locale.source?.(own(key)) ?? locale.source?.(key),
  }
}

function wordsOf(english: Catalog, given: Locale, gender: string, resource: string | undefined): LabelWords {
  registerEnglish(english)
  const scoped = scopedTo(given, resource)
  const fallback = englishOf(english)
  const { code } = given
  const lower = (text: string) => text.toLocaleLowerCase(code)
  return {
    t: (key, values) => (scoped.has(key) ? scoped.t(key, values) : fallback.t(key, values)),
    code,
    gender,
    resource,
    given,
    scoped,
    lower,
    one: (name) => ({ one: lower(name), One: name, gender }),
    other: (name) => ({ other: lower(name), Other: name, gender }),
  }
}

/** A feature's labels from its part of the English catalog: built once per locale, gender and resource. */
export function defineLabels<Labels>(english: Catalog, build: (words: LabelWords) => Labels): LabelsOf<Labels> {
  const built = new WeakMap<Locale, Map<string, Labels>>()
  return (locale, gender = NoGender, resource) => {
    let byKey = built.get(locale)
    if (!byKey) {
      byKey = new Map()
      built.set(locale, byKey)
    }
    const key = resource === undefined ? gender : `${gender}|${resource}`
    const known = byKey.get(key)
    if (known !== undefined) return known
    const labels = build(wordsOf(english, locale, gender, resource))
    byKey.set(key, labels)
    return labels
  }
}
