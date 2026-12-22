import { isRecord, isString } from "../core/guards.ts"
import { flattenInto } from "./catalog.ts"

const placesBesideLabels = {
  description: "descriptions",
  placeholder: "placeholders",
  empty: "empty",
  allLabel: "allLabels",
  tokens: "tokens",
  values: "values",
  suggestions: "values",
} as const

type Paths = Map<string, string>

function put(words: unknown, path: string, into: Paths) {
  flattenInto({ [path]: words }, "", into)
}

function fieldPaths(words: unknown, path: string, into: Paths) {
  if (!isRecord(words)) {
    put(words, `fields.${path}`, into)
    return
  }
  put(words.label, `fields.${path}`, into)
  for (const [name, place] of Object.entries(placesBesideLabels)) put(words[name], `${place}.${path}`, into)
  eachField(words.fields, `${path}.`, into)
}

function eachField(words: unknown, under: string, into: Paths) {
  if (isRecord(words)) for (const [key, field] of Object.entries(words)) fieldPaths(field, `${under}${key}`, into)
}

function groupPaths(groups: Readonly<Record<string, unknown>>, into: Paths) {
  for (const [id, group] of Object.entries(groups)) {
    put(isRecord(group) ? group.label : group, `groups.${id}`, into)
    if (isRecord(group)) put(group.description, `groupDescriptions.${id}`, into)
  }
}

type Part = (words: Readonly<Record<string, unknown>>, into: Paths) => void

const parts = new Map<string, Part>([
  [
    "fields",
    (words, into) => {
      eachField(words, "", into)
    },
  ],
  [
    "related",
    (words, into) => {
      eachField(words, "", into)
    },
  ],
  ["groups", groupPaths],
  [
    "submit",
    ({ create, update }, into) => {
      put(create, "submit.create", into)
      put(update, "submit.edit", into)
    },
  ],
  [
    "summary",
    ({ line, stats }, into) => {
      put(line, "summary", into)
      eachField(stats, "summary.", into)
    },
  ],
])

/** The words of a definition or of its translation, shaped as the definition is, by their path in a catalog. */
export function wordPaths(words: unknown): ReadonlyMap<string, string> {
  const into: Paths = new Map()
  if (!isRecord(words)) return into
  for (const [key, value] of Object.entries(words)) {
    const part = isString(value) ? undefined : parts.get(key)
    if (part !== undefined && isRecord(value)) part(value, into)
    else put(value, key, into)
  }
  return into
}
