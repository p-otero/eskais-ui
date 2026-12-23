import { warnInDevelopment } from "../core/development.ts"
import type { Locale } from "./define-locale.ts"
import type { Translation } from "./translate.ts"

/** A scope's words in one language, as its module exports them: `export default [translate(customers, "es", {…})]`. */
export type ScopeLoader = () => Promise<{ readonly default: readonly Translation[] }>

/** The words a language loads with what shows them, by scope: a resource's key, or a `defineWords`' name. */
export type LocaleScopes = {
  readonly names: readonly string[]
  /** Every scope, or these, for a server or a test that words text before it renders; one that failed loads again. */
  load(names?: readonly string[]): Promise<void>
  /** Starts loading `name`; `undefined` when it has nothing left to wait for. */
  pending(name: string): Promise<void> | undefined
  /** Whether `name`'s words are here, so one the language lacks isn't on its way. */
  loaded(name: string): boolean
  /** Starts loading what's left when nothing is on its way: for words that don't know their scope. */
  loadRest(): void
  /** The language with every word loaded so far: a new object after each load, so what's kept per locale is made again. */
  latest(): Locale
  subscribe(listener: () => void): () => void
}

type ScopesOptions = {
  code: string
  loaders: Readonly<Record<string, ScopeLoader>>
  /** The language under this one, whose scopes load with it. */
  base: LocaleScopes | undefined
  /** Keeps a scope's words. */
  add: (words: ReadonlyMap<string, string>) => void
  view: () => Locale
  /** Tells whatever follows the app's language. */
  changed: () => void
}

const languageOf = (code: string) => code.split("-")[0]?.toLowerCase()

export function createScopes({ code, loaders, base, add, view, changed }: ScopesOptions): LocaleScopes {
  const names = [...new Set([...Object.keys(loaders), ...(base?.names ?? [])])]
  const settled = new Set<string>()
  const failed = new Set<string>()
  const loading = new Map<string, Promise<void>>()
  const listeners = new Set<() => void>()
  let shown: Locale | undefined

  function refresh() {
    shown = undefined
    for (const listener of listeners) listener()
    changed()
  }
  base?.subscribe(refresh)

  async function read(name: string) {
    const own = Object.hasOwn(loaders, name) ? loaders[name] : undefined
    try {
      const under = base?.names.includes(name) === true ? base.load([name]) : undefined
      const module = await own?.()
      await under
      for (const translation of module?.default ?? []) {
        if (languageOf(translation.language) !== languageOf(code))
          throw new TypeError(`The words of "${name}" for "${code}" are translated to "${translation.language}".`)
        add(translation.words)
      }
      failed.delete(name)
    } catch (error) {
      failed.add(name)
      warnInDevelopment(`The "${name}" words of "${code}" didn't load, so its source words show: ${String(error)}`)
    }
    settled.add(name)
    loading.delete(name)
    refresh()
  }

  function pending(name: string): Promise<void> | undefined {
    if (settled.has(name) || !names.includes(name)) return undefined
    const known = loading.get(name)
    if (known) return known
    const started = read(name)
    loading.set(name, started)
    return started
  }

  return {
    names,
    async load(wanted = names) {
      for (const name of wanted) if (failed.has(name)) settled.delete(name)
      await Promise.all(wanted.flatMap((name) => pending(name) ?? []))
    },
    pending,
    loaded: (name) => settled.has(name) && !failed.has(name),
    loadRest() {
      if (loading.size === 0) for (const name of names) void pending(name)
    },
    latest: () => (shown ??= view()),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const shownScopes = new Set<string>()

/** `scope` has shown, so a switch of language loads its words first; starts loading them in `locale`. */
export function showScope(locale: Locale | undefined, scope: string): Promise<void> | undefined {
  shownScopes.add(scope)
  return locale?.scopes?.pending(scope)
}

/** The words `locale` still needs for what has already shown; `undefined` when it has them all. */
export function shownWords(locale: Locale): Promise<unknown> | undefined {
  const waits = [...shownScopes].flatMap((scope) => locale.scopes?.pending(scope) ?? [])
  return waits.length === 0 ? undefined : Promise.all(waits)
}

/** `locale` with the words it has loaded since. */
export const latestOf = (locale: Locale): Locale => locale.scopes?.latest() ?? locale

/** `locale` with all its words, for a server, which words text before anything shows. */
export async function wholeLocale(locale: Locale): Promise<Locale> {
  await locale.scopes?.load()
  return latestOf(locale)
}
