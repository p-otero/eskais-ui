import { isString } from "../core/guards.ts"
import { readable } from "../core/readable.ts"
import { fieldsEn } from "../i18n/catalog-en-parts.ts"
import { ownLookup } from "../i18n/current-locale.ts"
import { showScope } from "../i18n/locale-scopes.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { wordIn, wordsItself, type Locale, type Text } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { Option } from "../resource/resource-types.ts"
import { FieldType } from "./field-constants.ts"
import { holdsList, listIn, loaderIn, saidOf, valuesIn } from "./field-said.ts"
import type { AnyField } from "./field.ts"

const english = { fields: fieldsEn }

/** The words of a definition's fields: the language they show in and where a catalog keeps them. */
export type FieldTexts = { readonly locale: Locale | undefined } & CatalogPlace

/** `wordIn` for one of a definition's words, whose scope it loads. */
export function wordsAt(texts: FieldTexts, path: string, given: Text | undefined): string | undefined {
  if (texts.scope !== undefined) void showScope(localeOr(texts.locale), texts.scope)
  return wordIn(given, texts.key(path), texts.locale)
}

/** `path` is the field's place in the definition: `lines.quantity`. */
export function labelOf(texts: FieldTexts, path: string, field: AnyField): string {
  const { label, resource } = saidOf(field)
  const nested = wordsItself(label) ? undefined : wordsAt(texts, `fields.${path}`, undefined)
  const own = nested ?? wordsAt(texts, `fields.${path}.label`, label)
  if (own !== undefined) return own
  if (field.type === FieldType.relation && resource !== undefined)
    return resource()
      .in(texts.locale)
      .label(holdsList(field) ? 2 : 1)
  const key = path.slice(path.lastIndexOf(".") + 1)
  return ownLookup(english, texts.locale, `fields.${key}`) ?? readable(key)
}

/** The choices of a `defineValues` or a list, worded; `undefined` for a loader's and for a field with none. */
export function choicesOf(texts: FieldTexts, path: string, field: AnyField): Option[] | undefined {
  const said = saidOf(field)
  const values = valuesIn(said)?.in(texts.locale)
  if (values !== undefined)
    return values.list.filter(isString).map((value) => ({
      value,
      label:
        (wordsItself(values["~given"](value)) ? undefined : wordsAt(texts, `values.${path}.${value}`, undefined)) ??
        values.ownLabel(value) ??
        readable(value),
    }))
  return listIn(said)?.map(({ value, label }) => ({
    value: String(value),
    label: wordsAt(texts, `values.${path}.${String(value)}`, label) ?? String(value),
  }))
}

/** The choices a form offers: the `offered` ones of a list, or the loader. */
export function offeredIn(texts: FieldTexts, path: string, field: AnyField) {
  const said = saidOf(field)
  const choices = choicesOf(texts, path, field)
  return choices?.filter(({ value }) => said.offered?.map(String).includes(value) ?? true) ?? loaderIn(said)
}
