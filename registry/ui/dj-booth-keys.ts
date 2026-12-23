import type { KeyboardEvent } from "react"

import type { DjEngine, MovingControl } from "@/components/ui/dj-booth-engine"
import { nudge, press, togglePlay, turn } from "@/components/ui/dj-booth-hands"
import { MasterControl, type DeckId } from "@/components/ui/dj-booth-view"

/** What a key does on the booth. */
export const KeyAction = { play: "play", cue: "cue", nudge: "nudge", step: "step" } as const
export type KeyAction = (typeof KeyAction)[keyof typeof KeyAction]
type KeyMove =
  | { kind: typeof KeyAction.play; deck: DeckId }
  | { kind: typeof KeyAction.cue; deck: DeckId }
  | { kind: typeof KeyAction.nudge; deck: DeckId; ahead: boolean }
  | { kind: typeof KeyAction.step; control: MovingControl; by: number }

type KeyBinding = { code: string; move: KeyMove }

const faderStep = 0.1
const pitchStep = 0.0125
const crossfaderStep = 0.1
const settleSeconds = 0.05

// Spec: keys by their place on the keyboard (`KeyboardEvent.code`), so deck A sits under the left hand and deck B under
// the right on any layout; the shortcut list names each by the letter the person's layout prints on it.
const djBoothKeys: readonly KeyBinding[] = [
  { code: "KeyQ", move: { kind: KeyAction.play, deck: "a" } },
  { code: "KeyW", move: { kind: KeyAction.cue, deck: "a" } },
  { code: "KeyE", move: { kind: KeyAction.step, control: "a.fader", by: faderStep } },
  { code: "KeyD", move: { kind: KeyAction.step, control: "a.fader", by: -faderStep } },
  { code: "KeyA", move: { kind: KeyAction.nudge, deck: "a", ahead: false } },
  { code: "KeyS", move: { kind: KeyAction.nudge, deck: "a", ahead: true } },
  { code: "KeyZ", move: { kind: KeyAction.step, control: "a.pitch", by: -pitchStep } },
  { code: "KeyX", move: { kind: KeyAction.step, control: "a.pitch", by: pitchStep } },
  { code: "KeyG", move: { kind: KeyAction.step, control: MasterControl.crossfader, by: -crossfaderStep } },
  { code: "KeyH", move: { kind: KeyAction.step, control: MasterControl.crossfader, by: crossfaderStep } },
  { code: "KeyP", move: { kind: KeyAction.play, deck: "b" } },
  { code: "KeyO", move: { kind: KeyAction.cue, deck: "b" } },
  { code: "KeyU", move: { kind: KeyAction.step, control: "b.fader", by: faderStep } },
  { code: "KeyJ", move: { kind: KeyAction.step, control: "b.fader", by: -faderStep } },
  { code: "KeyK", move: { kind: KeyAction.nudge, deck: "b", ahead: false } },
  { code: "KeyL", move: { kind: KeyAction.nudge, deck: "b", ahead: true } },
  { code: "KeyN", move: { kind: KeyAction.step, control: "b.pitch", by: -pitchStep } },
  { code: "KeyM", move: { kind: KeyAction.step, control: "b.pitch", by: pitchStep } },
]

const byCode = new Map(djBoothKeys.map((binding) => [binding.code, binding.move]))

const typingSelector =
  'input:not([type="range"]), textarea, select, [contenteditable], [role="listbox"], [role="option"]'

const takesTyping = (target: EventTarget) => target instanceof Element && target.closest(typingSelector) !== null

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function playKey(engine: DjEngine, move: KeyMove, repeat: boolean): MovingControl | null {
  if (move.kind === KeyAction.nudge) {
    nudge(engine, move.deck, move.ahead)
    return null
  }
  if (repeat) {
    if (move.kind !== KeyAction.step) return null
  } else if (move.kind === KeyAction.play) {
    togglePlay(engine, move.deck)
    return null
  } else if (move.kind === KeyAction.cue) {
    press(engine, `${move.deck}.cue`)
    return null
  }
  const { control, by } = move
  const min = control.endsWith(".pitch") ? -1 : 0
  const value = clamp(engine.read(control, engine.now() + settleSeconds) + by, min, 1)
  turn(engine, control, value)
  return control
}

type KeysSetup = {
  engine: () => DjEngine | null
  disabled: () => boolean
  /** Draws a control where the key put it, ahead of the sound. */
  aim: (control: MovingControl, value: number, engine: DjEngine) => void
}

/**
 * The booth's keyboard, while focus is inside it: play, cue, push and hold back each record, ride its fader and pitch,
 * and the crossfader, from the keys in `djBoothKeys`. A key in a text field or an open list types as usual.
 */
function createKeys({ engine, disabled, aim }: KeysSetup) {
  return {
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const running = engine()
      const move = byCode.get(event.code)
      if (!running || !move || disabled() || event.ctrlKey || event.metaKey || event.altKey) return
      if (takesTyping(event.target)) return
      event.preventDefault()
      const moved = playKey(running, move, event.repeat)
      if (moved) aim(moved, running.read(moved, running.now() + settleSeconds), running)
    },
  }
}

export { createKeys, djBoothKeys }
export type { KeyBinding, KeyMove }
