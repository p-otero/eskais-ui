"use client"

import { createContext, use } from "react"

import type { SortableLabels } from "@/components/ui/sortable-labels"
import {
  assistantLabels,
  pageAssistantLabels,
  type PageAssistantLabelOverrides,
  type PageAssistantLabels,
} from "@/components/ui/page-assistant-labels"

type ProcessRecorderLabels = PageAssistantLabels & {
  /** Names a new process after what it changes ("price", "status"), or after its screen. */
  suggestName: (changes: string[], page: string) => string
  processes: string
  noProcesses: string
  record: string
  run: (name: string) => string
  more: (name: string) => string
  edit: string
  guide: string
  remove: string
  /** What removing it does, for an agent's approval. */
  removes: (name: string) => string
  /** What a run of it asks for, its rows among it. */
  asksFor: (names: string[]) => string
  rows: string
  asksNothing: string
  /** Like `asksNothing`, for one whose undo can't take everything back. */
  asksNothingIrreversible: string
  startsOn: (page: string) => string
  failed: (reason: string) => string
  recording: string
  nothingYet: string
  /** Says what gets recorded and what never is. */
  aboutRecording: string
  finish: string
  discard: string
  review: string
  name: string
  save: string
  cancel: string
  steps: string
  change: (step: string) => string
  removeStep: (step: string) => string
  sortable: Partial<SortableLabels>
  value: string
  example: string
  askEachTime: string
  askedAs: string
  secretValue: string
  chooseRows: string
  anyRow: (row: string) => string
  alwaysRow: (row: string) => string
  prepare: string
  onlyThis: string
  pickRows: (value: string | undefined) => string
  noRows: string
  allRows: string
  valueFor: (name: string, row: string) => string
  irreversible: string
  start: string
  startOn: (rows: number) => string
  back: string
  goThere: string
  startsElsewhere: (page: string) => string
  aboutGoing: string
  running: string
  progress: string
  status: {
    running: string
    paused: string
    stopped: string
    done: string
    unfinished: string
    row: (row: number, rows: number) => string
    rows: (done: number, rows: number) => string
  }
  pause: string
  resume: string
  stop: string
  finished: string
  undo: string
  undoneList: string
  nothingToUndo: string
}

type ProcessRecorderLabelOverrides = PageAssistantLabelOverrides &
  Partial<Omit<ProcessRecorderLabels, keyof PageAssistantLabels | "status">> & {
    status?: Partial<ProcessRecorderLabels["status"]>
  }

const processRecorderLabels: ProcessRecorderLabels = {
  ...pageAssistantLabels,
  suggestName: (changes, page) =>
    changes.length > 0 && changes.length <= 3 ? `Change ${pageAssistantLabels.list(changes)}` : `Task in ${page}`,
  processes: "My processes",
  noProcesses: "Record what you do every day once. Then repeat it with one press, on the rows you choose.",
  record: "Record a process",
  run: (name) => `Run ${name}`,
  more: (name) => `More about ${name}`,
  edit: "See and change the steps",
  guide: "Show it as a guide",
  remove: "Delete",
  removes: (name) => `Deletes the process ${name}`,
  asksFor: (names) => `Asks for ${pageAssistantLabels.list(names)}`,
  rows: "the rows",
  asksNothing: "Runs with one press",
  asksNothingIrreversible: "Runs with one press, and can't be fully undone",
  startsOn: (page) => `Starts on ${page}`,
  failed: (reason) => `Your processes couldn't be read or saved: ${reason}`,
  recording: "Recording",
  nothingYet: "Do the task as you always do.",
  aboutRecording:
    "What you change and press on the page shows up here, step by step. Passwords, cards and codes are never recorded.",
  finish: "Finish",
  discard: "Leave without saving",
  review: "Check it and name it",
  name: "Name",
  save: "Save process",
  cancel: "Cancel",
  steps: "Steps",
  change: (step) => `Change ${step}`,
  removeStep: (step) => `Remove ${step}`,
  sortable: {},
  value: "Value",
  example: "Example",
  askEachTime: "Ask each time",
  askedAs: "How it asks",
  secretValue: "This is secret: it isn't saved, and the process asks for it each time.",
  chooseRows: "Choose the rows on each run",
  anyRow: (row) => `You recorded it on ${row}. It works on any other.`,
  alwaysRow: (row) => `Always on ${row}.`,
  prepare: "Prepare the process",
  onlyThis: "Only this is missing.",
  pickRows: (value) =>
    value === undefined ? "Tick rows in the table or here." : `Tick rows in the table or here, and set the ${value}.`,
  noRows: "There are no rows on this screen to run it on.",
  allRows: "All",
  valueFor: (name, row) => `${name} for ${row}`,
  irreversible: "Undo puts the values back, but not what these do:",
  start: "Run",
  startOn: (rows) => (rows === 0 ? "Choose the rows" : rows === 1 ? "Run on 1 row" : `Run on ${String(rows)} rows`),
  back: "Back",
  goThere: "Go to the process's screen",
  startsElsewhere: (page) => `It starts on ${page}, and you're on another screen.`,
  aboutGoing: "It opens there by itself. If you have something half done on this screen, save it first.",
  running: "Running process",
  progress: "Progress",
  status: {
    running: "Running",
    paused: "Paused",
    stopped: "Stopped halfway",
    done: "Done",
    unfinished: "Finished, with steps left out",
    row: (row, rows) => `Row ${String(row)} of ${String(rows)}`,
    rows: (done, rows) =>
      `${String(done)} of ${String(rows)} rows done${done === rows ? "" : `, ${String(rows - done)} unfinished`}`,
  },
  pause: "Pause",
  resume: "Go on",
  stop: "Stop",
  finished: "Done",
  undo: "Undo",
  undoneList: "What was undone",
  nothingToUndo: "Nothing in this run can be undone.",
}

/** The default words with an app's own over them. */
function recorderLabels(overrides: ProcessRecorderLabelOverrides | undefined): ProcessRecorderLabels {
  const status = { ...processRecorderLabels.status, ...overrides?.status }
  return { ...processRecorderLabels, ...overrides, ...assistantLabels(overrides), status }
}

const ProcessRecorderLabelsContext = createContext(processRecorderLabels)

function useProcessRecorderLabels() {
  return use(ProcessRecorderLabelsContext)
}

export { processRecorderLabels, ProcessRecorderLabelsContext, recorderLabels, useProcessRecorderLabels }
export type { ProcessRecorderLabelOverrides, ProcessRecorderLabels }
