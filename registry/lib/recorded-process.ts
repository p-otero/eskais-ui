import {
  irreversibleSteps,
  onRow,
  rowOfSteps,
  StepKind,
  variablesOf,
  withValues,
  type PageStep,
  type Reading,
  type StepPage,
} from "@/lib/page-step"
import type { MovedStep, RunLap } from "@/lib/page-step-run"
import { midSentence } from "@/lib/page-step-text"
import { shortLabel } from "@/lib/page-step-words"

/** A task a person recorded once, to repeat any day. */
type RecordedProcess = {
  id: string
  name: string
  steps: PageStep[]
  /** Whether each run asks which rows to do it on, instead of always the one it was recorded on. */
  perRow: boolean
  lastRun?: { at: number; ok: boolean } | undefined
}

/** What one row takes: its own answers to what the process asks, by variable. */
type ProcessAnswers = Record<string, Reading | undefined>

/** The values a set of steps writes, as they'd be said in a sentence: "price", "status". */
function changesOf(steps: readonly PageStep[]) {
  const names = steps.flatMap((step) => (step.kind === StepKind.set ? [midSentence(shortLabel(step.target))] : []))
  return [...new Set(names)]
}

function newProcess(steps: PageStep[], name: string): RecordedProcess {
  return { id: crypto.randomUUID(), name, steps, perRow: rowOfSteps(steps) !== undefined }
}

/** The screen it starts on, when its first step says. */
function startOfProcess({ steps }: RecordedProcess): StepPage | undefined {
  return steps[0]?.page
}

/** The row it was recorded on, when a run can do it on others. */
function recordedRow({ perRow, steps }: RecordedProcess) {
  return perRow ? rowOfSteps(steps) : undefined
}

/** Whether it runs without asking for anything. */
function asksNothing(process: RecordedProcess) {
  return recordedRow(process) === undefined && variablesOf(process.steps).length === 0
}

/** What its undo won't take back. */
function irreversibleIn({ steps }: RecordedProcess) {
  return irreversibleSteps(steps)
}

/** One pass of the process for each row, or a single one when it isn't about a row. */
function lapsOf(
  process: RecordedProcess,
  rows: readonly string[],
  answersFor: (row: string) => ProcessAnswers,
): RunLap[] {
  const recorded = recordedRow(process)
  if (recorded === undefined) return [{ steps: withValues(process.steps, answersFor("")) }]
  return rows.map((row) => ({
    name: row,
    steps: withValues(process.steps, answersFor(row)).map((step) => onRow(step, recorded, row)),
  }))
}

/** The process with the controls a person found again in a run, said for the row it was recorded on. */
function withMoved(process: RecordedProcess, moved: readonly MovedStep[]): RecordedProcess {
  if (moved.length === 0) return process
  const recorded = recordedRow(process)
  const steps = process.steps.map((step) => {
    const found = moved.find(({ id }) => id === step.id)
    if (!found) return step
    const next = { ...step, target: found.to }
    const hasRow = recorded !== undefined && found.lap !== undefined
    return hasRow ? { ...step, target: onRow(next, found.lap ?? "", recorded).target } : next
  })
  return { ...process, steps }
}

export { asksNothing, changesOf, irreversibleIn, lapsOf, newProcess, recordedRow, startOfProcess, withMoved }
export type { ProcessAnswers, RecordedProcess }
