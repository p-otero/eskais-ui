import { isRecord, stringOf } from "@/lib/narrow"
import { sameValue, variablesOf, type StepVariable } from "@/lib/page-step"
import { rowsLike } from "@/lib/page-step-dom"
import type { RunLap } from "@/lib/page-step-run"
import { same } from "@/lib/page-step-text"
import { wordsFor } from "@/lib/page-step-value"
import { lapsOf, recordedRow, type ProcessAnswers, type RecordedProcess } from "@/lib/recorded-process"

/** Values by variable name: what the control takes, or for a list the words of a choice. */
type ProcessValues = Record<string, unknown>

/** What code or an agent asks a process to run with. */
type ProcessRequest = {
  /** For a process that asks for rows: their titles, each with its own values if they differ. Those ticked, by default. */
  rows?: readonly (string | { row: string; values: ProcessValues })[]
  /** What each variable takes, in every row that says nothing else. */
  values?: ProcessValues
}

/** The laps it stands for, or why it can't run as the end of "`run` …". */
type ProcessPlan = { laps: RunLap[] } | { why: string }

const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`).join(", ")

function answerTo({ name, options }: StepVariable, given: ProcessValues) {
  const value = given[name]
  if (value === undefined) return { why: `needs a value for "${name}"` }
  if (!options) return { reading: { value, text: wordsFor(undefined, value) } }
  const choice = options.find((option) => sameValue(option.value, value) || same(option.text, stringOf(value)))
  return choice ? { reading: choice } : { why: `takes one of ${quoted(options.map(({ text }) => text))} for "${name}"` }
}

function rowsAsked(recorded: string, { rows, values = {} }: ProcessRequest) {
  const shown = rowsLike(recorded)
  const asked = rows ?? shown.filter(({ selected }) => selected).map(({ name }) => name)
  return {
    names: shown.map(({ name }) => name),
    asked: asked.map((each) =>
      typeof each === "string" ? { row: each, values } : { row: each.row, values: { ...values, ...each.values } },
    ),
  }
}

/** Checks a request against the process and the rows on the page before anything runs. */
function planProcess(process: RecordedProcess, request: ProcessRequest = {}): ProcessPlan {
  const recorded = recordedRow(process)
  const { names, asked } =
    recorded === undefined
      ? { names: [], asked: [{ row: "", values: request.values ?? {} }] }
      : rowsAsked(recorded, request)
  if (asked.length === 0) return { why: `needs rows: the page shows ${quoted(names)}` }
  const answers = new Map<string, ProcessAnswers>()
  for (const { row, values } of asked) {
    if (recorded !== undefined && !names.includes(row)) return { why: `can't find the row "${row}" on this screen` }
    const own: ProcessAnswers = {}
    for (const variable of variablesOf(process.steps)) {
      const { reading, why } = answerTo(variable, values)
      if (why !== undefined) return { why }
      own[variable.name] = reading
    }
    answers.set(row, own)
  }
  return { laps: lapsOf(process, [...answers.keys()], (row) => answers.get(row) ?? {}) }
}

function isAskedRow(value: unknown): value is string | { row: string; values: ProcessValues } {
  return typeof value === "string" || (isRecord(value) && typeof value.row === "string" && isRecord(value.values))
}

/** Reads a request that came from outside, like an agent's step. */
function parseRequest(value: unknown): ProcessRequest | undefined {
  if (value === undefined) return {}
  if (!isRecord(value)) return undefined
  const { rows, values } = value
  if (rows !== undefined && !(Array.isArray(rows) && rows.every(isAskedRow))) return undefined
  if (values !== undefined && !isRecord(values)) return undefined
  return { ...(rows === undefined ? {} : { rows }), ...(values === undefined ? {} : { values }) }
}

export { parseRequest, planProcess }
export type { ProcessPlan, ProcessRequest, ProcessValues }
