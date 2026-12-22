import { createLocalStorage, type ValueStorage } from "@ui-sdk/core"

import { isRecord } from "@/lib/narrow"
import {
  StepKind,
  StepValueKind,
  type PageStep,
  type Reading,
  type StepPage,
  type StepTarget,
  type StepValue,
} from "@/lib/page-step"
import type { RecordedProcess } from "@/lib/recorded-process"

/** Where an app keeps a person's processes: a browser, a server, a team's account. */
type ProcessStorage = {
  list: () => RecordedProcess[] | Promise<RecordedProcess[]>
  /** Adds a process, or replaces the one with its id. */
  save: (process: RecordedProcess) => void | Promise<void>
  remove: (id: string) => void | Promise<void>
  /** Calls back when they change elsewhere, like in another tab. */
  subscribe?: (listener: () => void) => () => void
}

const currentVersion = 1

function optionalText(value: unknown) {
  return typeof value === "string" ? value : undefined
}

function readingIn(value: unknown): Reading | undefined {
  return isRecord(value) && typeof value.text === "string" ? { value: value.value, text: value.text } : undefined
}

function targetIn(value: unknown): StepTarget | undefined {
  if (!isRecord(value) || typeof value.component !== "string" || typeof value.label !== "string") return undefined
  const { component, label } = value
  return { component, label, row: optionalText(value.row), scope: optionalText(value.scope) }
}

function pageIn(value: unknown): StepPage | undefined {
  if (!isRecord(value) || typeof value.path !== "string") return undefined
  return { path: value.path, title: optionalText(value.title) ?? value.path }
}

function valueIn(value: unknown, control: string): StepValue | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === StepValueKind.fixed && value.secret === true) {
    return { kind: StepValueKind.variable, name: control, secret: true }
  }
  if (value.kind === StepValueKind.variable && typeof value.name === "string") {
    const secret = value.secret === true
    return { kind: value.kind, name: value.name, example: secret ? undefined : readingIn(value.example), secret }
  }
  const reading = value.kind === StepValueKind.fixed ? readingIn(value) : undefined
  return reading && { kind: StepValueKind.fixed, ...reading }
}

function optionsIn(value: unknown) {
  if (!Array.isArray(value)) return undefined
  const options = value.flatMap((each) => readingIn(each) ?? [])
  return options.length === 0 ? undefined : options
}

function stepIn(value: unknown): PageStep | undefined {
  const target = isRecord(value) ? targetIn(value.target) : undefined
  if (!isRecord(value) || !target || typeof value.id !== "string") return undefined
  const base = { id: value.id, target, page: pageIn(value.page), confirm: optionalText(value.confirm) }
  if (value.kind === StepKind.press) {
    return { ...base, kind: value.kind, item: optionalText(value.item), closes: value.closes === true }
  }
  const written = valueIn(value.value, target.label)
  if (value.kind !== StepKind.set || typeof value.key !== "string" || !written) return undefined
  return { ...base, kind: value.kind, key: value.key, value: written, options: optionsIn(value.options) }
}

function lastRunIn(value: unknown) {
  return isRecord(value) && typeof value.at === "number" ? { at: value.at, ok: value.ok === true } : undefined
}

/**
 * Reads a saved process, or returns `undefined` for anything that isn't a whole one: with a step missing it would do
 * something else. Use it on whatever your own storage reads.
 */
function parseProcess(value: unknown): RecordedProcess | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || !Array.isArray(value.steps)) return undefined
  const steps = value.steps.map(stepIn)
  if (steps.length === 0 || !steps.every((step) => step !== undefined)) return undefined
  const start = pageIn(value.start)
  return {
    id: value.id,
    name: optionalText(value.name) ?? value.id,
    steps: start && !steps[0]?.page ? steps.map((step) => ({ ...step, page: start })) : steps,
    perRow: value.perRow === true,
    lastRun: lastRunIn(value.lastRun),
  }
}

function entriesIn(saved: string | null): unknown[] {
  if (saved === null) return []
  try {
    const value: unknown = JSON.parse(saved)
    if (Array.isArray(value)) return value
    return isRecord(value) && Array.isArray(value.processes) ? value.processes : []
  } catch {
    return []
  }
}

function idOf(entry: unknown) {
  return isRecord(entry) ? entry.id : undefined
}

/**
 * Keeps a person's processes in this browser. It parses what it reads, takes older formats, and leaves in place an
 * entry it can't read, which a newer release of the app may have written.
 */
function createProcessStorage(key = "process-recorder", storage: ValueStorage = createLocalStorage(key)) {
  const listeners = new Set<() => void>()
  const write = (processes: unknown[]) => {
    const text = JSON.stringify({ version: currentVersion, processes })
    storage.set(text)
    if (storage.get() !== text) throw new Error("This browser didn't keep the process: its storage is full or off.")
    for (const listener of listeners) listener()
  }
  return {
    list: () => entriesIn(storage.get()).flatMap((entry) => parseProcess(entry) ?? []),
    save: (process) => {
      const entries = entriesIn(storage.get())
      const isKnown = entries.some((entry) => idOf(entry) === process.id)
      write(isKnown ? entries.map((entry) => (idOf(entry) === process.id ? process : entry)) : [process, ...entries])
    },
    remove: (id) => {
      write(entriesIn(storage.get()).filter((entry) => idOf(entry) !== id))
    },
    subscribe: (listener) => {
      listeners.add(listener)
      const hear = (event: StorageEvent) => {
        if (event.key === key) listener()
      }
      window.addEventListener("storage", hear)
      return () => {
        listeners.delete(listener)
        window.removeEventListener("storage", hear)
      }
    },
  } satisfies ProcessStorage
}

export { createProcessStorage, parseProcess }
export type { ProcessStorage }
