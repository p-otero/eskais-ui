"use client"

import { createContext, use } from "react"

import {
  assistantLabels,
  pageAssistantLabels,
  type PageAssistantLabelOverrides,
  type PageAssistantLabels,
} from "@/components/ui/page-assistant-labels"
import { CopilotInvalidKind, type CopilotInvalid } from "@/lib/copilot-check"
import type { CopilotTakes } from "@/lib/copilot-page"
import { StandingKind, type Standing } from "@/lib/copilot-plan"
import type { PageStep } from "@/lib/page-step"
import { OutcomeKind, UndoKind, type StepOutcome, type UndoneStep } from "@/lib/page-step-act"
import { RunStatus, worthTelling, type RunState } from "@/lib/page-step-run"
import { problemWords, readingWords, undoneWords } from "@/lib/page-step-words"

type PageCopilotLabels = PageAssistantLabels & {
  copilot: string
  about: string
  /** Names the field where the person says what they want. */
  request: string
  propose: string
  cancel: string
  proposing: string
  examples: string
  /** What it says when the model proposed nothing and didn't say why. */
  nothing: string
  failed: (message: string) => string
  plan: string
  steps: string
  proposed: (count: number) => string
  apply: (count: number) => string
  applyShort: string
  notNow: string
  finish: string
  undoMine: string
  pause: string
  resume: string
  stop: string
  save: string
  saved: string
  drop: (step: string) => string
  restore: (step: string) => string
  correct: (step: string) => string
  valueOf: (step: string) => string
  /** Keeps a proposal over a value the person changed since. */
  insist: string
  /** What a screen reader hears on a control with a proposal. */
  proposal: (step: string) => string
  waitsForYou: string
  putBack: string
  /** Above the steps that wait for one to open what they're in. */
  waitsFor: (opener: string) => string
  standing: {
    already: string
    changed: (now: string) => string
    missing: string
    covered: string
    ambiguous: (count: number) => string
  }
  invalid: {
    unknown: string
    notOffered: string
    wrongValue: (takes: string, offered: string | undefined) => string
  }
  takes: Record<CopilotTakes, string>
  outcome: { declined: string; already: string }
  progress: {
    paused: (step: number, steps: number) => string
    stuck: (step: number, steps: number) => string
    running: (step: number, steps: number) => string
    stopped: (done: number, steps: number) => string
    done: (done: number, steps: number) => string
  }
  undoneTitle: (count: number) => string
}

type PageCopilotLabelOverrides = PageAssistantLabelOverrides &
  Partial<
    Omit<PageCopilotLabels, keyof PageAssistantLabels | "standing" | "invalid" | "takes" | "outcome" | "progress">
  > & {
    standing?: Partial<PageCopilotLabels["standing"]>
    invalid?: Partial<PageCopilotLabels["invalid"]>
    takes?: Partial<PageCopilotLabels["takes"]>
    outcome?: Partial<PageCopilotLabels["outcome"]>
    progress?: Partial<PageCopilotLabels["progress"]>
  }

const count = (many: number, one: string, others: string) => (many === 1 ? `1 ${one}` : `${String(many)} ${others}`)

const pageCopilotLabels: PageCopilotLabels = {
  ...pageAssistantLabels,
  copilot: "Copilot",
  about: "It proposes on the page. Nothing changes until you apply it.",
  request: "What do you want to change?",
  propose: "Propose",
  cancel: "Cancel",
  proposing: "Reading the page…",
  examples: "Try",
  nothing: "I don't see anything to change for that on this screen.",
  failed: (message) => `I couldn't get a proposal: ${message}`,
  plan: "Copilot plan",
  steps: "Steps of the plan",
  proposed: (steps) => count(steps, "step proposed", "steps proposed"),
  apply: (steps) => `Apply ${count(steps, "step", "steps")}`,
  applyShort: "Apply",
  notNow: "Not now",
  finish: "Done",
  undoMine: "Undo mine",
  pause: "Pause",
  resume: "Resume",
  stop: "Stop",
  save: "Save as process",
  saved: "Saved",
  drop: (step) => `Remove ${step}`,
  restore: (step) => `Restore ${step}`,
  correct: (step) => `Correct ${step}`,
  valueOf: (step) => `Value of ${step}`,
  insist: "Propose it anyway",
  proposal: (step) => `Proposal: ${step}`,
  waitsForYou: "Waits for your answer",
  putBack: "Put back",
  waitsFor: (opener) => `Once ${opener} opens. I can't see these fields yet.`,
  standing: {
    already: "It's already like this.",
    changed: (now) => `It changed to “${now}”: it stays.`,
    missing: "I can't find it on this screen.",
    covered: "It's behind an open dialog.",
    ambiguous: (many) => `${String(many)} controls answer to it, and I won't pick one for you.`,
  },
  invalid: {
    unknown: "There's no such control on this screen. It won't run.",
    notOffered: "That control can't do this. It won't run.",
    wrongValue: (takes, offered) => `It takes ${offered === undefined ? takes : `${takes}: ${offered}`}. It won't run.`,
  },
  takes: { text: "text", number: "a number", date: "a date", onOff: "on or off", choice: "one of its options" },
  outcome: { declined: "Not done, as you said.", already: "It was already like this." },
  progress: {
    paused: (step, steps) => `Paused, step ${String(step)} of ${String(steps)}`,
    stuck: (step, steps) => `Stopped at step ${String(step)} of ${String(steps)}`,
    running: (step, steps) => `Step ${String(step)} of ${String(steps)}`,
    stopped: (done, steps) => `Stopped: ${String(done)} of ${String(steps)} steps done`,
    done: (done, steps) => (done === steps ? "All done" : `${String(done)} of ${String(steps)} steps done`),
  },
  undoneTitle: (changes) =>
    changes === 0 ? "Nothing to put back" : count(changes, "change put back", "changes put back"),
}

/** The default words with an app's own over them. */
function copilotLabels(overrides: PageCopilotLabelOverrides | undefined): PageCopilotLabels {
  const { standing, invalid, takes, outcome, progress } = pageCopilotLabels
  return {
    ...pageCopilotLabels,
    ...overrides,
    ...assistantLabels(overrides),
    standing: { ...standing, ...overrides?.standing },
    invalid: { ...invalid, ...overrides?.invalid },
    takes: { ...takes, ...overrides?.takes },
    outcome: { ...outcome, ...overrides?.outcome },
    progress: { ...progress, ...overrides?.progress },
  }
}

function invalidWords(invalid: CopilotInvalid, labels: PageCopilotLabels) {
  if (invalid.kind !== CopilotInvalidKind.wrongValue) return labels.invalid[invalid.kind]
  const offered = invalid.offered === undefined ? undefined : labels.list(invalid.offered)
  return labels.invalid.wrongValue(labels.takes[invalid.takes], offered)
}

/** Why a proposal won't run as it is, or nothing when it will. */
function standingWords(standing: Standing, labels: PageCopilotLabels): string | undefined {
  switch (standing.kind) {
    case StandingKind.already:
      return labels.standing.already
    case StandingKind.changed:
      return labels.standing.changed(readingWords(standing.now, labels))
    case StandingKind.ambiguous:
      return labels.standing.ambiguous(standing.count)
    case StandingKind.missing:
    case StandingKind.covered:
      return labels.standing[standing.kind]
    case StandingKind.invalid:
      return invalidWords(standing.invalid, labels)
    case StandingKind.ready:
    case StandingKind.after:
      return undefined
  }
}

/** What a step that ran did, when there is more to say than a tick. */
function outcomeWords(step: PageStep, outcome: StepOutcome, labels: PageCopilotLabels) {
  if (outcome.kind === OutcomeKind.blocked) return problemWords(outcome.problem, step, labels)
  if (outcome.kind === OutcomeKind.declined) return labels.outcome.declined
  return outcome.kind === OutcomeKind.already ? labels.outcome.already : undefined
}

/** What the undo did to a step, as a sentence. */
function undoneNote(undone: readonly UndoneStep[], step: PageStep, labels: PageCopilotLabels) {
  const found = worthTelling(undone).find((each) => each.step.id === step.id)
  if (!found) return undefined
  const words = undoneWords(found, labels)
  return `${words.charAt(0).toLocaleUpperCase()}${words.slice(1)}.`
}

function undoneTitle(undone: readonly UndoneStep[], labels: PageCopilotLabels) {
  return labels.undoneTitle(undone.filter(({ kind }) => kind === UndoKind.restored).length)
}

/** How far a run is, as the panel's title. */
function progressWords({ status, laps, at }: RunState, labels: PageCopilotLabels) {
  const steps = laps[0]?.steps ?? []
  const outcomes = Object.values(laps[0]?.outcomes ?? {})
  const finished = outcomes.filter(({ kind }) => kind === OutcomeKind.done || kind === OutcomeKind.already).length
  const now = steps.findIndex(({ id }) => id === at?.step) + 1
  const { progress } = labels
  switch (status) {
    case RunStatus.paused:
      return progress.paused(now, steps.length)
    case RunStatus.confirming:
      return labels.waitsForYou
    case RunStatus.stuck:
      return progress.stuck(now, steps.length)
    case RunStatus.running:
      return progress.running(Math.max(now, 1), steps.length)
    case RunStatus.stopped:
      return progress.stopped(finished, steps.length)
    case RunStatus.done:
    case RunStatus.idle:
      return progress.done(finished, steps.length)
  }
}

const PageCopilotLabelsContext = createContext(pageCopilotLabels)

function usePageCopilotLabels() {
  return use(PageCopilotLabelsContext)
}

export {
  copilotLabels,
  outcomeWords,
  pageCopilotLabels,
  PageCopilotLabelsContext,
  progressWords,
  standingWords,
  undoneNote,
  undoneTitle,
  usePageCopilotLabels,
}
export type { PageCopilotLabelOverrides, PageCopilotLabels }
