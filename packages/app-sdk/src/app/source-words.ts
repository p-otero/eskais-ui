import type { AnyAction } from "../action/action.ts"
import { isRecord, isString } from "../core/guards.ts"
import { columnOptions, filterOptions, isData, listIn, saidOf } from "../field/field-said.ts"
import type { AnyField, Fields } from "../field/field.ts"
import type { GivenDefinition } from "../field/declared.ts"
import { isMessageRef } from "../i18n/locale.ts"
import { wordPaths } from "../i18n/word-paths.ts"

type Labelled = { readonly value: string | number; readonly label?: unknown }

const eachOf = <Item>(items: readonly Item[] = [], nameOf: (item: Item) => string, wordOf: (item: Item) => unknown) =>
  Object.fromEntries(items.map((item) => [nameOf(item), wordOf(item)]))

const labelsBy = (options: readonly Labelled[] | undefined) =>
  eachOf(
    options,
    ({ value }) => String(value),
    ({ label }) => label,
  )

function fieldWords(field: AnyField): unknown {
  const said = saidOf(field)
  const filter = filterOptions(said)
  return {
    label: said.label,
    description: said.description,
    placeholder: said.placeholder,
    empty: columnOptions(said).empty,
    allLabel: filter?.allLabel,
    tokens: labelsBy(filter?.tokens),
    values: labelsBy(listIn(said)),
    fields: fieldsWords(said.fields),
  }
}

const fieldsWords = (fields: Fields = {}): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([key, field]) => (isData(field) ? [] : [[key, fieldWords(field)]])),
  )

// Spec: a message and a function word themselves in every language, so only a plain text needs a translation.
function plainOnly(words: unknown): unknown {
  if (isMessageRef(words)) return undefined
  if (!isRecord(words)) return isString(words) ? words : undefined
  return Object.fromEntries(Object.entries(words).map(([key, word]) => [key, plainOnly(word)]))
}

const pathsOfPlain = (words: unknown) => wordPaths(plainOnly(words))

/** Every word a resource's definition gives as a plain text, by where a catalog keeps its translation. */
export function resourceSourceWords(given: GivenDefinition): ReadonlyMap<string, string> {
  const { detail, groups, related = {}, summary } = given
  const stats = Object.entries(summary?.stats ?? {}).flatMap(([key, field]) =>
    field === undefined ? [] : [[key, field] as const],
  )
  return pathsOfPlain({
    one: given.one,
    other: given.other,
    fields: {
      ...fieldsWords(given.fields),
      ...fieldsWords(given.filters),
    },
    related: Object.fromEntries(
      Object.entries(related).map(([name, { label, fields }]) => [name, { label, fields: fieldsWords(fields) }]),
    ),
    groups: eachOf(
      groups,
      ({ id }) => id,
      ({ label, description }) => ({ label, description }),
    ),
    tabs: eachOf(
      detail?.tabs,
      ({ id }) => id,
      ({ label }) => label,
    ),
    sections: eachOf(
      detail?.sections,
      ({ id }) => id,
      ({ title }) => title,
    ),
    submit: given.submit,
    summary: { line: summary?.line, stats: fieldsWords(Object.fromEntries(stats)) },
    newRows: given.refresh?.newRowsCount?.label,
  })
}

/** Every word an action's definition gives as a plain text but its label, by where a catalog keeps its translation. */
export function actionSourceWords({ options }: AnyAction): ReadonlyMap<string, string> {
  const { confirm, description, error, inputFields, success } = options
  const { title, description: asks, confirmLabel, cancelLabel } = isRecord(confirm) ? confirm : {}
  return pathsOfPlain({
    description,
    confirm: { title, description: asks, confirmLabel, cancelLabel },
    success,
    error,
    fields: fieldsWords(inputFields),
  })
}

/** Every word settings give as a plain text, by where a catalog keeps its translation. */
export function settingsSourceWords(options: {
  readonly label?: unknown
  readonly inputFields: Fields
}): ReadonlyMap<string, string> {
  return pathsOfPlain({ title: options.label, fields: fieldsWords(options.inputFields) })
}
