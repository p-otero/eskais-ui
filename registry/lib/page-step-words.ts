import {
  isSecret,
  StepComponent,
  StepKind,
  StepValueKind,
  type PageStep,
  type Reading,
  type StepTarget,
} from "@/lib/page-step"
import { ProblemKind, UndoKind, type StepProblem, type UndoneStep } from "@/lib/page-step-act"
import { same } from "@/lib/page-step-text"

/** How a step, what stopped it and its undo read. English by default; pass your own for another language. */
type PageStepLabels = {
  on: string
  off: string
  empty: string
  /** Stands for a secret value. */
  secret: string
  /** Joins things in a sentence: "price, status and stock". */
  list: (items: string[]) => string
  press: (name: string) => string
  choose: (item: string) => string
  open: (row: string) => string
  goTo: (link: string) => string
  /** A step in one line: "Price → 95, in Oak table". */
  sentence: (parts: { subject: string; value: string | undefined; where: string | undefined }) => string
  /** A control's name inside a sentence. */
  control: (name: string) => string
  row: (name: string) => string
  problem: {
    missing: (control: string) => string
    elsewhere: (control: string, page: string) => string
    ambiguous: (control: string, count: number) => string
    covered: (control: string) => string
    moved: (control: string, places: { from: string | undefined; to: string | undefined }) => string
    disabled: (control: string) => string
    unsupported: (control: string) => string
    needsValue: (control: string) => string
    stale: (control: string, now: string) => string
    refused: (reason: string) => string
    stillOpen: (control: string, errors: string | undefined) => string
    putBack: (control: string, now: string, reason: string | undefined) => string
  }
  undone: {
    restored: string
    unsaved: string
    kept: (now: string | undefined) => string
    irreversible: string
    gone: string
    failed: string
  }
}

const pageStepLabels: PageStepLabels = {
  on: "on",
  off: "off",
  empty: "empty",
  secret: "••••",
  list: (items) => new Intl.ListFormat("en", { type: "conjunction" }).format(items),
  press: (name) => `Press ${name}`,
  choose: (item) => `Choose ${item}`,
  open: (row) => `Open ${row}`,
  goTo: (link) => `Go to ${link}`,
  sentence: ({ subject, value, where }) =>
    `${subject}${value === undefined ? "" : ` → ${value}`}${where === undefined ? "" : `, in ${where}`}`,
  control: (name) => `“${name}”`,
  row: (name) => `the row “${name}”`,
  problem: {
    missing: (control) => `I can't find ${control} on this screen.`,
    elsewhere: (control, page) => `${control} is in ${page}, another screen.`,
    ambiguous: (control, count) => `${String(count)} controls answer to ${control}, and I won't pick one for you.`,
    covered: (control) => `${control} is behind an open dialog.`,
    moved: (control, { from, to }) =>
      `${control} isn't in ${from ?? "its place"} any more. There is one ${to === undefined ? "on the page" : `in ${to}`}.`,
    disabled: (control) => `${control} can't be changed now.`,
    unsupported: (control) => `${control} can't be changed from here.`,
    needsValue: (control) => `${control} has no value yet.`,
    stale: (control, now) => `${control} changed: it says “${now}” now.`,
    refused: (reason) => `The app didn't take it: ${reason}`,
    stillOpen: (control, errors) =>
      errors === undefined ? `I pressed ${control}, but the dialog is still open.` : `It didn't save: ${errors}`,
    putBack: (control, now, reason) =>
      `The app put ${control} back to “${now}”${reason === undefined ? "." : `: ${reason}`}`,
  },
  undone: {
    restored: "put back",
    unsaved: "put back in the form, not saved yet",
    kept: (now) => (now === undefined ? "changed later, left as it is" : `changed later to ${now}, left as it is`),
    irreversible: "can't be undone",
    gone: "no longer on the screen",
    failed: "couldn't be put back",
  },
}

/** A step in parts, so a panel can weigh the value over the verb. */
type StepSentence = { subject: string; value: string | undefined; where: string | undefined }

function readingWords({ value, text }: Reading, labels: PageStepLabels) {
  if (value === true) return labels.on
  if (value === false) return labels.off
  return text === "" ? labels.empty : text
}

function valueWords(step: PageStep, labels: PageStepLabels) {
  if (step.kind === StepKind.press) return undefined
  if (step.value.kind === StepValueKind.variable) return step.value.name
  return isSecret(step) ? labels.secret : readingWords(step.value, labels)
}

const separators = /^[\s,:·–-]+|[\s,:·–-]+$/g
const linkingWord = /\s+(?:of|for|de|del|di|do|da|von|für|pour)$/i

/** "Price, Oak table" in the row "Oak table" is "Price": the row is said once, beside it. */
function shortLabel({ label, row }: StepTarget) {
  if (!row || same(label, row) || !label.includes(row)) return label
  const short = label.replace(row, "").replace(separators, "").replace(linkingWord, "")
  return short === "" ? label : short
}

function whereOf({ component, row, scope, label }: StepTarget) {
  if (component === StepComponent.row) return undefined
  return [row, scope].find((each) => each && !same(each, label))
}

function sentenceOf(step: PageStep, labels: PageStepLabels): StepSentence {
  const { target } = step
  const where = whereOf(target)
  if (step.kind === StepKind.set) return { subject: shortLabel(target), value: valueWords(step, labels), where }
  const value = undefined
  if (target.component === StepComponent.row) return { subject: labels.open(target.label), value, where }
  if (target.component === StepComponent.link) return { subject: labels.goTo(target.label), value, where }
  if (step.item !== undefined) return { subject: labels.choose(step.item), value, where: where ?? target.label }
  return { subject: labels.press(shortLabel(target)), value, where }
}

function plainSentence(step: PageStep, labels: PageStepLabels) {
  return labels.sentence(sentenceOf(step, labels))
}

/** Whether a step is where the one before it was, so a list says the place once. */
function staysInPlace(steps: readonly PageStep[], index: number) {
  const before = steps[index - 1]
  const step = steps[index]
  return before !== undefined && step !== undefined && whereOf(before.target) === whereOf(step.target)
}

/** Why a step stopped and what is true now. */
function problemWords(problem: StepProblem, { target }: PageStep, labels: PageStepLabels): string {
  const { problem: words } = labels
  const name = target.component === StepComponent.row ? labels.row(target.label) : labels.control(shortLabel(target))
  switch (problem.kind) {
    case ProblemKind.elsewhere:
      return words.elsewhere(name, problem.page.title)
    case ProblemKind.ambiguous:
      return words.ambiguous(name, problem.count)
    case ProblemKind.moved:
      return words.moved(name, { from: target.scope || undefined, to: problem.target.scope || undefined })
    case ProblemKind.stale:
      return words.stale(name, readingWords(problem.now, labels))
    case ProblemKind.refused:
      return words.refused(problem.message)
    case ProblemKind.stillOpen:
      return words.stillOpen(name, problem.errors.length === 0 ? undefined : labels.list(problem.errors))
    case ProblemKind.putBack:
      return words.putBack(name, readingWords(problem.now, labels), problem.message)
    default:
      return words[problem.kind](name)
  }
}

function undoneWords({ kind, now }: UndoneStep, labels: PageStepLabels) {
  return kind === UndoKind.kept ? labels.undone.kept(now && readingWords(now, labels)) : labels.undone[kind]
}

export {
  pageStepLabels,
  plainSentence,
  problemWords,
  readingWords,
  sentenceOf,
  shortLabel,
  staysInPlace,
  undoneWords,
  whereOf,
}
export type { PageStepLabels, StepSentence }
