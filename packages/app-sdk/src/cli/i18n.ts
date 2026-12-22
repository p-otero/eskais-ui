import { resolve } from "node:path"
import { parseArgs } from "node:util"

import { ProblemSeverity } from "../app/check-app.ts"
import { checkI18n, referenceCode, type Problem } from "./i18n-check.ts"
import { findCatalogDirs, readCatalogSet, shippedCatalogs } from "./i18n-files.ts"
import { scanKeys } from "./i18n-keys.ts"
import { counted } from "./words.ts"

export const i18nUsage = `app-sdk i18n check [--messages <dir>]… [--src <dir>]… [--default <code>] [--max-action-words <n>] [--strict] [--json]

Checks the app's catalogs (one <code>.json per language in each --messages folder; by default every messages/,
locales/ or i18n/ folder under the project) and the msg("…") and t("…") keys under --src (default the project):
missing and orphan keys between languages, keys no catalog has (a next-intl t with its namespace), ICU syntax, placeholders that differ, words the
package already ships (std.*, stdField.*), short texts worded in several places and, with --max-action-words,
long action labels. Exits 1 on an error, or on a warning with --strict, and 0 in an app with no catalog, whose
words are in its definitions: app-sdk check reads those.`

const parsePositive = (value: string | undefined) => {
  if (value === undefined) return undefined
  const count = Number(value)
  return Number.isInteger(count) && count > 0 ? count : Number.NaN
}

function line(problem: Problem) {
  const where = problem.line === undefined ? (problem.file ?? "") : `${problem.file ?? ""}:${String(problem.line)}`
  const head = `  ${problem.severity.padEnd(7)} ${problem.code.padEnd(18)} ${problem.message}`
  const tail = [
    where === "" ? undefined : `    at ${where}`,
    problem.suggestion === undefined ? undefined : `    → ${problem.suggestion}`,
  ]
  return [head, ...tail.filter((part) => part !== undefined)].join("\n")
}

export type CheckArgs = {
  messages?: readonly string[]
  src?: readonly string[]
  reference?: string
  maxActionWords?: number
  strict?: boolean
}

export type I18nReport = {
  ok: boolean
  errors: number
  warnings: number
  keysInCode: number
  catalogs: { dir: string; reference: string | undefined; locales: string[] }[]
  problems: Problem[]
}

/** Every problem of the project's catalogs and keys; `undefined` when it has no catalog. */
export function checkProject(args: CheckArgs, cwd: string): I18nReport | undefined {
  const dirs = args.messages?.map((dir) => resolve(cwd, dir)) ?? findCatalogDirs(cwd)
  if (dirs.length === 0) return undefined
  const problems: Problem[] = []
  const sets = dirs.map((dir) => readCatalogSet(dir, cwd, problems))
  const { uses, parts } = scanKeys(args.src ?? ["."], cwd)
  problems.push(
    ...checkI18n({
      sets,
      uses,
      parts,
      shipped: shippedCatalogs(),
      options: {
        ...(args.reference === undefined ? {} : { reference: args.reference }),
        ...(args.maxActionWords === undefined ? {} : { maxActionWords: args.maxActionWords }),
      },
    }),
  )
  const errors = problems.filter((problem) => problem.severity === ProblemSeverity.error).length
  const warnings = problems.length - errors
  const catalogs = sets.map((set) => ({
    dir: set.dir,
    reference: referenceCode(set, args.reference),
    locales: set.locales.map((locale) => locale.code),
  }))
  const ok = errors === 0 && (args.strict !== true || warnings === 0)
  return { ok, errors, warnings, keysInCode: uses.length, catalogs, problems }
}

export function i18nCheck(args: readonly string[], cwd: string, log: (line: string) => void): number {
  const { values } = parseArgs({
    args: [...args],
    options: {
      messages: { type: "string", multiple: true },
      src: { type: "string", multiple: true },
      default: { type: "string" },
      "max-action-words": { type: "string" },
      strict: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  })
  const maxActionWords = parsePositive(values["max-action-words"])
  if (Number.isNaN(maxActionWords)) {
    log(i18nUsage)
    return 2
  }
  const report = checkProject(
    {
      strict: values.strict,
      ...(values.messages === undefined ? {} : { messages: values.messages }),
      ...(values.src === undefined ? {} : { src: values.src }),
      ...(values.default === undefined ? {} : { reference: values.default }),
      ...(maxActionWords === undefined ? {} : { maxActionWords }),
    },
    cwd,
  )
  if (report === undefined) {
    log(
      "No catalog found, so there's nothing to check: the app keeps no <code>.json in messages/, locales/ or i18n/ (or pass --messages <dir>).",
    )
    return 0
  }
  if (values.json) {
    log(JSON.stringify(report, null, 2))
    return report.ok ? 0 : 1
  }
  const { errors, warnings } = report
  for (const set of report.catalogs) log(`${set.dir}/ (${set.locales.join(", ")})`)
  for (const problem of report.problems) log(line(problem))
  log(
    `${counted(errors, "error", "errors")}, ${counted(warnings, "warning", "warnings")}, ${String(report.keysInCode)} keys in code`,
  )
  return report.ok ? 0 : 1
}
