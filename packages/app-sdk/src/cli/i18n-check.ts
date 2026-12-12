import { valuesOf } from "../core/guards.ts"
import { formatMessage, messageArguments } from "../i18n/format.ts"
import { std, stdField, stdState } from "../i18n/standard.ts"

export const Severity = { error: "error", warning: "warning" } as const
export type Severity = (typeof Severity)[keyof typeof Severity]

export const ProblemCode = {
  invalidCatalog: "invalid-catalog",
  missing: "missing",
  orphan: "orphan",
  unknownKey: "unknown-key",
  syntax: "icu-syntax",
  placeholders: "placeholders",
  standardDuplicate: "standard-duplicate",
  repeated: "repeated",
  longAction: "long-action",
  machineTranslation: "machine-translation",
} as const
export type ProblemCode = (typeof ProblemCode)[keyof typeof ProblemCode]

export type Problem = {
  severity: Severity
  code: ProblemCode
  message: string
  key?: string
  keys?: readonly string[]
  locale?: string
  file?: string
  line?: number
  suggestion?: string
}

/** A message a provider translated (`app-sdk i18n translate`), from `source`, the default language's text then. */
export type MachineMark = { source: string; provider: string }

/** One locale's messages, flattened to dotted keys, and the machine translations nobody reviewed yet. */
export type LocaleCatalog = {
  code: string
  file: string
  messages: Readonly<Record<string, string>>
  machine?: Readonly<Record<string, MachineMark>>
}

export type CatalogSet = { dir: string; locales: readonly LocaleCatalog[] }

export type KeyUse = { key: string; file: string; line: number }

export type CheckOptions = {
  /** The locale the others are compared with: `en` when there is one, else the first. */
  reference?: string
  /** Report `resources.<key>.actions.*` and `.submit.*` labels with more words. */
  maxActionWords?: number
  /** A value of at most this many words counts as short for repeats. Default 3. */
  shortWords?: number
}

export type CheckInput = {
  sets: readonly CatalogSet[]
  uses: readonly KeyUse[]
  /** The package's own catalogs by language code. */
  shipped: ReadonlyMap<string, Readonly<Record<string, string>>>
  options?: CheckOptions
}

const standardKeys: readonly string[] = [...valuesOf(std), ...valuesOf(stdField), ...valuesOf(stdState)]

const constantOf = new Map<string, string>([
  ...Object.entries(std).map(([name, key]): [string, string] => [key, `std.${name}`]),
  ...Object.entries(stdField).map(([name, key]): [string, string] => [key, `stdField.${name}`]),
  ...Object.entries(stdState).map(([name, key]): [string, string] => [key, `stdState.${name}`]),
])

const normal = (value: string) => value.replaceAll(/\s+/gu, " ").trim().toLocaleLowerCase()

const wordCount = (text: string) => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length

const quote = (text: string) => JSON.stringify(text)

const shippedFor = (shipped: CheckInput["shipped"], code: string) =>
  shipped.get(code) ?? shipped.get(code.split(/[-_]/u)[0] ?? code)

function referenceOf(set: CatalogSet, wanted: string | undefined): LocaleCatalog | undefined {
  return (
    set.locales.find((locale) => locale.code === wanted) ??
    set.locales.find((locale) => locale.code === "en") ??
    set.locales[0]
  )
}

function argumentsOf(message: string): readonly string[] | Error {
  try {
    return messageArguments(message)
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

function sample(message: string, names: readonly string[]) {
  return formatMessage(message, Object.fromEntries(names.map((name) => [name, 1])))
}

const argumentList = (values: readonly string[]) =>
  values.length === 0 ? "none" : values.map((value) => `{${value}}`).join(" ")

function syntaxAndPlaceholders(set: CatalogSet, reference: LocaleCatalog, problems: Problem[]) {
  const referenceArguments = new Map<string, readonly string[]>()
  for (const locale of [reference, ...set.locales.filter((other) => other !== reference)]) {
    for (const [key, message] of Object.entries(locale.messages)) {
      const names = argumentsOf(message)
      if (names instanceof Error) {
        problems.push({
          severity: Severity.error,
          code: ProblemCode.syntax,
          key,
          locale: locale.code,
          file: locale.file,
          message: `${key} isn't valid ICU MessageFormat: ${names.message}`,
        })
        continue
      }
      if (locale === reference) {
        referenceArguments.set(key, names)
        continue
      }
      const expected = referenceArguments.get(key)
      if (expected === undefined || expected.join(",") === names.join(",")) continue
      problems.push({
        severity: Severity.error,
        code: ProblemCode.placeholders,
        key,
        locale: locale.code,
        file: locale.file,
        message: `${key} takes ${argumentList(names)} in ${locale.code} and ${argumentList(expected)} in ${reference.code}`,
      })
    }
  }
}

const onlySomeLanguages = (key: string) => key === "gender" || key.endsWith(".gender")

function missingAndOrphans(set: CatalogSet, reference: LocaleCatalog, problems: Problem[]) {
  for (const locale of set.locales) {
    if (locale === reference) continue
    for (const key of Object.keys(reference.messages)) {
      if (key in locale.messages || onlySomeLanguages(key)) continue
      problems.push({
        severity: Severity.error,
        code: ProblemCode.missing,
        key,
        locale: locale.code,
        file: locale.file,
        message: `${key} is in ${reference.code} and not in ${locale.code}`,
      })
    }
    for (const key of Object.keys(locale.messages)) {
      if (key in reference.messages || onlySomeLanguages(key)) continue
      problems.push({
        severity: Severity.error,
        code: ProblemCode.orphan,
        key,
        locale: locale.code,
        file: locale.file,
        message: `${key} is in ${locale.code} and not in ${reference.code}`,
        suggestion: `add it to ${reference.code} or delete it from ${locale.code}`,
      })
    }
  }
}

function standardKeysByWord(shipped: Readonly<Record<string, string>>) {
  const byValue = new Map<string, string[]>()
  for (const key of standardKeys) {
    const value = shipped[key]
    if (value === undefined) continue
    const found = byValue.get(normal(value)) ?? []
    found.push(key)
    byValue.set(normal(value), found)
  }
  return byValue
}

const resourceField = /^resources\.[^.]+\.fields\.(.+)$/u
const resourceName = /^resources\.[^.]+\.(?:one|other|gender|create)$/u
const resourceAction = /^resources\.[^.]+\.actions\./u

function duplicateFix(key: string, field: string | undefined, standard: string) {
  if (field !== undefined) return `delete it: a resource's field falls back to fields.${field}`
  const constant = constantOf.get(standard) ?? quote(standard)
  if (resourceAction.test(key)) return `delete it and give the action label: msg(${constant})`
  return `delete it and use msg(${constant})`
}

function standardDuplicates(set: CatalogSet, input: CheckInput, problems: Problem[]): Set<string> {
  const comparable = set.locales.flatMap((locale) => {
    const shipped = shippedFor(input.shipped, locale.code)
    return shipped ? [{ locale, shipped, words: standardKeysByWord(shipped) }] : []
  })
  const reported = new Set<string>()
  const first = comparable[0]
  if (first === undefined) return reported
  for (const key of Object.keys(first.locale.messages)) {
    if (first.shipped[key] !== undefined || resourceName.test(key)) continue
    const field = resourceField.exec(key)?.[1]
    const candidates =
      field !== undefined
        ? [`fields.${field}`].filter((common) => standardKeys.includes(common))
        : (first.words.get(normal(first.locale.messages[key] ?? "")) ?? [])
    const matching = candidates.filter((standard) =>
      comparable.every(({ locale, shipped }) => {
        const own = locale.messages[key]
        const word = shipped[standard]
        return own !== undefined && word !== undefined && normal(own) === normal(word)
      }),
    )
    if (matching.length === 0) continue
    reported.add(key)
    const value = first.locale.messages[key] ?? ""
    const names = matching.map((standard) => `${standard} (${constantOf.get(standard) ?? standard})`).join(" or ")
    problems.push({
      severity: Severity.warning,
      code: ProblemCode.standardDuplicate,
      key,
      file: first.locale.file,
      message: `${key} repeats the shipped word of ${names}: ${quote(value)} in ${comparable.map(({ locale }) => locale.code).join(", ")}`,
      suggestion: duplicateFix(key, field, matching[0] ?? ""),
    })
  }
  return reported
}

const namespaceOf = (key: string) => key.slice(0, Math.max(0, key.lastIndexOf(".")))

function repeats(
  set: CatalogSet,
  reference: LocaleCatalog,
  input: CheckInput,
  skip: ReadonlySet<string>,
  problems: Problem[],
) {
  const short = input.options?.shortWords ?? 3
  const shipped = shippedFor(input.shipped, reference.code) ?? {}
  const shippedValues = new Set(
    standardKeys.flatMap((key) => (shipped[key] === undefined ? [] : [normal(shipped[key])])),
  )
  const groups = new Map<string, string[]>()
  for (const [key, value] of Object.entries(reference.messages)) {
    if (skip.has(key) || shipped[key] !== undefined || value.includes("{") || wordCount(value) > short) continue
    if (wordCount(value) === 0 || shippedValues.has(normal(value))) continue
    const words = set.locales.map((locale) => locale.messages[key])
    if (words.some((word) => word === undefined)) continue
    const signature = words.map((word) => normal(word ?? "")).join("\u0000")
    const keys = groups.get(signature) ?? []
    keys.push(key)
    groups.set(signature, keys)
  }
  for (const keys of groups.values()) {
    if (new Set(keys.map(namespaceOf)).size < 2) continue
    const value = reference.messages[keys[0] ?? ""] ?? ""
    problems.push({
      severity: Severity.warning,
      code: ProblemCode.repeated,
      keys,
      locale: reference.code,
      file: reference.file,
      message: `${quote(value)} has ${String(keys.length)} keys with the same words in every language: ${keys.join(", ")}`,
      suggestion: "keep one key and use it from every place, so a translator words it once",
    })
  }
}

const actionLabel = /^resources\.[^.]+\.(actions|submit)\./u

function longActions(set: CatalogSet, max: number, problems: Problem[]) {
  for (const locale of set.locales) {
    for (const [key, message] of Object.entries(locale.messages)) {
      if (!actionLabel.test(key)) continue
      const names = argumentsOf(message)
      if (names instanceof Error) continue
      const count = wordCount(sample(message, names))
      if (count <= max) continue
      problems.push({
        severity: Severity.error,
        code: ProblemCode.longAction,
        key,
        locale: locale.code,
        file: locale.file,
        message: `${key} has ${String(count)} words in ${locale.code}: ${quote(message)}`,
        suggestion: `name the action with a verb in at most ${String(max)} words, and explain the rest in its confirmation`,
      })
    }
  }
}

function machineTranslations(set: CatalogSet, reference: LocaleCatalog, problems: Problem[]) {
  for (const locale of set.locales) {
    const keys = Object.keys(locale.machine ?? {}).filter((key) => key in locale.messages)
    if (keys.length === 0) continue
    const changed = keys.filter((key) => locale.machine?.[key]?.source !== reference.messages[key])
    problems.push({
      severity: Severity.warning,
      code: ProblemCode.machineTranslation,
      keys,
      locale: locale.code,
      file: locale.file,
      message: `${String(keys.length)} machine translation${keys.length === 1 ? "" : "s"} in ${locale.code} nobody reviewed: ${keys.join(", ")}${changed.length === 0 ? "" : `; ${reference.code} changed since for ${changed.join(", ")}`}`,
      suggestion: `review each one, then delete its entry from ${locale.code}.meta.json`,
    })
  }
}

function unknownKeys(input: CheckInput, problems: Problem[]) {
  const known = (key: string) =>
    input.sets.some((set) => set.locales.some((locale) => key in locale.messages)) ||
    [...input.shipped.values()].some((messages) => key in messages)
  for (const use of input.uses) {
    if (known(use.key)) continue
    problems.push({
      severity: Severity.error,
      code: ProblemCode.unknownKey,
      key: use.key,
      file: use.file,
      line: use.line,
      message: `${use.key} is used in code and no catalog has it`,
    })
  }
}

/** Checks catalogs against each other, the package's words and the keys code uses. Deterministic, with no I/O. */
export function checkI18n(input: CheckInput): Problem[] {
  const problems: Problem[] = []
  for (const set of input.sets) {
    const reference = referenceOf(set, input.options?.reference)
    if (reference === undefined) continue
    missingAndOrphans(set, reference, problems)
    syntaxAndPlaceholders(set, reference, problems)
    const duplicates = standardDuplicates(set, input, problems)
    repeats(set, reference, input, duplicates, problems)
    if (input.options?.maxActionWords !== undefined) longActions(set, input.options.maxActionWords, problems)
    machineTranslations(set, reference, problems)
  }
  unknownKeys(input, problems)
  return problems
}

export function referenceCode(set: CatalogSet, wanted: string | undefined): string | undefined {
  return referenceOf(set, wanted)?.code
}
