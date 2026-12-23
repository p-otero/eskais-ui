import { wordPaths } from "./word-paths.ts"
import type { Mistake, TranslationOf } from "./words.ts"

/** Where a definition's words go in a catalog. */
export type CatalogPlace = {
  /** What a language loads its words with: `defineLocale(…, { words: { customers: () => import(…) } })`. */
  readonly scope: string | undefined
  /** The catalog key of one of its words: `resources.customers.fields.name` for `fields.name`. */
  key(path: string): string
}

/** What carries words a catalog can translate: a resource, a `defineValues`, a `defineWords`, an action. */
export type Worded = {
  /** Its words in the source language, whose shape a translation has. */
  readonly "~words": unknown
  readonly "~catalog": CatalogPlace
}

type IsEmpty<Part> = [keyof Part] extends [never] ? true : false

type Needed<Shape> = {
  readonly [K in keyof Shape as IsEmpty<Shape[K]> extends true ? never : K]: Shape[K]
} & {
  readonly [K in keyof Shape as IsEmpty<Shape[K]> extends true ? K : never]?: Shape[K]
}

/**
 * The words a translation of `W` gives: every label its definition has, its other words where it says them, and no
 * other. An action without input has no `fields`.
 */
export type WordsOf<W> = W extends { readonly "~words": infer Shape } ? Needed<Shape> : never

// Spec: a field takes its label alone, or an object with its other words, so what was given says which one to check.
type ExactWord<Shape, T> = T extends string
  ? [Extract<Shape, string>] extends [never]
    ? Shape
    : string
  : Exactly<Exclude<Shape, string>, T>

type Exactly<Shape, T> = {
  readonly [K in keyof T]: K extends keyof Shape
    ? ExactWord<NonNullable<Shape[K]>, T[K]>
    : Mistake<`The definition has no word "${K & string}"`>
}

type Checked<W, T> = W extends { readonly "~source": infer S extends Readonly<Record<string, string>> }
  ? TranslationOf<S, T>
  : Exactly<WordsOf<W>, T>

/** One definition's words in another language, for `defineLocale`'s `words`. */
export type Translation = {
  readonly language: string
  /** By catalog key. */
  readonly words: ReadonlyMap<string, string>
}

/**
 * A definition's words in another language, in the definition's own shape: a resource's, an action's, settings', a
 * `defineValues`' values, or the sentences of a `defineWords`, each with the source's placeholders. A field takes its
 * label, or `{ label, description, placeholder… }` and, for lines or a group, its `fields`. A missing label, or a word
 * the definition doesn't have, fails in the compiler; `app-sdk check` warns of any other word a language lacks.
 */
export function translate<W extends Worded, const T extends WordsOf<W>>(
  of: W,
  language: string,
  words: T & Checked<W, T>,
): Translation {
  const { key } = of["~catalog"]
  return Object.freeze({ language, words: new Map([...wordPaths(words)].map(([path, text]) => [key(path), text])) })
}
