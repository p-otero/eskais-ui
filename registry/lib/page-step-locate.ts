import { isOneOf } from "@/lib/narrow"
import { StepComponent, type Reading, type StepTarget } from "@/lib/page-step"
import { elementFor, lookUp, type Lookup, type PageComponent } from "@/lib/page-step-agent"
import { until } from "@/lib/page-step-changes"
import {
  closedPlaceOf,
  isCovered,
  isWithinReach,
  nameOf,
  placeOf,
  rowOf,
  rowTitle,
  scopeOf,
  shownPressables,
  shownRows,
} from "@/lib/page-step-dom"
import { same } from "@/lib/page-step-text"
import { keyOf, wordsFor } from "@/lib/page-step-value"

/**
 * Where a step's control is: `behind` a button that swaps it in, as a cell that turns into its field; `hidden` in a
 * closed tab or section; `covered` by an open dialog; `moved` when one like it is somewhere else.
 */
const Place = {
  found: "found",
  behind: "behind",
  hidden: "hidden",
  covered: "covered",
  moved: "moved",
  ambiguous: "ambiguous",
  missing: "missing",
} as const

/** Where a saved control is now. */
type Located =
  | { place: typeof Place.found; element: HTMLElement; component: PageComponent | undefined }
  | { place: typeof Place.behind; element: HTMLElement; text: string }
  | { place: typeof Place.hidden; element: HTMLElement; opener: string }
  | { place: typeof Place.moved; element: HTMLElement; target: StepTarget }
  | { place: typeof Place.ambiguous; count: number }
  | { place: typeof Place.missing | typeof Place.covered }

type Candidate = { element: HTMLElement; component: PageComponent | undefined }

const missing: Located = { place: Place.missing }

const pressables: readonly string[] = [StepComponent.button, StepComponent.link]

function isOnRow(element: Element, { row }: StepTarget) {
  return row === undefined || same(rowOf(element), row)
}

function isInPlace(element: Element, target: StepTarget) {
  return isOnRow(element, target) && (target.scope === undefined || same(scopeOf(element), target.scope))
}

function oneOf(candidates: Candidate[]): Located {
  const open = candidates.filter(({ element }) => !isCovered(element))
  const [first, ...others] = open
  if (first === undefined) return candidates.length > 0 ? { place: Place.covered } : missing
  return others.length > 0 ? { place: Place.ambiguous, count: open.length } : { place: Place.found, ...first }
}

async function fieldsNamed(target: StepTarget, find: Lookup, kind: string | undefined): Promise<Candidate[]> {
  const components = await find(target.label, kind)
  return components.flatMap((component) => {
    if (kind === undefined && keyOf(component) === undefined) return []
    if (!same(component.label, target.label)) return []
    const element = elementFor(component)
    return element && isWithinReach(element) ? [{ component, element }] : []
  })
}

function rowsNamed({ label }: StepTarget): Candidate[] {
  return shownRows()
    .filter((row) => same(rowTitle(row), label))
    .map((element) => ({ element, component: undefined }))
}

function pressablesNamed({ label }: StepTarget): Candidate[] {
  return shownPressables((name) => same(name, label)).map((element) => ({ element, component: undefined }))
}

function buttonsThatShow(target: StepTarget) {
  const start = `${target.label.toLocaleLowerCase()} `
  return shownPressables((name) => name.toLocaleLowerCase().startsWith(start)).filter(
    (element) => !isCovered(element) && isInPlace(element, target),
  )
}

function behindButton(target: StepTarget): Located {
  const [first, ...others] = buttonsThatShow(target)
  if (first === undefined) return missing
  if (others.length > 0) return { place: Place.ambiguous, count: others.length + 1 }
  return { place: Place.behind, element: first, text: nameOf(first).slice(target.label.length).trim() }
}

function elsewhereOnPage(target: StepTarget, named: Candidate[]): Located {
  const closed = closedPlaceOf(target)
  if (closed) return { place: Place.hidden, element: closed, opener: nameOf(closed) }
  const [first, ...others] = named.filter(({ element }) => !isCovered(element) && isOnRow(element, target))
  if (first === undefined || others.length > 0 || !target.scope) return missing
  return { place: Place.moved, element: first.element, target: { ...target, ...placeOf(first.element) } }
}

async function withComponent(located: Located, target: StepTarget, find: Lookup): Promise<Located> {
  if (located.place !== Place.found || target.component === StepComponent.link) return located
  const { element } = located
  const component = (await find(target.label, target.component)).find((each) => elementFor(each) === element)
  return { ...located, component }
}

async function locatePressable(target: StepTarget, find: Lookup): Promise<Located> {
  const named = pressablesNamed(target)
  const located = oneOf(named.filter(({ element }) => isInPlace(element, target)))
  return located.place === Place.missing ? elsewhereOnPage(target, named) : withComponent(located, target, find)
}

async function locateControl(target: StepTarget, find: Lookup): Promise<Located> {
  const isAnyField = target.component === StepComponent.field
  const named = await fieldsNamed(target, find, isAnyField ? undefined : target.component)
  const located = oneOf(named.filter(({ element }) => isInPlace(element, target)))
  if (located.place !== Place.missing) return located
  const behind = behindButton(target)
  if (behind.place !== Place.missing) return behind
  if (isAnyField || target.component === StepComponent.menu) return elsewhereOnPage(target, named)
  return locateControl({ ...target, component: StepComponent.field }, find)
}

/**
 * Finds a control by what it says and where it is: its words, its row and the dialog, form or section around it. A
 * field that changed its kind is still the same field. Two that match, or none, is an answer too: it never picks one.
 */
function locate(target: StepTarget, find: Lookup = lookUp): Promise<Located> {
  if (target.component === StepComponent.row) {
    const named = rowsNamed(target)
    const located = oneOf(named.filter(({ element }) => isInPlace(element, target)))
    return Promise.resolve(located.place === Place.missing ? elsewhereOnPage(target, named) : located)
  }
  return isOneOf(pressables, target.component) ? locatePressable(target, find) : locateControl(target, find)
}

const settledPlaces: readonly Located["place"][] = [Place.found, Place.behind, Place.hidden, Place.ambiguous]

/** Waits for a control that a press, a load or a dialog is about to bring. */
function waitFor(target: StepTarget, { timeout, signal }: { timeout: number; signal?: AbortSignal | undefined }) {
  return until(
    () => locate(target),
    ({ place }) => settledPlaces.includes(place),
    { timeout, signal },
  )
}

/** The control to point at: itself, or the button or tab that leads to it. */
function elementOfLocated(located: Located): HTMLElement | undefined {
  return "element" in located ? located.element : undefined
}

/** What a control holds now, in its own value and in the words it shows. */
function readingOf(located: Located): Reading | undefined {
  if (located.place === Place.behind) return { value: undefined, text: located.text }
  if (located.place !== Place.found || !located.component) return undefined
  const key = keyOf(located.component)
  if (key === undefined) return undefined
  const value = located.component[key]
  return { value, text: wordsFor(located.component, value) }
}

export { elementOfLocated, locate, Place, readingOf, waitFor }
export type { Located }
