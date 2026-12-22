import { same, swapWords } from "@/lib/page-step-text"

const StepKind = { set: "set", press: "press" } as const

const StepValueKind = { fixed: "fixed", variable: "variable" } as const

/**
 * The kinds of control a step names that aren't a UI SDK component. `field` is any control that holds a value, for
 * steps written by hand.
 */
const StepComponent = { field: "field", button: "button", link: "link", menu: "menu", row: "row" } as const

/**
 * What identifies a control across reloads and releases: its words and where it is, never a ref or a selector. `row`
 * is its row's title and `scope` the dialog, form or region around it: an empty one says there is none, a missing one
 * that it wasn't said.
 */
type StepTarget = { component: string; label: string; row?: string | undefined; scope?: string | undefined }

/** What a control holds: its own value, and the words it shows for it. */
type Reading = { value: unknown; text: string }

type FixedValue = Reading & { kind: typeof StepValueKind.fixed; secret?: boolean | undefined }

/** A value asked for on each run. `secret` ones keep no example. */
type VariableValue = {
  kind: typeof StepValueKind.variable
  name: string
  example?: Reading | undefined
  secret?: boolean | undefined
}

type StepValue = FixedValue | VariableValue

/** A screen of the app: its path with the query, and its title for people. */
type StepPage = { path: string; title: string }

type StepBase = {
  id: string
  target: StepTarget
  page?: StepPage | undefined
  /** What it does that only a person may decide. Every run asks before it, also where the app dropped its mark since. */
  confirm?: string | undefined
}

type SetStep = StepBase & {
  kind: typeof StepKind.set
  /** The state key it writes, like `value` or `checked`. */
  key: string
  value: StepValue
  /** What a list offers, so its value can be changed away from the page. */
  options?: Reading[] | undefined
}

type PressStep = StepBase & {
  kind: typeof StepKind.press
  /** The item chosen inside it, for a menu. */
  item?: string | undefined
  /** It closed the dialog it was in, so a run checks that it does again. */
  closes?: boolean | undefined
}

type PageStep = SetStep | PressStep

function sameTarget(a: StepTarget, b: StepTarget) {
  return a.component === b.component && same(a.label, b.label) && same(a.row, b.row) && same(a.scope, b.scope)
}

/** Whether a control someone used is the one a step means, which may leave its kind, row or scope unsaid. */
function answersTo(used: StepTarget, meant: StepTarget) {
  const kind = meant.component === StepComponent.field || meant.component === used.component
  return (
    kind &&
    same(used.label, meant.label) &&
    (meant.row === undefined || same(used.row, meant.row)) &&
    (meant.scope === undefined || same(used.scope, meant.scope))
  )
}

function isBlank(value: unknown) {
  return value === null || value === undefined || value === ""
}

function sameValue(a: unknown, b: unknown) {
  if (isBlank(a) && isBlank(b)) return true
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b)
}

function rowOfStep({ target }: PageStep) {
  return target.component === StepComponent.row ? target.label : target.row
}

/** The row a set of steps works on, when it's one row: those steps can run on others. */
function rowOfSteps(steps: readonly PageStep[]) {
  const rows = new Set(steps.flatMap((step) => rowOfStep(step) || []))
  return rows.size === 1 ? [...rows][0] : undefined
}

/**
 * The same step on another row, whose title also names the row's controls ("Price, Oak table"), its form ("Edit Oak
 * table") and what the app asks about it.
 */
function onRow(step: PageStep, from: string, to: string): PageStep {
  if (from === to) return step
  const swap = <T extends string | undefined>(text: T) => (text === undefined ? text : swapWords(text, from, to))
  const { target } = step
  const moved = {
    confirm: swap(step.confirm),
    target: { ...target, label: swapWords(target.label, from, to), row: swap(target.row), scope: swap(target.scope) },
  }
  return step.kind === StepKind.press ? { ...step, ...moved, item: swap(step.item) } : { ...step, ...moved }
}

type StepVariable = {
  name: string
  example: Reading | undefined
  secret: boolean
  component: string
  options: Reading[] | undefined
}

function variablesOf(steps: readonly PageStep[]): StepVariable[] {
  const found = new Map<string, StepVariable>()
  for (const step of steps) {
    if (step.kind !== StepKind.set || step.value.kind !== StepValueKind.variable || found.has(step.value.name)) continue
    const { name, example, secret = false } = step.value
    found.set(name, { name, example, secret, component: step.target.component, options: step.options })
  }
  return [...found.values()]
}

/** The steps with each variable's value for this run. One without a value stays a variable, which stops the run. */
function withValues(steps: readonly PageStep[], values: Record<string, Reading | undefined>): PageStep[] {
  return steps.map((step) => {
    if (step.kind !== StepKind.set || step.value.kind !== StepValueKind.variable) return step
    const { name, secret } = step.value
    const value = values[name]
    return value === undefined ? step : { ...step, value: { kind: StepValueKind.fixed, ...value, secret } }
  })
}

function isSecret(step: PageStep) {
  return step.kind === StepKind.set && step.value.secret === true
}

/**
 * Whether a press only leads somewhere: a link, a record, or the button of the dialog the next step is in. There is
 * nothing in it to take back.
 */
function onlyOpens(steps: readonly PageStep[], index: number) {
  const step = steps[index]
  const next = steps[index + 1]
  if (step?.kind !== StepKind.press || step.closes || step.confirm !== undefined) return false
  const leads: readonly string[] = [StepComponent.link, StepComponent.row]
  if (leads.includes(step.target.component)) return true
  return Boolean(next?.target.scope) && !same(next?.target.scope, step.target.scope)
}

/** The steps an undo can't take back, to say so before they run: what saves, sends or deletes, and secret values. */
function irreversibleSteps(steps: readonly PageStep[]): PageStep[] {
  return steps.filter((step, index) => (step.kind === StepKind.press ? !onlyOpens(steps, index) : isSecret(step)))
}

export {
  answersTo,
  irreversibleSteps,
  isBlank,
  isSecret,
  onlyOpens,
  onRow,
  rowOfStep,
  rowOfSteps,
  sameTarget,
  sameValue,
  StepComponent,
  StepKind,
  StepValueKind,
  variablesOf,
  withValues,
}
export type {
  FixedValue,
  PageStep,
  PressStep,
  Reading,
  SetStep,
  StepPage,
  StepTarget,
  StepValue,
  StepVariable,
  VariableValue,
}
