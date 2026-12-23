import { elementOf, observe, type ObservedChange } from "@ui-sdk/react/observe"

import { isElementOf, isOneOf } from "@/lib/narrow"
import { StepComponent, StepKind, type Reading, type StepTarget } from "@/lib/page-step"
import { confirmationOf } from "@/lib/page-step-act"
import { componentOf, isPartOf, openComponent } from "@/lib/page-step-agent"
import { isOffLimits, isPrivate, nameOf, placeOf, pressableRow, pressableSelector, rowTitle } from "@/lib/page-step-dom"
import { optionsOf, redacted, stateKeys, wordsFor } from "@/lib/page-step-value"
import { ChangeReason } from "@/lib/change-reason"

type SetEvent = {
  kind: typeof StepKind.set
  target: StepTarget
  key: string
  now: Reading
  previous: Reading
  /** A password, a card, a code or a field the app marked: its value never leaves the page. */
  secret: boolean
  options: Reading[] | undefined
  confirm: string | undefined
}

type PressEvent = {
  kind: typeof StepKind.press
  target: StepTarget
  item?: string | undefined
  confirm: string | undefined
}

/** Something a person did to a control. */
type PersonEvent = SetEvent | PressEvent

/** How to tell a person's actions from a script's or an agent's. */
type PersonDetection = {
  byPerson: (change: ObservedChange) => boolean
  pressedByPerson: (event: Event) => boolean
}

const personSources = ["mouse", "touch", "pen", "keyboard", "virtual"]
const dialogKinds = ["dialog", "alert-dialog", "drawer"]
const secretKinds = ["password-input", "otp-input"]

/** The fields a person types in, whose value changes on every key. */
const typedKinds = ["input", "textarea", "number-input", "autocomplete", "date-picker", "date-input"]
const fieldKinds = [...typedKinds, "color-picker", "combobox", "inline-edit", "select", "slider"]

const person: PersonDetection = {
  byPerson: (change) => personSources.includes(change.source),
  pressedByPerson: (event) => event.isTrusted,
}

const hiddenReading: Reading = { value: null, text: "" }

function explainsPress({ reason, component }: ObservedChange) {
  return reason.endsWith("press") && reason !== ChangeReason.outsidePress && !dialogKinds.includes(component)
}

function isSecretChange({ component, value, previous }: ObservedChange, element: Element) {
  return value === redacted || previous === redacted || secretKinds.includes(component) || isPrivate(element)
}

// Workaround: UI SDK types elementOf as always finding one, but it returns undefined for a ref whose element is gone.
function elementStillIn(ref: string): HTMLElement | undefined {
  return elementOf(ref)
}

function setOf(change: ObservedChange): SetEvent | undefined {
  const element = elementStillIn(change.ref)
  if (!element || !change.label || isOffLimits(element)) return undefined
  const secret = isSecretChange(change, element)
  const component = secret || typedKinds.includes(change.component) ? undefined : componentOf(change.ref)
  const read = (value: unknown): Reading => (secret ? hiddenReading : { value, text: wordsFor(component, value) })
  return {
    kind: StepKind.set,
    target: { component: change.component, label: change.label, ...placeOf(element) },
    key: change.key,
    now: read(change.value),
    previous: read(change.previous),
    secret,
    options: secret ? undefined : optionsOf(component),
    confirm: element.closest("[data-agent-confirm]")?.getAttribute("data-agent-confirm") ?? undefined,
  }
}

function menuOf(item: Element): StepTarget | undefined {
  const popup = item.closest("[role='menu']")
  if (!popup) return undefined
  const trigger =
    document.querySelector(`[aria-controls="${CSS.escape(popup.id)}"]`) ??
    document.querySelector("[aria-haspopup='menu'][aria-expanded='true']")
  const label = trigger ? nameOf(trigger) : openComponent(StepComponent.menu)?.label
  return label ? { component: StepComponent.menu, label, ...(trigger ? placeOf(trigger) : {}) } : undefined
}

function rowPressOf(origin: Element): PressEvent | undefined {
  const row = origin.closest("input, select, textarea, label") ? null : pressableRow(origin)
  const label = row && rowTitle(row)
  if (!row || !label) return undefined
  return {
    kind: StepKind.press,
    target: { component: StepComponent.row, label, ...placeOf(row) },
    confirm: confirmationOf(row),
  }
}

function pressOf(origin: Element): PressEvent | undefined {
  const pressable = origin.closest<HTMLElement>(pressableSelector)
  if (!pressable) return rowPressOf(origin)
  const label = nameOf(pressable)
  if (!label) return undefined
  const confirm = confirmationOf(pressable)
  if (pressable.matches("[role^='menuitem']")) {
    const target = menuOf(pressable)
    return target && { kind: StepKind.press, target, item: label, confirm }
  }
  const component = pressable.matches("a[href], [role='link']") ? StepComponent.link : StepComponent.button
  return { kind: StepKind.press, target: { component, label, ...placeOf(pressable) }, confirm }
}

function ancestorsOf(element: Element) {
  const ancestors: Element[] = []
  for (let each: Element | null = element; each; each = each.parentElement) ancestors.push(each)
  return ancestors
}

/**
 * Tells what a person does to the page's controls: the values they change and the presses that no change explains.
 *
 * Workaround: UI SDK's `observe` (0.1.0-beta.25) reports every value but no press: not a `Button`, a `Link`, a menu's
 * item by name, or a row that opens its record. One delegated listener hears those.
 */
function watchPerson(
  listener: (event: PersonEvent) => void,
  { byPerson, pressedByPerson }: PersonDetection = person,
): () => void {
  let gesture = { explained: false, heard: false }
  const unsubscribe = observe((change) => {
    if (!byPerson(change)) return
    if (explainsPress(change)) gesture.explained = true
    if (!isOneOf(stateKeys, change.key)) return
    const event = setOf(change)
    if (event) listener(event)
  })

  const startGesture = () => {
    gesture = { explained: false, heard: false }
  }

  const hearPress = (event: Event, origin: Element) => {
    if (!pressedByPerson(event) || isOffLimits(origin) || isPrivate(origin)) return
    if (gesture.heard) startGesture()
    const current = gesture
    current.heard = true
    const press = pressOf(origin)
    if (!press) return
    const ancestors = ancestorsOf(origin)
    const isMenu = press.target.component === StepComponent.menu
    const isPlainPress = press.target.component === StepComponent.button
    setTimeout(() => {
      if (!isMenu && (current.explained || (isPlainPress && isPartOf(ancestors, fieldKinds)))) return
      listener(press)
    })
  }
  const hearClick = (event: MouseEvent) => {
    if (isElementOf(event.target, "Element")) hearPress(event, event.target)
  }
  const hearKey = (event: KeyboardEvent) => {
    startGesture()
    const { target } = event
    const isOnRow = event.key === "Enter" && isElementOf(target, "Element") && pressableRow(target) === target
    if (isOnRow) hearPress(event, target)
  }

  document.addEventListener("pointerdown", startGesture, true)
  document.addEventListener("keydown", hearKey, true)
  document.addEventListener("click", hearClick, true)
  return () => {
    unsubscribe()
    document.removeEventListener("pointerdown", startGesture, true)
    document.removeEventListener("keydown", hearKey, true)
    document.removeEventListener("click", hearClick, true)
  }
}

export { typedKinds, watchPerson }
export type { PersonDetection, PersonEvent, PressEvent, SetEvent }
