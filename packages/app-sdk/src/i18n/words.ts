import { assumeType } from "../core/assume.ts"
import { formatMessage } from "./format.ts"
import { messageRef, type MessageRef, type Formatted } from "./locale.ts"
import type { CatalogPlace } from "./translate.ts"

type Trim<S extends string> = S extends ` ${infer Rest}` | `\n${infer Rest}`
  ? Trim<Rest>
  : S extends `${infer Rest} ` | `${infer Rest}\n`
    ? Trim<Rest>
    : S

const Branching = { plural: "plural", select: "select", selectordinal: "selectordinal" } as const
type Branching = (typeof Branching)[keyof typeof Branching]

// Spec: ICU nests messages in the branches of a plural or a select, whose own braces aren't placeholders. `Inside` is
// what encloses the text being read, innermost first: `true` for a message, `false` for a choice's branches.
type Read<S extends string, Inside extends readonly boolean[], Found> = S extends `${infer Before}}${infer After}`
  ? Before extends `${string}{${string}`
    ? S extends `${string}{${infer Opened}`
      ? Inside extends readonly [false, ...unknown[]]
        ? Read<Opened, [true, ...Inside], Found>
        : ReadArgument<Opened, Inside, Found>
      : Found
    : Inside extends readonly [boolean, ...infer Outer extends readonly boolean[]]
      ? Read<After, Outer, Found>
      : Found
  : Found

type ReadArgument<S extends string, Inside extends readonly boolean[], Found> = S extends `${infer Name}}${infer After}`
  ? Name extends `${infer Own},${string}`
    ? S extends `${string},${infer Kind},${infer Branches}`
      ? Trim<Kind> extends Branching
        ? Read<Branches, [false, ...Inside], Found | Trim<Own>>
        : Read<After, Inside, Found | Trim<Own>>
      : Read<After, Inside, Found | Trim<Own>>
    : Read<After, Inside, Found | Trim<Name>>
  : Found

/** The placeholders of an ICU sentence, inside its plurals and selects too: `"Refunded {amount}"` is `"amount"`. */
export type Holes<S extends string> = string extends S ? string : Read<S, [true], never>

/** What a placeholder takes: text, a number, another message, or a value that formats itself (`amount(cents)`). */
export type WordValue = string | number | MessageRef | Formatted

type Sentence<S extends string> = [Holes<S>] extends [never]
  ? MessageRef
  : (values: { readonly [K in Holes<S>]: WordValue }) => MessageRef

type Source = Readonly<Record<string, string>>

/** A `defineWords`: each sentence is a message, or a function of its placeholders. */
export type Words<S extends Source> = { readonly [K in keyof S]: Sentence<S[K]> } & {
  readonly "~source": S
  readonly "~words": { readonly [K in keyof S]: string }
  readonly "~catalog": CatalogPlace
}

type SameHoles<S extends string, T extends string> = [Holes<S>] extends [Holes<T>]
  ? [Holes<T>] extends [Holes<S>]
    ? T
    : WrongHoles<S>
  : WrongHoles<S>
type WrongHoles<S extends string> = Mistake<
  [Holes<S>] extends [never] ? "The source has no placeholders" : `Placeholders must be {${Holes<S>}}`
>

// Spec: an object, not the sentence itself. Two literals that never meet turn the whole argument into `never`, and the
// compiler then blames every line instead of the wrong one.
/** What the compiler shows on a wrong word. */
export type Mistake<Why extends string> = { readonly [K in Why]: never }

/** The same sentences in another language, each with the source's placeholders. */
export type TranslationOf<S extends Source, T> = {
  readonly [K in keyof T]: K extends keyof S
    ? T[K] extends string
      ? SameHoles<S[K], T[K]>
      : string
    : Mistake<`The definition has no word "${K & string}"`>
}

/**
 * The sentences of a screen or a module, in the app's source language, under a scope: `words.refunded({ amount })`.
 * Each is a message any text takes, or a function of its ICU placeholders. Another language gives them with
 * `translate(words, "es", {…})`.
 */
export function defineWords<const S extends Source>(scope: string, source: S): Words<S> {
  const message = (name: string, text: string, values?: MessageRef["values"]): MessageRef =>
    Object.freeze({
      [messageRef]: true as const,
      key: `${scope}.${name}`,
      ...(values === undefined ? {} : { values }),
      source: { scope, in: ({ code, timeZone }, given) => formatMessage(text, given, code, timeZone) },
    })
  const sentences = Object.fromEntries(
    Object.entries(source).map(([name, text]) => [
      name,
      text.includes("{") ? (values: MessageRef["values"]) => message(name, text, values) : message(name, text),
    ]),
  )
  const catalog: CatalogPlace = { scope, key: (path) => `${scope}.${path}` }
  // Workaround: each sentence's type is read from its own text, which `Object.fromEntries` can't follow.
  return assumeType<Words<S>>({ ...sentences, "~source": source, "~words": source, "~catalog": catalog })
}
