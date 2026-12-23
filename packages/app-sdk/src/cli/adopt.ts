import { readdirSync, readFileSync, statSync } from "node:fs"
import { relative, resolve } from "node:path"
import { parseArgs } from "node:util"

import { measuredOn, patternCosts } from "./adopt-costs.ts"
import {
  adoptPieces,
  AdoptPattern,
  findPatterns,
  usesAppSdk,
  type PatternCost,
  type PatternMatch,
} from "./adopt-patterns.ts"
import { skippedFolders } from "./i18n-files.ts"

export const adoptUsage = `app-sdk adopt [<path>…] [--json]

Reads a React project's own code (the paths given, the project by default; never tests, server folders or route
handlers) and says what App SDK could replace: fetches in effects, URL params by hand, hand writes and error bodies,
optimistic updates, TanStack Query hooks, bulk writes, polling, theme toggles, drafts in localStorage, inline role
checks. For each pattern it names the piece, and from the adoption benchmark's measurements the lines it removes, the
bytes it adds, and the DOM tests that can move to createAppTest. A pattern that adds bytes without removing lines
"doesn't pay off yet". It never edits a file, and exits 0 (2 on a usage error).`

/** A pattern across the project: where it shows, the piece that replaces it and what that cost in the benchmark. */
export type AdoptFinding = {
  pattern: AdoptPattern
  piece: string | undefined
  places: readonly { file: string; line: number }[]
  /** `undefined` when the benchmark has no step that replaced it. */
  cost: PatternCost | undefined
  paysOff: boolean | undefined
}

export type AdoptTotal = Omit<PatternCost, "samples">

export type AdoptReport = {
  /** The App SDK version the estimates were measured on. */
  measuredOn: string
  files: number
  /** Whether a file read already imports App SDK. */
  adopted: boolean
  /** The `DataLayer`'s cost, paid once; `undefined` when the project already uses App SDK. */
  floor: PatternCost | undefined
  findings: readonly AdoptFinding[]
  /** The floor and every pattern with a measured cost. */
  total: AdoptTotal
  paysOff: boolean
}

const sourceFile = /\.(?:[cm]?[jt]sx?|html)$/u
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|tests?|e2e)\//u
const serverFile = /(?:^|\/)(?:server|(?:app|pages)\/api)\//u

function sources(paths: readonly string[], cwd: string): string[] {
  const files: string[] = []
  const walk = (path: string) => {
    if (statSync(path).isFile()) {
      if (sourceFile.test(path)) files.push(path)
      return
    }
    for (const entry of readdirSync(path, { withFileTypes: true }))
      if (!skippedFolders.has(entry.name) && !entry.name.startsWith(".")) walk(resolve(path, entry.name))
  }
  for (const path of paths) walk(resolve(cwd, path))
  return [...new Set(files)].toSorted()
}

// Spec: pays off when it removes more lines than it adds, or costs no bytes: the benchmark's rule.
const pays = (cost: Pick<PatternCost, "lines" | "gzip">) => cost.lines < 0 || cost.gzip <= 0

const zero: AdoptTotal = { lines: 0, gzip: 0, raw: 0, registryLines: 0, testsMoved: 0, testMs: 0 }

function add(total: AdoptTotal, cost: PatternCost): AdoptTotal {
  return {
    lines: total.lines + cost.lines,
    gzip: total.gzip + cost.gzip,
    raw: total.raw + cost.raw,
    registryLines: total.registryLines + cost.registryLines,
    testsMoved: Math.round((total.testsMoved + cost.testsMoved) * 10) / 10,
    testMs: total.testMs + cost.testMs,
  }
}

/**
 * What App SDK could replace in the project under `paths`, and what the benchmark measured each replacement to cost.
 * A pattern's cost is for replacing it across the app, as each benchmark step did, whatever the count of places.
 */
export function adoptReport(paths: readonly string[], cwd: string): AdoptReport {
  const files = sources(paths, cwd)
  let adopted = false
  const places = new Map<AdoptPattern, { file: string; line: number }[]>()
  for (const path of files) {
    const file = relative(cwd, path).replaceAll("\\", "/")
    if (testFile.test(file) || serverFile.test(file)) continue
    const source = readFileSync(path, "utf8")
    if (usesAppSdk(source)) {
      adopted = true
      continue
    }
    for (const { pattern, line } of findPatterns(source, file) satisfies PatternMatch[])
      places.set(pattern, [...(places.get(pattern) ?? []), { file, line }])
  }
  const findings = Object.values(AdoptPattern).flatMap((pattern): AdoptFinding[] => {
    const found = places.get(pattern)
    if (found === undefined) return []
    const cost = patternCosts[pattern]
    return [
      {
        pattern,
        piece: adoptPieces[pattern],
        places: found,
        cost,
        paysOff: cost === undefined ? undefined : pays(cost),
      },
    ]
  })
  const floor = adopted || findings.length === 0 ? undefined : patternCosts[AdoptPattern.dataLayer]
  const measured = [...(floor === undefined ? [] : [floor]), ...findings.flatMap((finding) => finding.cost ?? [])]
  const total = measured.reduce(add, zero)
  return { measuredOn, files: files.length, adopted, floor, findings, total, paysOff: pays(total) }
}

const sign = (value: number) => (value > 0 ? "+" : value < 0 ? "−" : "±")
const kb = (bytes: number) => `${sign(bytes)}${(Math.abs(bytes) / 1024).toFixed(1)} KB`
const signed = (count: number) => `${sign(count)}${String(Math.abs(count))}`
const seconds = (ms: number) => `${sign(ms)}${(Math.abs(ms) / 1000).toFixed(2)} s`

function costText(cost: PatternCost | AdoptTotal) {
  return `${signed(cost.lines)} lines, ${kb(cost.gzip)} gzip, DOM tests to createAppTest: ${String(cost.testsMoved)}, test time ${seconds(-cost.testMs)}`
}

function verdict(paysOff: boolean | undefined) {
  if (paysOff === undefined) return "not measured"
  return paysOff ? "pays off" : "doesn't pay off yet"
}

/** The report as the terminal prints it. */
export function adoptText(report: AdoptReport): string[] {
  const lines = [
    `app-sdk adopt: ${String(report.files)} files read, estimates measured on @eskais/app-sdk ${report.measuredOn}`,
  ]
  if (report.findings.length === 0)
    return [
      ...lines,
      "",
      report.adopted ? "Already on App SDK: nothing left that it replaces." : "Nothing App SDK replaces.",
    ]
  if (report.floor !== undefined) lines.push("", `DataLayer, once: ${costText(report.floor)}`)
  for (const finding of report.findings) {
    lines.push(
      "",
      `${finding.pattern}: ${finding.piece ?? "no App SDK piece yet: keep it"}`,
      ...finding.places.map((place) => `  ${place.file}:${String(place.line)}`),
    )
    if (finding.cost !== undefined) lines.push(`  ${costText(finding.cost)}: ${verdict(finding.paysOff)}`)
    else if (finding.piece !== undefined) lines.push("  not measured by the benchmark yet")
  }
  lines.push("", `Total: ${costText(report.total)}: ${verdict(report.paysOff)}`)
  return lines
}

/** `app-sdk adopt`: prints what App SDK could replace and what that costs; never edits a file. */
export function adopt(args: readonly string[], cwd: string, log: (line: string) => void): number {
  let parsed
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { json: { type: "boolean", default: false } },
    })
  } catch {
    log(adoptUsage)
    return 2
  }
  const paths = parsed.positionals.length === 0 ? ["."] : parsed.positionals
  const missing = paths.filter((path) => {
    try {
      statSync(resolve(cwd, path))
      return false
    } catch {
      return true
    }
  })
  if (missing.length > 0) {
    log(`app-sdk adopt: ${missing.join(", ")} doesn't exist\n\n${adoptUsage}`)
    return 2
  }
  const report = adoptReport(paths, cwd)
  if (parsed.values.json) log(JSON.stringify(report, undefined, 2))
  else for (const line of adoptText(report)) log(line)
  return 0
}
