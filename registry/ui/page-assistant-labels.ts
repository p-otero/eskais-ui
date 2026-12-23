"use client"

import { createContext, use } from "react"

import { pageStepLabels, type PageStepLabels } from "@/lib/page-step-words"

/** The words every assistant of a page shares: its panel, its steps and what a run asks. */
type PageAssistantLabels = PageStepLabels & {
  fold: string
  unfold: string
  close: string
  /** What a step's icon says. */
  look: { waiting: string; working: string; done: string; partial: string; skipped: string }
  /** Between a control and its new value. */
  changesTo: string
  /** A blank of a step: what it asks for, or nothing when the control already says it. */
  asks: (name: string | undefined) => string
  /** Titles the question of a step only a person may decide. */
  yours: string
  yes: string
  no: string
  stoppedAt: (row: string | undefined) => string
  skipStep: string
  skipRow: string
  retry: string
  /** Writes over a value someone changed in the meantime. */
  overwrite: string
  /** Goes on with the control that looks like the one that moved. */
  useMoved: string
  goToPage: (title: string) => string
  showSecret: string
}

type PageAssistantLabelOverrides = Partial<Omit<PageAssistantLabels, "problem" | "undone" | "look">> & {
  problem?: Partial<PageAssistantLabels["problem"]>
  undone?: Partial<PageAssistantLabels["undone"]>
  look?: Partial<PageAssistantLabels["look"]>
}

const pageAssistantLabels: PageAssistantLabels = {
  ...pageStepLabels,
  fold: "Fold",
  unfold: "Unfold",
  close: "Close",
  look: { waiting: "Waiting", working: "In progress", done: "Done", partial: "Unfinished", skipped: "Skipped" },
  changesTo: "changes to",
  asks: (name) => (name === undefined ? "asks" : `asks ${name}`),
  yours: "This one is for you to decide",
  yes: "Yes, do it",
  no: "No, skip it",
  stoppedAt: (row) => (row === undefined ? "I stopped here" : `I stopped at ${row}`),
  skipStep: "Skip this step",
  skipRow: "Skip this row",
  retry: "Try again",
  overwrite: "Write mine anyway",
  useMoved: "Use that one",
  goToPage: (title) => `Go to ${title}`,
  showSecret: "Show value",
}

/** The default words with an app's own over them. */
function assistantLabels(overrides: PageAssistantLabelOverrides | undefined): PageAssistantLabels {
  const { problem, undone, look } = pageAssistantLabels
  return {
    ...pageAssistantLabels,
    ...overrides,
    problem: { ...problem, ...overrides?.problem },
    undone: { ...undone, ...overrides?.undone },
    look: { ...look, ...overrides?.look },
  }
}

const PageAssistantLabelsContext = createContext(pageAssistantLabels)

function usePageAssistantLabels() {
  return use(PageAssistantLabelsContext)
}

export { assistantLabels, pageAssistantLabels, PageAssistantLabelsContext, usePageAssistantLabels }
export type { PageAssistantLabelOverrides, PageAssistantLabels }
