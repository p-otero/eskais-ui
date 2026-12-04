import { ValueType } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"
import { normalizeShortcut } from "./shortcuts.ts"

/** How long the second key of a sequence (`g o`) may wait for, in ms. */
export const sequenceTimeout = 1200

const Modifier = { mod: "mod", ctrl: "ctrl", meta: "meta", alt: "alt", shift: "shift" } as const

const keyNames = new Map([
  ["esc", "escape"],
  ["space", " "],
  ["up", "arrowup"],
  ["down", "arrowdown"],
  ["left", "arrowleft"],
  ["right", "arrowright"],
  ["del", "delete"],
  ["return", "enter"],
])

const textInputTypes = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
])

/** Whether this browser runs on Apple's platforms, where `mod` is ⌘ rather than Ctrl. Read at the key press. */
export function isApplePlatform(): boolean {
  if (typeof navigator === ValueType.undefined) return false
  const data: unknown = Reflect.get(navigator, "userAgentData")
  const platform = isRecord(data) && isString(data.platform) ? data.platform : navigator.platform
  return /mac|iphone|ipad|ipod/iu.test(platform)
}

/** Whether keys typed at `target` are text: a text field, a textarea, a select or anything contenteditable. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof Element === ValueType.undefined || !(target instanceof Element)) return false
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) return textInputTypes.has(target.type)
  const editable = target.closest("[contenteditable]")
  return editable !== null && editable.getAttribute("contenteditable") !== "false"
}

type Step = { key: string; modifiers: ReadonlySet<string> }

function parseStep(step: string): Step {
  const parts = step.split("+")
  const raw = parts.at(-1) ?? ""
  return { key: keyNames.get(raw) ?? raw, modifiers: new Set(parts.slice(0, -1)) }
}

/** The steps of `keys`, normalized: `"g o"` is two, `"mod+k"` one. */
export function stepsOf(keys: string): readonly string[] {
  return normalizeShortcut(keys).split(" ")
}

/** Whether a step holds ⌘, Ctrl or ⌥, so it runs even while someone types in a field. */
export function hasCommandModifier(step: string): boolean {
  const { modifiers } = parseStep(step)
  return [Modifier.mod, Modifier.ctrl, Modifier.meta, Modifier.alt].some((modifier) => modifiers.has(modifier))
}

const isSymbol = (key: string) => /^[^\p{L}\s]$/u.test(key)

/**
 * Whether `event` presses `step`: `mod` is ⌘ on Apple's platforms and Ctrl elsewhere, letters ignore case, and a
 * symbol or digit (`?`, `1`) matches with whichever Shift or ⌥ the layout needs to type it.
 */
export function matchesStep(step: string, event: KeyboardEvent, apple = isApplePlatform()): boolean {
  const { key, modifiers } = parseStep(step)
  if (event.key.toLowerCase() !== key) return false
  const wants = (modifier: string) => modifiers.has(modifier)
  const ctrl = wants(Modifier.ctrl) || (wants(Modifier.mod) && !apple)
  const meta = wants(Modifier.meta) || (wants(Modifier.mod) && apple)
  if (event.ctrlKey !== ctrl || event.metaKey !== meta) return false
  if (isSymbol(key)) return true
  return event.altKey === wants(Modifier.alt) && event.shiftKey === wants(Modifier.shift)
}

export type KeyBinding = { keys: string; run: (event: KeyboardEvent) => void }

/**
 * A keydown handler for `bindings`: one key, a modifier chord (`mod+k`) or a sequence (`g o`, its keys within
 * `sequenceTimeout`). Plain keys never fire while someone types in a field or composes with an IME. Returns whether
 * it ran one, and prevents the browser's default then.
 */
export function keyHandler(
  bindings: () => readonly KeyBinding[],
  options: { now?: () => number } = {},
): (event: KeyboardEvent) => boolean {
  const now = options.now ?? Date.now
  let pending: { step: string; at: number } | undefined
  return (event) => {
    if (event.isComposing || event.defaultPrevented) return false
    const apple = isApplePlatform()
    const typing = isTypingTarget(event.target)
    const prefix = pending && now() - pending.at <= sequenceTimeout ? pending.step : undefined
    pending = undefined
    const allowed = (step: string) => !typing || hasCommandModifier(step)
    const all = bindings().map((binding) => ({ binding, steps: stepsOf(binding.keys) }))
    const sequencesFirst =
      prefix === undefined
        ? all
        : [...all.filter((entry) => entry.steps.length > 1), ...all.filter((entry) => entry.steps.length === 1)]
    for (const { binding, steps } of sequencesFirst) {
      const [first, second] = steps
      if (first === undefined) continue
      const step = second === undefined ? first : prefix === first ? second : undefined
      if (step === undefined || !allowed(step) || !matchesStep(step, event, apple)) continue
      event.preventDefault()
      binding.run(event)
      return true
    }
    for (const { steps } of all) {
      const [first, second] = steps
      if (first === undefined || second === undefined || !allowed(first) || !matchesStep(first, event, apple)) continue
      pending = { step: first, at: now() }
      return true
    }
    return false
  }
}
