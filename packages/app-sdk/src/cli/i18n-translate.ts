import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { isRecord, isString } from "../core/guards.ts"
import { messageArguments } from "../i18n/format.ts"
import { referenceCode, type CatalogSet, type LocaleCatalog, type MachineMark, type Problem } from "./i18n-check.ts"
import { addMessages, findCatalogDirs, readCatalogSet, writeMachineMarks } from "./i18n-files.ts"
import { askProvider, providerLabel, ProviderTask, type AuditRequest, type TranslateRequest } from "./provider.ts"

export const translateUsage = `app-sdk i18n translate --to <code,…> --provider <command|url> [--messages <dir>]… [--default <code>] [--batch <n>] [--timeout <ms>] [--dry-run] [--json]

Fills the keys the default language has and each --to catalog lacks, asking --provider: a command that reads the
request as JSON on its standard input and prints the answer, or an http(s) endpoint that takes it as a POST. Nothing
leaves without one. A translation must be valid ICU with the default language's placeholders and tags, or it is
rejected and the key stays missing. Each one written is listed in <code>.meta.json beside its catalog until a person
reviews it and deletes the entry; i18n check warns about the ones left. Exits 1 when a translation was rejected or the
provider failed.`

export const auditUsage = `app-sdk i18n audit [--to <code,…>] [--ai --provider <command|url>] [--messages <dir>]… [--default <code>] [--batch <n>] [--timeout <ms>] [--json]

Prints suggestions on the translations, and never writes: texts much longer than the default language's where a
button or label may cut them and, with --ai, what the provider finds in tone, register or length. A suggestion that
breaks the placeholders is marked. Exits 1 only when the provider failed.`

const onlySomeLanguages = (key: string) => key === "gender" || key.endsWith(".gender")

function argumentsOf(message: string): readonly string[] | undefined {
  try {
    return messageArguments(message)
  } catch {
    return undefined
  }
}

const tagsOf = (message: string) =>
  [...message.matchAll(/<\/?([A-Za-z][\w-]*)\s*\/?>/gu)].map((tag) => tag[0]).toSorted()

/** Why `translation` can't stand for `source`: broken ICU, other placeholders, other tags; `undefined` when it can. */
export function placeholderProblem(source: string, translation: string): string | undefined {
  const expected = argumentsOf(source) ?? []
  const found = argumentsOf(translation)
  if (found === undefined) return "isn't valid ICU MessageFormat"
  if (found.join(",") !== expected.join(","))
    return `takes ${found.map((name) => `{${name}}`).join(" ") || "no placeholder"} instead of ${expected.map((name) => `{${name}}`).join(" ") || "none"}`
  if (tagsOf(translation).join() !== tagsOf(source).join()) return "changes the tags"
  return undefined
}

const parsePositive = (value: string | undefined, fallback: number) => {
  if (value === undefined) return fallback
  const count = Number(value)
  return Number.isInteger(count) && count > 0 ? count : Number.NaN
}

const codesOf = (values: readonly string[] | undefined) =>
  [...new Set((values ?? []).flatMap((value) => value.split(",")).map((code) => code.trim()))].filter(
    (code) => code !== "",
  )

function inTurn<Item, Result>(items: readonly Item[], run: (item: Item) => Promise<Result>): Promise<Result[]> {
  return items.reduce<Promise<Result[]>>(
    (done, item) => done.then(async (results) => [...results, await run(item)]),
    Promise.resolve([]),
  )
}

function chunks<Item>(items: readonly Item[], size: number): Item[][] {
  const result: Item[][] = []
  for (let at = 0; at < items.length; at += size) result.push(items.slice(at, at + size))
  return result
}

function readSets(messages: readonly string[] | undefined, cwd: string) {
  const dirs = messages?.map((dir) => resolve(cwd, dir)) ?? findCatalogDirs(cwd)
  const problems: Problem[] = []
  const sets = dirs.map((dir) => ({ dir, set: readCatalogSet(dir, cwd, problems) }))
  return { sets, problems }
}

function referenceOf(set: CatalogSet, wanted: string | undefined): LocaleCatalog | undefined {
  const code = referenceCode(set, wanted)
  return set.locales.find((locale) => locale.code === code)
}

function translationsOf(answer: unknown): Record<string, unknown> | string {
  if (!isRecord(answer) || !isRecord(answer.translations))
    return `the answer has no "translations" object: ${JSON.stringify(answer).slice(0, 200)}`
  return answer.translations
}

export type TranslateResult = {
  dir: string
  locale: string
  written: string[]
  rejected: { key: string; reason: string }[]
  /** Keys the provider left out of its answer. */
  unanswered: string[]
  errors: string[]
}

type TranslateOptions = {
  to: readonly string[]
  provider: string
  reference: string | undefined
  batch: number
  timeout: number
  dryRun: boolean
}

async function translateLocale(
  dir: string,
  set: CatalogSet,
  reference: LocaleCatalog,
  code: string,
  options: TranslateOptions,
): Promise<TranslateResult> {
  const target = set.locales.find((locale) => locale.code === code)
  const existing = target?.messages ?? {}
  const pending = Object.entries(reference.messages).filter(
    ([key, text]) => !(key in existing) && !onlySomeLanguages(key) && argumentsOf(text) !== undefined,
  )
  const result: TranslateResult = { dir: set.dir, locale: code, written: [], rejected: [], unanswered: [], errors: [] }
  const accepted: Record<string, string> = {}
  const answers = await inTurn(chunks(pending, options.batch), async (batch) => {
    const request: TranslateRequest = {
      task: ProviderTask.translate,
      from: reference.code,
      to: code,
      messages: batch.map(([key, text]) => ({ key, text, placeholders: argumentsOf(text) ?? [] })),
    }
    return { batch, answer: await askProvider(options.provider, request, options.timeout) }
  })
  for (const { batch, answer } of answers) {
    if (!answer.ok) {
      result.errors.push(answer.error)
      continue
    }
    const translations = translationsOf(answer.answer)
    if (isString(translations)) {
      result.errors.push(translations)
      continue
    }
    for (const [key, text] of batch) {
      const translation = translations[key]
      if (translation === undefined) {
        result.unanswered.push(key)
        continue
      }
      const problem = isString(translation) ? placeholderProblem(text, translation) : "isn't a string"
      if (problem !== undefined) result.rejected.push({ key, reason: problem })
      else accepted[key] = isString(translation) ? translation : ""
    }
  }
  result.written = Object.keys(accepted)
  if (options.dryRun || result.written.length === 0) return result
  addMessages(join(dir, `${code}.json`), accepted)
  const marks: Record<string, MachineMark> = { ...target?.machine }
  const label = providerLabel(options.provider)
  for (const key of result.written) marks[key] = { source: reference.messages[key] ?? "", provider: label }
  writeMachineMarks(dir, code, marks)
  return result
}

function printTranslate(results: readonly TranslateResult[], dryRun: boolean, log: (line: string) => void) {
  for (const result of results) {
    const verb = dryRun ? "would write" : "wrote"
    const parts = [
      `${String(result.written.length)} ${verb}`,
      `${String(result.rejected.length)} rejected`,
      ...(result.unanswered.length === 0 ? [] : [`${String(result.unanswered.length)} unanswered`]),
    ]
    log(`${result.dir}/${result.locale}.json: ${parts.join(", ")}`)
    for (const { key, reason } of result.rejected) log(`  rejected ${key}: the translation ${reason}`)
    for (const key of result.unanswered) log(`  unanswered ${key}`)
    for (const error of result.errors) log(`  error ${error}`)
  }
}

export async function i18nTranslate(
  args: readonly string[],
  cwd: string,
  log: (line: string) => void,
): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      to: { type: "string", multiple: true },
      provider: { type: "string" },
      messages: { type: "string", multiple: true },
      default: { type: "string" },
      batch: { type: "string" },
      timeout: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  })
  const to = codesOf(values.to)
  const batch = parsePositive(values.batch, 40)
  const timeout = parsePositive(values.timeout, 120_000)
  if (to.length === 0 || values.provider === undefined || Number.isNaN(batch) || Number.isNaN(timeout)) {
    log(translateUsage)
    return 2
  }
  const { sets } = readSets(values.messages, cwd)
  if (sets.length === 0) {
    log("No catalog found: keep one <code>.json per language in messages/ (or pass --messages <dir>).")
    return 1
  }
  const options: TranslateOptions = {
    to,
    provider: values.provider,
    reference: values.default,
    batch,
    timeout,
    dryRun: values["dry-run"],
  }
  const jobs = sets.flatMap(({ dir, set }) => {
    const reference = referenceOf(set, options.reference)
    if (reference === undefined) return []
    return to.filter((wanted) => wanted !== reference.code).map((code) => ({ dir, set, reference, code }))
  })
  const results = await inTurn(jobs, (job) => translateLocale(job.dir, job.set, job.reference, job.code, options))
  const ok = results.every((result) => result.rejected.length === 0 && result.errors.length === 0)
  if (values.json) log(JSON.stringify({ ok, dryRun: options.dryRun, results }, null, 2))
  else printTranslate(results, options.dryRun, log)
  return ok ? 0 : 1
}

export const AuditSource = { length: "length", provider: "provider" } as const
export type AuditSource = (typeof AuditSource)[keyof typeof AuditSource]

export type AuditSuggestion = {
  dir: string
  locale: string
  key: string
  source: AuditSource
  issue: string
  suggestion?: string
  /** The suggestion breaks the placeholders or tags: it says how. */
  breaks?: string
}

const words = (text: string) => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length

/** Spec: a short label (three words or fewer) half again as long as the source may not fit where the source does. */
function tooLong(source: string, translation: string) {
  if (words(source) > 3 || source.includes("{")) return undefined
  const ratio = translation.length / Math.max(source.length, 1)
  return ratio >= 1.5 && translation.length - source.length >= 6 ? ratio : undefined
}

function suggestionsOf(answer: unknown): readonly unknown[] | string {
  if (!isRecord(answer) || !Array.isArray(answer.suggestions))
    return `the answer has no "suggestions" list: ${JSON.stringify(answer).slice(0, 200)}`
  const suggestions: readonly unknown[] = answer.suggestions
  return suggestions
}

type AuditOptions = { to: readonly string[]; provider: string | undefined; batch: number; timeout: number }

async function auditLocale(
  set: CatalogSet,
  reference: LocaleCatalog,
  target: LocaleCatalog,
  options: AuditOptions,
): Promise<{ suggestions: AuditSuggestion[]; errors: string[] }> {
  const pairs = Object.entries(target.messages).flatMap(([key, translation]) => {
    const text = reference.messages[key]
    return text === undefined ? [] : [{ key, text, translation }]
  })
  const suggestions: AuditSuggestion[] = []
  const errors: string[] = []
  const where = { dir: set.dir, locale: target.code }
  for (const { key, text, translation } of pairs) {
    const ratio = tooLong(text, translation)
    if (ratio !== undefined)
      suggestions.push({
        ...where,
        key,
        source: AuditSource.length,
        issue: `${String(Math.round(ratio * 100))}% of the ${reference.code} length ("${text}" → "${translation}"): a button or label may cut it`,
      })
  }
  if (options.provider === undefined) return { suggestions, errors }
  const provider = options.provider
  const answers = await inTurn(chunks(pairs, options.batch), async (batch) => {
    const request: AuditRequest = { task: ProviderTask.audit, from: reference.code, to: target.code, messages: batch }
    return { batch, answer: await askProvider(provider, request, options.timeout) }
  })
  for (const { batch, answer } of answers) {
    if (!answer.ok) {
      errors.push(answer.error)
      continue
    }
    const found = suggestionsOf(answer.answer)
    if (isString(found)) {
      errors.push(found)
      continue
    }
    const asked = new Map(batch.map((pair) => [pair.key, pair]))
    for (const entry of found) {
      if (!isRecord(entry) || !isString(entry.key) || !isString(entry.issue)) continue
      const pair = asked.get(entry.key)
      if (pair === undefined) continue
      const proposed = isString(entry.suggestion) ? entry.suggestion : undefined
      const breaks = proposed === undefined ? undefined : placeholderProblem(pair.text, proposed)
      suggestions.push({
        ...where,
        key: entry.key,
        source: AuditSource.provider,
        issue: entry.issue,
        ...(proposed === undefined ? {} : { suggestion: proposed }),
        ...(breaks === undefined ? {} : { breaks }),
      })
    }
  }
  return { suggestions, errors }
}

export async function i18nAudit(args: readonly string[], cwd: string, log: (line: string) => void): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      to: { type: "string", multiple: true },
      ai: { type: "boolean", default: false },
      provider: { type: "string" },
      messages: { type: "string", multiple: true },
      default: { type: "string" },
      batch: { type: "string" },
      timeout: { type: "string" },
      json: { type: "boolean", default: false },
    },
  })
  const batch = parsePositive(values.batch, 40)
  const timeout = parsePositive(values.timeout, 120_000)
  if ((values.ai && values.provider === undefined) || Number.isNaN(batch) || Number.isNaN(timeout)) {
    log(auditUsage)
    return 2
  }
  const { sets } = readSets(values.messages, cwd)
  if (sets.length === 0) {
    log("No catalog found: keep one <code>.json per language in messages/ (or pass --messages <dir>).")
    return 1
  }
  const to = codesOf(values.to)
  const options: AuditOptions = { to, provider: values.ai ? values.provider : undefined, batch, timeout }
  const jobs = sets.flatMap(({ set }) => {
    const reference = referenceOf(set, values.default)
    if (reference === undefined) return []
    return set.locales
      .filter((target) => target !== reference && (to.length === 0 || to.includes(target.code)))
      .map((target) => ({ set, reference, target }))
  })
  const found = await inTurn(jobs, (job) => auditLocale(job.set, job.reference, job.target, options))
  const suggestions = found.flatMap((entry) => entry.suggestions)
  const errors = found.flatMap((entry) => entry.errors)
  if (values.json) log(JSON.stringify({ ok: errors.length === 0, suggestions, errors }, null, 2))
  else {
    for (const entry of suggestions) {
      log(`${entry.dir}/${entry.locale}.json ${entry.key}: ${entry.issue}`)
      if (entry.suggestion !== undefined)
        log(`    → ${entry.suggestion}${entry.breaks === undefined ? "" : ` (rejected: it ${entry.breaks})`}`)
    }
    for (const error of errors) log(`error ${error}`)
    log(`${String(suggestions.length)} suggestion${suggestions.length === 1 ? "" : "s"}; nothing was written`)
  }
  return errors.length === 0 ? 0 : 1
}
