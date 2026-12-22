import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { Locale } from "../i18n/locale.ts"
import { latestOf } from "../i18n/locale-scopes.ts"
import type { Translation } from "../i18n/translate.ts"
import type { AnyApp } from "./define-app.ts"

/** The modules an app's words are declared and translated in, by the name a problem gives them: their file. */
export type WordModules = Readonly<Record<string, unknown>>

/** What the modules export, each by its name and its file. */
export const exportsOf = (modules: WordModules): readonly { readonly name: string; readonly value: unknown }[] =>
  Object.entries(modules).flatMap(([file, module]) =>
    isRecord(module) ? Object.entries(module).map(([name, value]) => ({ name: `${name} (${file})`, value })) : [],
  )

const isTranslation = (value: unknown): value is Translation =>
  isRecord(value) && isString(value.language) && value.words instanceof Map

export const translationsIn = (modules: WordModules): readonly Translation[] => [
  ...new Set(
    exportsOf(modules)
      .flatMap(({ value }): unknown[] => (Array.isArray(value) ? value : [value]))
      .filter(isTranslation),
  ),
]

const isLocale = (value: unknown): value is Locale =>
  isRecord(value) && isString(value.code) && isFunction(value.t) && isFunction(value.has)

function localesIn(value: unknown): readonly Locale[] {
  if (isLocale(value)) return [value]
  if (Array.isArray(value)) return value.filter(isLocale)
  if (!isRecord(value)) return []
  const listed: unknown = isFunction(value.available) ? Reflect.apply(value.available, value, []) : Object.values(value)
  return Array.isArray(listed) ? listed.filter(isLocale) : []
}

export const languageOf = (code: string) => code.split("-")[0]

/**
 * The app's languages, or the ones its modules export when it has none, with the words each has loaded. The definitions'
 * own goes first: the first that nothing is translated to, which needn't be the app's default.
 */
export function languagesOf(app: AnyApp, modules: WordModules): readonly Locale[] {
  const own = app.locales?.available() ?? exportsOf(modules).flatMap(({ value }) => localesIn(value))
  const byCode = [...new Map(own.map((locale) => [locale.code, latestOf(locale)])).values()]
  const translated = new Set(translationsIn(modules).map(({ language }) => languageOf(language)))
  const source = byCode.find(({ code }) => !translated.has(languageOf(code)))
  return source === undefined ? byCode : [source, ...byCode.filter((locale) => locale !== source)]
}
