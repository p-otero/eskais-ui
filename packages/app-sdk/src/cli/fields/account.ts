import { listed } from "./old-resource.ts"
import type { Options, Told } from "./terms.ts"
import type { Expression } from "./project.ts"
import type { FileWriter } from "./writer.ts"

const List = { column: "column", field: "field", filter: "filter" } as const
type List = (typeof List)[keyof typeof List]

type Entry = { readonly list: List; readonly name: string; readonly found: Expression; said: boolean }

/** How a mark begins when what it names decided who sees or changes a value. */
export const protectedMark = "PERMISSION TO REVIEW:"

// Spec: these said who sees or writes a value, so losing one opens it.
const guards = new Set(["can", "hidden", "readOnly"])
const ownKey = new Set(["key"])
const inner = new Set(["fields", "columns"])
const innerGuard = /\b(?:can|hidden|readOnly)\b\s*[:,(]/u
// Spec: `false` is what these are without a word.
const offByDefault = new Set(["sortable", "hidden", "readOnly", "create", "multiple", "transient", "minorUnits", "can"])

const oneLine = (writer: FileWriter, name: string, found: Expression) =>
  `${name}: ${writer.text(found).replaceAll(/\s+/gu, " ")}`

type Left = { readonly name: string; readonly found: Expression }

/** The marks for options a definition had and its new form doesn't write, each with its value. */
export function unsaid(writer: FileWriter, left: readonly Left[], where = "a field"): string[] {
  const isGuard = ({ name, found }: Left) =>
    guards.has(name)
      ? !["true", "false"].includes(writer.text(found))
      : inner.has(name) && innerGuard.test(writer.text(found))
  const words = (each: readonly Left[]) => [...new Set(each.map(({ name, found }) => oneLine(writer, name, found)))]
  const lost = words(left.filter(isGuard))
  const others = words(left.filter((each) => !isGuard(each)))
  return [
    ...(lost.length === 0
      ? []
      : [`${protectedMark} \`${lost.join(", ")}\` protected this value, and ${where} has no place for it.`]),
    ...(others.length === 0
      ? []
      : [`\`${others.join(", ")}\` ${others.length === 1 ? "has" : "have"} no option in ${where}.`]),
  ]
}

/** The marks for every option of a column, a field or a filter that goes nowhere, except those named. */
export const lost = (
  writer: FileWriter,
  options: Options | undefined,
  except: readonly string[] = [],
  where?: string,
) =>
  unsaid(
    writer,
    [...(options ?? [])].flatMap(([name, found]) =>
      ownKey.has(name) || except.includes(name) || (offByDefault.has(name) && writer.text(found) === "false")
        ? []
        : [{ name, found }],
    ),
    where,
  )

/** Every option the old lists gave one key: each is written, or what's left of them becomes a mark. */
export class Account {
  readonly #writer: FileWriter
  readonly #entries: Entry[]

  constructor(writer: FileWriter, told: Told) {
    this.#writer = writer
    this.#entries = Object.values(List).flatMap((list) =>
      [...(told[list] ?? [])].map(([name, found]) => ({
        list,
        name,
        found,
        said: ownKey.has(name) || (offByDefault.has(name) && writer.text(found) === "false"),
      })),
    )
  }

  /** `name` is written as `found`, whichever of the lists gave it the same. */
  said(name: string, found: Expression | undefined) {
    if (found === undefined) return
    const text = this.#writer.text(found)
    for (const entry of this.#entries)
      if (entry.name === name && (entry.found === found || this.#writer.text(entry.found) === text)) entry.said = true
  }

  /** What `list` gave as `name` is written, or says nothing more there. */
  settled(list: List, ...names: readonly string[]) {
    for (const entry of this.#entries) if (entry.list === list && names.includes(entry.name)) entry.said = true
  }

  left(): readonly Entry[] {
    return this.#entries.filter(({ said }) => !said)
  }
}

/** The fields a form gave a record inside the record, by its `fields`. */
export const innerFields = (writer: FileWriter, field: Options | undefined) => {
  const given = field?.get("fields")
  return given === undefined ? [] : listed(writer.project, given)
}
