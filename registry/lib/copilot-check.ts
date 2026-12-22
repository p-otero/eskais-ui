import type { CopilotAnswer, CopilotStep } from "@/lib/copilot-answer"
import { CopilotTakes, takesOf } from "@/lib/copilot-page"
import {
  sameValue,
  StepComponent,
  StepKind,
  StepValueKind,
  type PageStep,
  type Reading,
  type SetStep,
} from "@/lib/page-step"
import { confirmationOf, setterOf } from "@/lib/page-step-act"
import { createLookup, itemsOf, type Lookup, type PageComponent } from "@/lib/page-step-agent"
import { isDialogOpen, placeOf, shownPressables, textOf } from "@/lib/page-step-dom"
import { locate, Place, readingOf, type Located } from "@/lib/page-step-locate"
import { same } from "@/lib/page-step-text"
import { isPlainDate, keyOf, optionsOf, wordsFor } from "@/lib/page-step-value"

/** Why a proposed step can never run: the page has no such control, it can't do that, or not with that value. */
const CopilotInvalidKind = { unknown: "unknown", notOffered: "notOffered", wrongValue: "wrongValue" } as const

type CopilotInvalid =
  | { kind: typeof CopilotInvalidKind.unknown | typeof CopilotInvalidKind.notOffered }
  | { kind: typeof CopilotInvalidKind.wrongValue; takes: CopilotTakes; offered: string[] | undefined }

/** A step as the person reviews it: what it does, what its control held then, and whether they kept it. */
type CopilotProposal = {
  step: PageStep
  /** What the control held when it was proposed: it's only written over while it still does. */
  expected?: Reading | undefined
  /** The words the control showed its value in, to show a new number the same way. */
  shown?: string | undefined
  dropped: boolean
  invalid?: CopilotInvalid | undefined
  /** Whether its control was on the page when it was proposed. One that wasn't waits for an earlier step. */
  seen: boolean
}

type Fitted = Reading | Extract<CopilotInvalid, { kind: typeof CopilotInvalidKind.wrongValue }>

function numberIn(value: unknown) {
  if (typeof value === "number") return value
  return typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN
}

const shownNumber = /\d(?:[\d\s.,]*\d)?/g

function shownLike(shown: string | undefined, now: unknown, wanted: unknown) {
  const value = numberIn(wanted)
  const found = shown?.match(shownNumber)
  if (shown === undefined || found?.length !== 1 || !(value >= 0)) return undefined
  const [digits] = found
  const places = /[.,](\d{1,2})$/.exec(digits)?.[1]?.length ?? 0
  const whole = places > 0 ? digits.slice(0, -places - 1) : digits
  const fraction = digits.slice(digits.length - places)
  const isHeld = Number(`${whole.replaceAll(/\D/g, "")}.${fraction}`) === numberIn(now)
  if (!isHeld || (places === 0 && !Number.isInteger(value))) return undefined
  const group = /\D/.exec(whole)?.[0]
  const [ones = "", part = ""] = value.toFixed(places).split(".")
  const grouped = group === undefined ? ones : ones.replaceAll(/\B(?=(\d{3})+$)/g, group)
  return shown.replace(digits, places > 0 ? `${grouped}${digits.at(-places - 1) ?? "."}${part}` : grouped)
}

type ValueShape = {
  kind: string
  now: unknown
  options: Reading[] | undefined
  words: (value: unknown) => string
}

function shapeOf(component: PageComponent, key: string): ValueShape {
  return {
    kind: component.component,
    now: component[key],
    options: optionsOf(component),
    words: (value) => wordsFor(component, value),
  }
}

function fitValue({ kind, now, options, words }: ValueShape, wanted: unknown): Fitted {
  const takes = takesOf(kind, now, options)
  const wrong = { kind: CopilotInvalidKind.wrongValue, takes, offered: options?.map(({ text }) => text) }
  switch (takes) {
    case CopilotTakes.choice:
      return (
        options?.find(
          ({ value, text }) => sameValue(value, wanted) || (typeof wanted === "string" && same(text, wanted)),
        ) ?? wrong
      )
    case CopilotTakes.onOff:
      return typeof wanted === "boolean" ? { value: wanted, text: "" } : wrong
    case CopilotTakes.number: {
      const number = numberIn(wanted)
      return Number.isFinite(number) ? { value: number, text: words(number) } : wrong
    }
    case CopilotTakes.date:
      return isPlainDate(wanted) ? { value: wanted, text: words(wanted) } : wrong
    case CopilotTakes.text:
      if (typeof wanted === "number") return { value: String(wanted), text: words(wanted) }
      return typeof wanted === "string" ? { value: wanted, text: wanted } : wrong
  }
}

const plainWords = (value: unknown) => wordsFor(undefined, value)

/** A value as a step's control takes it, judged by the value it was proposed with and the options it offers. */
function fitToStep({ target, options, value }: SetStep, wanted: unknown, { expected, shown }: CopilotProposal): Fitted {
  const was = value.kind === StepValueKind.fixed ? value.value : undefined
  const fitted = fitValue({ kind: target.component, now: was, options, words: plainWords }, wanted)
  if (!isReading(fitted)) return fitted
  return { value: fitted.value, text: shownLike(shown, expected?.value, fitted.value) ?? fitted.text }
}

function isReading(fitted: Fitted): fitted is Reading {
  return !("kind" in fitted)
}

type Context = { id: string; earlier: readonly CopilotProposal[]; find: Lookup }

function invalidOf(step: PageStep, invalid: CopilotInvalid): CopilotProposal {
  return { step, dropped: false, invalid, seen: true }
}

function hasOpener(earlier: readonly CopilotProposal[], scope: string | undefined) {
  return earlier.some(({ step }) => step.kind === StepKind.press && !same(step.target.scope, scope))
}

function unseen(step: PageStep, { earlier }: Context): CopilotProposal {
  if (hasOpener(earlier, step.target.scope)) return { step, dropped: false, seen: false }
  const isButton = shownPressables((name) => same(name, step.target.label)).length > 0
  const kind = step.kind === StepKind.set && isButton ? CopilotInvalidKind.notOffered : CopilotInvalidKind.unknown
  return invalidOf(step, { kind })
}

function setFound(asked: CopilotStep, loose: PageStep, element: HTMLElement, component: PageComponent | undefined) {
  const key = component ? keyOf(component) : undefined
  if (!component || key === undefined || !component.actions.includes(setterOf(component, key))) {
    return invalidOf(loose, { kind: CopilotInvalidKind.notOffered })
  }
  const shape = shapeOf(component, key)
  const fitted = fitValue(shape, asked.value)
  const expected = readingOf({ place: Place.found, element, component })
  const value = isReading(fitted) ? fitted : { value: asked.value, text: shape.words(asked.value) }
  const shown = [textOf(element), expected?.text].find(
    (text) => shownLike(text, expected?.value, expected?.value) !== undefined,
  )
  const step: PageStep = {
    id: loose.id,
    kind: StepKind.set,
    target: { component: component.component, label: component.label ?? asked.control, ...placeOf(element) },
    key,
    value: {
      kind: StepValueKind.fixed,
      value: value.value,
      text: shownLike(shown, expected?.value, value.value) ?? value.text,
    },
    options: shape.options,
  }
  const invalid = isReading(fitted) ? undefined : fitted
  return { step, expected, shown, dropped: false, invalid, seen: true }
}

function pressFound(asked: CopilotStep, step: PageStep, element: HTMLElement, component: PageComponent | undefined) {
  const items = itemsOf(component).flatMap(({ label }) => (typeof label === "string" ? [label] : []))
  if (asked.item !== undefined && items.length > 0 && !items.some((each) => same(each, asked.item))) {
    return invalidOf(step, { kind: CopilotInvalidKind.wrongValue, takes: CopilotTakes.choice, offered: items })
  }
  const kind = element.matches("a[href], [role='link']") ? StepComponent.link : step.target.component
  const found: PageStep = {
    ...step,
    target: { ...step.target, component: kind, ...placeOf(element) },
    confirm: confirmationOf(element),
  }
  return { step: found, dropped: false, seen: true }
}

function looseStep(asked: CopilotStep, id: string): PageStep {
  const target = { label: asked.control, row: asked.row, scope: asked.in }
  if (asked.value === undefined) {
    const component = asked.item === undefined ? StepComponent.button : StepComponent.menu
    return { id, kind: StepKind.press, target: { ...target, component }, item: asked.item }
  }
  const value = { kind: StepValueKind.fixed, value: asked.value, text: wordsFor(undefined, asked.value) }
  return { id, kind: StepKind.set, target: { ...target, component: StepComponent.field }, key: "value", value }
}

function fromLocated(asked: CopilotStep, located: Located, context: Context): CopilotProposal {
  const step = looseStep(asked, context.id)
  switch (located.place) {
    case Place.missing:
      return unseen(step, context)
    case Place.found:
      return step.kind === StepKind.set
        ? setFound(asked, step, located.element, located.component)
        : pressFound(asked, step, located.element, located.component)
    case Place.moved:
      if (hasOpener(context.earlier, step.target.scope)) return unseen(step, context)
      return { step: { ...step, target: located.target }, dropped: false, seen: true }
    default:
      return { step, expected: readingOf(located), dropped: false, seen: true }
  }
}

async function checkStep(asked: CopilotStep, context: Context): Promise<CopilotProposal> {
  return fromLocated(asked, await locate(looseStep(asked, context.id).target, context.find), context)
}

function withClosingPresses(proposals: CopilotProposal[]): CopilotProposal[] {
  return proposals.map((proposal, index) => {
    const { step, seen } = proposal
    const scope = step.target.scope
    if (step.kind !== StepKind.press || !scope) return proposal
    const isLast = !proposals.slice(index + 1).some((later) => same(later.step.target.scope, scope))
    return isLast && (!seen || isDialogOpen(scope)) ? { ...proposal, step: { ...step, closes: true } } : proposal
  })
}

type CheckCache = Map<string, CopilotProposal>

/**
 * Checks an answer's steps in order. A step still being written, the last of an answer that isn't over, waits. Steps
 * already checked for this request aren't checked again.
 */
async function checkAnswer({ steps = [] }: CopilotAnswer, isOver: boolean, cache: CheckCache) {
  const find = createLookup()
  const ready = isOver ? steps : steps.slice(0, -1)
  const proposals: CopilotProposal[] = []
  for (const [index, asked] of ready.entries()) {
    const key = `${String(index)}${JSON.stringify(asked)}`
    const known = cache.get(key)
    // oxlint-disable-next-line no-await-in-loop -- a step's place depends on the steps before it
    const proposal = known ?? (await checkStep(asked, { id: `step-${String(index + 1)}`, earlier: proposals, find }))
    cache.set(key, proposal)
    proposals.push(proposal)
  }
  return withClosingPresses(proposals)
}

export { checkAnswer, CopilotInvalidKind, fitToStep, isReading }
export type { CheckCache, CopilotInvalid, CopilotProposal }
