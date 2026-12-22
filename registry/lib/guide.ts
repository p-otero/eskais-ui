import {
  StepComponent,
  StepKind,
  StepValueKind,
  type PageStep,
  type Reading,
  type StepPage,
  type StepTarget,
} from "@/lib/page-step"
import { wordsFor } from "@/lib/page-step-value"

/** A step with what only a person who knows the job would say about it. */
type GuideStep = {
  step: PageStep
  say?: string | undefined
  /** It takes a new value even when the control already has one. */
  isAnew?: boolean
}

type Guide = {
  id: string
  title: string
  /** Lists it under a heading, like the ones made from a person's own recordings. */
  group?: string | undefined
  steps: GuideStep[]
}

/** Where a step's control is, and what to say about it. */
type GuideStepOptions = {
  /** Why, or what to know, in a sentence. */
  say?: string
  /** The dialog, form or section it's in. */
  in?: string
  row?: string
  /** Its screen, when it isn't the guide's. */
  page?: StepPage
}

type PressOptions = GuideStepOptions & {
  /** It's done once its dialog closes, not when it's pressed. */
  saves?: boolean
}

type FillOptions = GuideStepOptions & {
  /** What "do it for me" writes. Without one it asks. */
  example?: unknown
}

type PutOptions = GuideStepOptions & {
  /** How the value reads, for a list whose values aren't its words. */
  text?: string
}

type GuideDefinition = Omit<Guide, "steps"> & {
  /** The screen its steps are on. Elsewhere, the guide says how to get there. */
  page?: StepPage
  steps: GuideStep[]
}

type RecordedSteps = { id: string; name: string; steps: PageStep[] }

function reading(value: unknown, text = wordsFor(undefined, value)): Reading {
  return { value, text }
}

function targetOf(component: string, label: string, { in: scope, row }: GuideStepOptions): StepTarget {
  return { component, label, ...(scope === undefined ? {} : { scope }), ...(row === undefined ? {} : { row }) }
}

function pressStep(component: string, label: string, { say, page, saves, ...where }: PressOptions): GuideStep {
  const target = targetOf(component, label, where)
  return { say, step: { id: "", kind: StepKind.press, target, page, closes: saves === true } }
}

/** "Press this": done when the person does, or when what it opens is already open. */
function press(label: string, options: PressOptions = {}): GuideStep {
  return pressStep(StepComponent.button, label, options)
}

/** "Go there": done when the person follows the link, or is already on the next step's screen. */
function follow(label: string, options: GuideStepOptions = {}): GuideStep {
  return pressStep(StepComponent.link, label, options)
}

/** "Open this record": a row that opens on a press. */
function openRow(label: string, options: GuideStepOptions = {}): GuideStep {
  return pressStep(StepComponent.row, label, options)
}

/** "Fill this in": any value will do. */
function fill(label: string, { say, page, example, ...where }: FillOptions = {}): GuideStep {
  const value = {
    kind: StepValueKind.variable,
    name: label,
    example: example === undefined ? undefined : reading(example),
  }
  const target = targetOf(StepComponent.field, label, where)
  return { say, step: { id: "", kind: StepKind.set, key: "value", target, page, value } }
}

/** "Put this value here": done only when the control says so. */
function put(label: string, value: unknown, { say, page, text, ...where }: PutOptions = {}): GuideStep {
  const target = targetOf(StepComponent.field, label, where)
  const fixed = { kind: StepValueKind.fixed, ...reading(value, text) }
  return { say, step: { id: "", kind: StepKind.set, key: "value", target, page, value: fixed } }
}

function idOf({ kind, target }: PageStep, taken: ReadonlySet<string>) {
  const words = [kind, target.component, target.label, target.row ?? "", target.scope ?? ""].join(" ").trim()
  let id = words
  for (let count = 2; taken.has(id); count += 1) id = `${words} ${String(count)}`
  return id
}

/** A guide written in code: `defineGuide({ id, title, steps: [press("New offer"), fill("Name", { in: "New offer" })] })`. */
function defineGuide({ id, title, group, page, steps }: GuideDefinition): Guide {
  const taken = new Set<string>()
  return {
    id,
    title,
    group,
    steps: steps.map((each) => {
      const own = idOf(each.step, taken)
      taken.add(own)
      return { ...each, step: { ...each.step, id: own, page: each.step.page ?? page } }
    }),
  }
}

/**
 * A recorded process as a guide: the same steps, done by the person this time. What it asks for is whatever the person
 * wants to write.
 */
function guideFromProcess({ id, name, steps }: RecordedSteps, group?: string): Guide {
  return {
    id: `process ${id}`,
    title: name,
    group,
    steps: steps.map((step) => ({
      step,
      isAnew: step.kind === StepKind.set && step.value.kind === StepValueKind.variable,
    })),
  }
}

export { defineGuide, fill, follow, guideFromProcess, openRow, press, put }
export type { FillOptions, Guide, GuideDefinition, GuideStep, GuideStepOptions, PressOptions, PutOptions }
