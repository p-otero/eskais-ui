import { parseActionRefusal } from "@/lib/action-refusal"
import {
  isSecret,
  StepKind,
  StepValueKind,
  type PageStep,
  type PressStep,
  type Reading,
  type SetStep,
  type StepPage,
  type StepTarget,
} from "@/lib/page-step"
import { callComponent, type Confirm, type PageComponent } from "@/lib/page-step-agent"
import { until } from "@/lib/page-step-changes"
import { isDialogOpen, nameOf, shownErrors, shownToasts } from "@/lib/page-step-dom"
import { locate, Place, readingOf, waitFor, type Located } from "@/lib/page-step-locate"
import { pagePath, samePage } from "@/lib/page-step-location"
import { fitting, keyOf, sameReading, wordsFor } from "@/lib/page-step-value"

/**
 * Why a step can't run: `elsewhere`, on another screen; `stale`, a person changed it after the step was planned;
 * `stillOpen`, the dialog it should have closed; `putBack`, the app showed the new value and took it back.
 */
const ProblemKind = {
  missing: "missing",
  elsewhere: "elsewhere",
  ambiguous: "ambiguous",
  covered: "covered",
  moved: "moved",
  disabled: "disabled",
  unsupported: "unsupported",
  needsValue: "needsValue",
  stale: "stale",
  refused: "refused",
  stillOpen: "stillOpen",
  putBack: "putBack",
} as const

type PlainProblem =
  | typeof ProblemKind.missing
  | typeof ProblemKind.covered
  | typeof ProblemKind.disabled
  | typeof ProblemKind.unsupported
  | typeof ProblemKind.needsValue

/** Why a step stopped. */
type StepProblem =
  | { kind: PlainProblem }
  | { kind: typeof ProblemKind.elsewhere; page: StepPage }
  | { kind: typeof ProblemKind.ambiguous; count: number }
  | { kind: typeof ProblemKind.moved; target: StepTarget }
  | { kind: typeof ProblemKind.stale; now: Reading }
  | { kind: typeof ProblemKind.refused; message: string }
  | { kind: typeof ProblemKind.stillOpen; errors: string[] }
  | { kind: typeof ProblemKind.putBack; now: Reading; message: string | undefined }

const OutcomeKind = { done: "done", already: "already", declined: "declined", blocked: "blocked" } as const

type StepOutcome =
  | { kind: typeof OutcomeKind.done; before?: Reading | undefined; after?: Reading | undefined }
  | { kind: typeof OutcomeKind.already }
  | { kind: typeof OutcomeKind.declined }
  | { kind: typeof OutcomeKind.blocked; problem: StepProblem }

type StepOptions = {
  confirm: Confirm
  signal?: AbortSignal | undefined
  /** What the control must still hold: a person's change since then stops the step instead of being written over. */
  expected?: Reading | undefined
  /** How long a control may take to appear, in milliseconds. @defaultValue 2500 */
  patience?: number | undefined
}

const patienceTime = 2500
const closingTime = 2500
const openingTime = 1000

// Workaround: a component of the agent's snapshot (UI SDK 0.1.0-beta.25) lists its actions but not which key each one
// writes, so the pairs that don't follow `set<Key>` are named here.
const setters: Record<string, string> = { "inline-edit.value": "rename" }

function blocked(problem: StepProblem): StepOutcome {
  return { kind: OutcomeKind.blocked, problem }
}

function problemOf(located: Located, { page }: PageStep): StepProblem | undefined {
  switch (located.place) {
    case Place.missing:
      return page && !samePage(page.path, pagePath())
        ? { kind: ProblemKind.elsewhere, page }
        : { kind: ProblemKind.missing }
    case Place.hidden:
      return { kind: ProblemKind.missing }
    case Place.covered:
      return { kind: ProblemKind.covered }
    case Place.moved:
      return { kind: ProblemKind.moved, target: located.target }
    case Place.ambiguous:
      return { kind: ProblemKind.ambiguous, count: located.count }
    default:
      return undefined
  }
}

function setterOf(component: PageComponent, key: string) {
  return setters[`${component.component}.${key}`] ?? `set${key.charAt(0).toUpperCase()}${key.slice(1)}`
}

const destructiveSelector = "[data-variant='destructive'], [data-destructive]"

/**
 * What a press on an element does that a person has to decide: the app's own sentence, or its name when it's drawn as
 * destructive and opens no dialog to ask in.
 */
function confirmationOf(element: Element): string | undefined {
  const marked = element.closest("[data-agent-confirm]")?.getAttribute("data-agent-confirm")
  if (marked) return marked
  return element.matches(destructiveSelector) && !element.hasAttribute("aria-haspopup") ? nameOf(element) : undefined
}

function askingOnce(confirm: Confirm): Confirm {
  const agreed = new Set<string>()
  return async (what, signal) => {
    if (agreed.has(what)) return true
    const yes = await confirm(what, signal)
    if (yes) agreed.add(what)
    return yes
  }
}

async function isAllowed(step: PageStep, element: HTMLElement, { confirm, signal }: StepOptions) {
  const what = confirmationOf(element) ?? step.confirm
  return what === undefined || (await confirm(what, signal ?? new AbortController().signal))
}

async function clickElement(step: PageStep, element: HTMLElement, options: StepOptions) {
  if (!(await isAllowed(step, element, options))) return false
  element.click()
  return true
}

function refusedOutcome(message: string) {
  return blocked({ kind: ProblemKind.refused, message: parseActionRefusal(message)?.text ?? message })
}

async function reach(step: PageStep, options: StepOptions): Promise<Located> {
  const { signal, patience: timeout = patienceTime } = options
  const located = await waitFor(step.target, { timeout, signal })
  if (located.place !== Place.hidden) return located
  located.element.click()
  return until(
    () => locate(step.target),
    ({ place }) => place === Place.found || place === Place.behind,
    { timeout: openingTime, signal },
  )
}

async function openControl(step: SetStep, opener: HTMLElement, options: StepOptions): Promise<Located> {
  opener.click()
  return until(
    () => locate(step.target),
    ({ place }) => place === Place.found,
    { timeout: openingTime, every: 30, signal: options.signal },
  )
}

function readingsOf(step: SetStep, before: Reading | undefined, opened: Reading | undefined, after: Reading) {
  if (isSecret(step)) return {}
  return { before: before && opened ? { value: opened.value, text: before.text } : opened, after }
}

async function writeValue(
  step: SetStep,
  wanted: Reading,
  located: Located,
  options: StepOptions,
): Promise<StepOutcome | Reading> {
  if (located.place !== Place.found || !located.component) return blocked({ kind: ProblemKind.unsupported })
  const { component, element } = located
  const key = step.key in component ? step.key : (keyOf(component) ?? step.key)
  const setter = setterOf(component, key)
  if (component.actions.length === 0) return blocked({ kind: ProblemKind.disabled })
  if (!component.actions.includes(setter)) return blocked({ kind: ProblemKind.unsupported })
  if (!(await isAllowed(step, element, options))) return { kind: OutcomeKind.declined }
  const value = fitting(wanted.value, component[key], component)
  const { declined, error } = await callComponent(component.ref, setter, [value], options)
  options.signal?.throwIfAborted()
  if (declined) return { kind: OutcomeKind.declined }
  if (error !== undefined) return refusedOutcome(error)
  return { value, text: wanted.text || wordsFor(component, value) }
}

async function runSet(step: SetStep, options: StepOptions): Promise<StepOutcome> {
  if (step.value.kind === StepValueKind.variable) return blocked({ kind: ProblemKind.needsValue })
  const first = await reach(step, options)
  const problem = problemOf(first, step)
  if (problem) return blocked(problem)
  const before = readingOf(first)
  if (before && sameReading(before, step.value)) return { kind: OutcomeKind.already }
  if (before && options.expected && !sameReading(before, options.expected)) {
    return blocked({ kind: ProblemKind.stale, now: before })
  }
  const located = first.place === Place.behind ? await openControl(step, first.element, options) : first
  const opened = readingOf(located) ?? before
  const written = await writeValue(step, step.value, located, options)
  return "kind" in written ? written : { kind: OutcomeKind.done, ...readingsOf(step, before, opened, written) }
}

async function staysOpen(scope: string, signal: AbortSignal | undefined) {
  return until(
    () => isDialogOpen(scope),
    (open) => !open,
    { timeout: closingTime, signal },
  )
}

type Pressable = Extract<Located, { place: typeof Place.found }>

async function pressLocated(
  step: PressStep,
  { element, component }: Pressable,
  options: StepOptions,
): Promise<StepOutcome | undefined> {
  if (element.matches(":disabled, [aria-disabled='true']")) return blocked({ kind: ProblemKind.disabled })
  if (!component) return (await clickElement(step, element, options)) ? undefined : { kind: OutcomeKind.declined }
  if (!(await isAllowed(step, element, options))) return { kind: OutcomeKind.declined }
  const args = step.item === undefined ? [] : [step.item]
  const { declined, error } = await callComponent(component.ref, "press", args, options)
  options.signal?.throwIfAborted()
  if (declined) return { kind: OutcomeKind.declined }
  return error === undefined ? undefined : refusedOutcome(error)
}

async function runPress(step: PressStep, options: StepOptions): Promise<StepOutcome> {
  const located = await reach(step, options)
  const problem = problemOf(located, step)
  if (problem) return blocked(problem)
  if (located.place !== Place.found) return blocked({ kind: ProblemKind.unsupported })
  const failure = await pressLocated(step, located, options)
  if (failure) return failure
  const { scope } = step.target
  if (step.closes && scope && (await staysOpen(scope, options.signal))) {
    return blocked({ kind: ProblemKind.stillOpen, errors: shownErrors(scope) })
  }
  return { kind: OutcomeKind.done }
}

/** Runs one step the way a person would see it happen, or says why it can't. */
function runStep(step: PageStep, options: StepOptions): Promise<StepOutcome> {
  const own = { ...options, confirm: askingOnce(options.confirm) }
  return step.kind === StepKind.set ? runSet(step, own) : runPress(step, own)
}

/**
 * Whether a change is still there. An app that saves in the background shows the new value at once and puts the old one
 * back when its server says no, after the step has ended.
 */
async function verifyStep(step: PageStep, outcome: StepOutcome): Promise<StepOutcome> {
  if (step.kind !== StepKind.set || outcome.kind !== OutcomeKind.done || !outcome.after) return outcome
  const now = readingOf(await locate(step.target))
  if (!now || sameReading(now, outcome.after)) return outcome
  const isBack = outcome.before !== undefined && sameReading(now, outcome.before)
  return isBack ? blocked({ kind: ProblemKind.putBack, now, message: shownToasts().at(-1) }) : outcome
}

/**
 * What an undo did: `unsaved` is back in its form, which the run had saved, so it needs saving again; `kept` stays,
 * since a person changed it later.
 */
const UndoKind = {
  restored: "restored",
  unsaved: "unsaved",
  kept: "kept",
  irreversible: "irreversible",
  gone: "gone",
  failed: "failed",
} as const
type UndoKind = (typeof UndoKind)[keyof typeof UndoKind]

type UndoneStep = { step: PageStep; kind: UndoKind; now?: Reading | undefined }

/** Puts back one value a step wrote, only while the control still holds it: a person's later edit stays. */
async function undoStep(step: PageStep, outcome: StepOutcome, options: StepOptions): Promise<UndoneStep> {
  if (step.kind === StepKind.press || isSecret(step)) return { step, kind: UndoKind.irreversible }
  if (outcome.kind !== OutcomeKind.done || !outcome.before || !outcome.after) return { step, kind: UndoKind.failed }
  const now = readingOf(await waitFor(step.target, { timeout: 120, signal: options.signal }))
  if (!now) return { step, kind: UndoKind.gone }
  if (!sameReading(now, outcome.after)) return { step, kind: UndoKind.kept, now }
  const back: SetStep = { ...step, value: { kind: StepValueKind.fixed, ...outcome.before } }
  const result = await runSet(back, { ...options, patience: 300 })
  return { step, kind: result.kind === OutcomeKind.done ? UndoKind.restored : UndoKind.failed }
}

export { confirmationOf, OutcomeKind, ProblemKind, runStep, setterOf, UndoKind, undoStep, verifyStep }
export type { StepOptions, StepOutcome, StepProblem, UndoneStep }
