import type { AnyAction } from "../action/action.ts"
import { isRecord, isString } from "../core/guards.ts"
import { saidOf, valuesIn } from "../field/field-said.ts"
import type { AnyField, Fields } from "../field/field.ts"
import { englishLocale } from "../i18n/app-locale.ts"
import type { Locale, MessageRef } from "../i18n/locale.ts"
import type { CatalogPlace, Translation } from "../i18n/translate.ts"
import type { AnyResource } from "../resource/resource.ts"
import { isValues, type AnyValues } from "../values/values.ts"
import { AppProblemCode, ProblemSeverity, type AppProblem } from "./check-app-problem.ts"
import type { AnyApp } from "./define-app.ts"
import { exportsOf, languageOf, translationsIn, type WordModules } from "./word-modules.ts"
import { actionSourceWords, resourceSourceWords, settingsSourceWords } from "./source-words.ts"

export const list = (values: readonly string[]) => values.join(", ")

export function missingIn(locales: readonly Locale[], keys: readonly string[]) {
  return locales.filter((locale) => !keys.some((key) => locale.has(key))).map((locale) => locale.code)
}

// Spec: the words a language loads with their screen aren't known to be missing until they load, and a definition with
// no scope of its own may have them in any.
function isKnown({ scopes }: Locale, scope: string | undefined): boolean {
  if (scopes === undefined) return true
  if (scope === undefined) return scopes.names.every((name) => scopes.loaded(name))
  return !scopes.names.includes(scope) || scopes.loaded(scope)
}

/** The languages after the app's first, whose plain texts these are, that lack every one of `keys`. */
export const untranslatedIn = (locales: readonly Locale[], keys: readonly string[], scope: string | undefined) =>
  missingIn(
    locales.slice(1).filter((locale) => isKnown(locale, scope)),
    keys,
  )

/** The languages that show `message` in another's words, or its key. */
export function missingMessage(locales: readonly Locale[], { key, source }: MessageRef): readonly string[] {
  if (source !== undefined) return untranslatedIn(locales, [key], source.scope)
  // Spec: an English locale with no `base` words the package's own keys in the package's English.
  return missingIn(locales, [key]).filter((code) => languageOf(code) !== "en" || !englishLocale().has(key))
}

/** A resource with no name of its own shows its key's, in English, in every other language that has none for it. */
export function unnamed(resource: AnyResource, locales: readonly Locale[]): AppProblem[] {
  const given = resource["~given"]
  if (given === undefined || given.other !== undefined) return []
  const { key, scope } = resource["~catalog"]
  const others = locales.filter((locale) => languageOf(locale.code) !== "en" && isKnown(locale, scope))
  const missing = others
    .filter((locale) => !["one", "other"].every((name) => locale.has(key(name))))
    .map((locale) => locale.code)
  if (missing.length === 0) return []
  return [
    {
      severity: ProblemSeverity.warning,
      code: AppProblemCode.resourceName,
      resource: resource.key,
      key: key("other"),
      locales: missing,
      message: `${resource.key} has no name in ${list(missing)}: it shows "${resource.label(2)}"`,
      suggestion: missing.includes(locales[0]?.code ?? "")
        ? "write its `one` and `other` in defineResource"
        : `give ${list(missing)} its \`one\` and \`other\` with translate(…)`,
    },
  ]
}

type Owner = Pick<AppProblem, "action" | "resource"> & { readonly name: string }

type Definition = {
  readonly owner: Owner
  readonly place: CatalogPlace
  /** Its plain texts, by their path in a catalog. */
  readonly words: ReadonlyMap<string, string>
  /** The paths another check reports. */
  readonly checked?: ReadonlySet<string>
}

const untranslated = (
  { name, ...owner }: Owner,
  text: string,
  key: string,
  missing: readonly string[],
): AppProblem => ({
  severity: ProblemSeverity.warning,
  code: AppProblemCode.untranslatedLabel,
  ...owner,
  key,
  locales: missing,
  message: `${name} shows "${text}" in ${list(missing)}`,
  suggestion: `give ${list(missing)} its own with translate(…)`,
})

const untranslatedOf = ({ owner, place, words, checked }: Definition, locales: readonly Locale[]): AppProblem[] =>
  [...words].flatMap(([path, text]) => {
    if (checked?.has(path) === true) return []
    const key = place.key(path)
    const missing = untranslatedIn(locales, [key, `${key}.label`], place.scope)
    return missing.length === 0 ? [] : [untranslated(owner, text, key, missing)]
  })

// Spec: what an action or a resource may leave out, which `translate`'s types can't tell from what it says.
const outOfTypes = /^(?:description|confirm\.\w+|success|error(?:\..+)?|submit\.\w+|summary|newRows)$/u

const unusedOf = ({ owner, place, words }: Definition, translations: readonly Translation[]): AppProblem[] => {
  const { name, ...by } = owner
  const base = place.key("")
  return translations.flatMap(({ language, words: translated }) =>
    [...translated.keys()].flatMap((key) => {
      const path = key.startsWith(base) ? key.slice(base.length) : ""
      if (!outOfTypes.test(path) || words.has(path)) return []
      return [
        {
          severity: ProblemSeverity.warning,
          code: AppProblemCode.unusedTranslation,
          ...by,
          key,
          locales: [language],
          message: `${name} writes no ${path} of its own, and its ${language} translation gives one`,
          suggestion: `write it in the definition too, or take it out of the translation`,
        },
      ]
    }),
  )
}

type UsedValues = Map<AnyValues, { name: string; keys: ((value: string) => string)[] }>

function addValues(fields: Fields, owner: string, place: CatalogPlace, into: UsedValues, under = "") {
  for (const [name, field] of Object.entries(fields)) {
    const said = saidOf(field)
    const path = `${under}${name}`
    const values = valuesIn(said)
    if (values !== undefined) {
      const used = into.get(values) ?? { name: `${owner}.${path}`, keys: [] }
      used.keys.push((value) => place.key(`values.${path}.${value}`))
      into.set(values, used)
    }
    addValues(said.fields ?? {}, owner, place, into, `${path}.`)
  }
}

function untranslatedValues(used: UsedValues, locales: readonly Locale[]): AppProblem[] {
  return [...used].flatMap(([values, { name, keys }]) =>
    values.list.filter(isString).flatMap((value) => {
      const text = values["~given"](value)
      if (!isString(text)) return []
      const { key, scope } = values["~catalog"]
      // Spec: a field may word them for itself, so a language has them when it has every place's, or their own.
      const places = keys.length === 0 ? [[key(value)]] : keys.map((at) => [key(value), at(value)])
      const missing = [...new Set(places.flatMap((each) => untranslatedIn(locales, each, scope)))]
      return missing.length === 0 ? [] : [untranslated({ name }, text, key(value), missing)]
    }),
  )
}

type Placed = { readonly "~catalog": CatalogPlace }
type PlacedWords = Placed & { readonly "~source": Readonly<Record<string, string>> }
type PlacedSettings = Placed & {
  readonly id: string
  readonly options: { readonly label?: unknown; readonly inputFields: Fields }
}

const isPlaced = (value: unknown): value is Placed => isRecord(value) && isRecord(value["~catalog"])
const isWords = (value: unknown): value is PlacedWords => isPlaced(value) && "~source" in value
const isSettings = (value: unknown): value is PlacedSettings =>
  isPlaced(value) &&
  "storage" in value &&
  "options" in value &&
  isRecord(value.options) &&
  "inputFields" in value.options

const unseenLanguages = (translations: readonly Translation[], locales: readonly Locale[]): AppProblem[] =>
  translations.length === 0 || locales.length > 0
    ? []
    : [
        {
          severity: ProblemSeverity.warning,
          code: AppProblemCode.wordModules,
          message: `the app has translations to ${list([...new Set(translations.map(({ language }) => language))])} and no language to check them in`,
          suggestion: "give defineApp its locales, or export them from the module that makes them",
        },
      ]

const fieldsAndFilters = (resource: AnyResource): Readonly<Record<string, AnyField>> => ({
  ...resource.fields,
  ...resource.filterFields,
})

/**
 * The words a language lacks, and the ones it gives to what doesn't say them. `labelled` are the paths of a resource's
 * labels checked apart.
 */
export function wordProblems(
  app: AnyApp,
  locales: readonly Locale[],
  {
    modules = {},
    labelled,
  }: { modules?: WordModules | undefined; labelled: (resource: AnyResource) => ReadonlySet<string> },
): AppProblem[] {
  const exported = exportsOf(modules)
  const translations = translationsIn(modules)
  const used: UsedValues = new Map()
  for (const { name, value } of exported) if (isValues(value)) used.set(value, { name, keys: [] })

  const actions = app.actions.map((action: AnyAction): Definition => {
    const place = action["~catalog"]
    addValues(action.options.inputFields ?? {}, action.id, place, used)
    return { owner: { action: action.id, name: action.id }, place, words: actionSourceWords(action) }
  })
  const resources = app.resources.flatMap((resource): Definition[] => {
    const place = resource["~catalog"]
    const given = resource["~given"]
    addValues(fieldsAndFilters(resource), resource.key, place, used)
    if (given === undefined) return []
    const owner = { resource: resource.key, name: resource.key }
    return [{ owner, place, words: resourceSourceWords(given), checked: labelled(resource) }]
  })
  const apart = [...new Map(exported.map(({ name, value }) => [value, name]))].flatMap(
    ([value, name]): Definition[] => {
      if (isWords(value))
        return [{ owner: { name }, place: value["~catalog"], words: new Map(Object.entries(value["~source"])) }]
      if (!isSettings(value)) return []
      const place = value["~catalog"]
      addValues(value.options.inputFields, value.id, place, used)
      return [{ owner: { name }, place, words: settingsSourceWords(value.options) }]
    },
  )
  return [
    ...unseenLanguages(translations, locales),
    ...[...actions, ...resources, ...apart].flatMap((definition) => untranslatedOf(definition, locales)),
    ...untranslatedValues(used, locales),
    ...[...actions, ...resources].flatMap((definition) => unusedOf(definition, translations)),
  ]
}
