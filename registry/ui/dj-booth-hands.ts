import type { PointerEvent } from "react"

import type { DjEngine, MovingControl } from "@/components/ui/dj-booth-engine"
import {
  faderDrag,
  knobDrag,
  onRecord,
  onRim,
  projector,
  reach,
  rimPush,
  turned,
  Grip,
  type Reach,
  type Screen,
  type StageBox,
} from "@/components/ui/dj-booth-pointer"
import type { TouchStep } from "@/components/ui/dj-booth-touch"
import {
  recordSpeed,
  bandIds,
  DeckPart,
  type DeckId,
  type BoothControl,
  type Point,
  type Shot,
} from "@/components/ui/dj-booth-view"
import { PointerType } from "@/lib/change-reason"
import { isOneOf } from "@/lib/narrow"

const dragGlideSeconds = 0.03
const rimPushSeconds = 0.08
const nudgeSeconds = 0.25
const nudgeAmount = 0.06
const pressSlopPixels = 8

const deckOf = (control: string): DeckId => (control.startsWith("b") ? "b" : "a")

/** Starts a deck's record from where it is, needle down, or brakes it to a stop. */
function togglePlay(engine: DjEngine, deck: DeckId) {
  if (!engine.deck(deck).track) return
  if (engine.read(`${deck}.motor`) > 0.5) {
    engine.stop(deck)
    return
  }
  if (!engine.deck(deck).needleDown) engine.drop(deck)
  engine.start(deck)
}

/** A person's press on a kill, a cue or a start button. */
function press(engine: DjEngine, control: BoothControl) {
  const [first, second, band] = control.split(".")
  const deck = deckOf(first ?? "a")
  if (second === DeckPart.start) togglePlay(engine, deck)
  else if (second === DeckPart.cue) engine.cue(deck, engine.read(control) < 0.5)
  else if (second === DeckPart.kill && isOneOf(bandIds, band)) engine.kill(deck, band, engine.read(control) < 0.5)
}

/** A person's move of a knob or a fader to `value`, gliding. */
function turn(engine: DjEngine, control: MovingControl, value: number) {
  engine.move(control, value, { over: dragGlideSeconds })
}

/** A person's push on a platter (ahead above 0, back below), as a key or a button does it. */
function nudge(engine: DjEngine, deck: DeckId, ahead: boolean) {
  engine.nudge(deck, ahead ? nudgeAmount : -nudgeAmount, nudgeSeconds)
}

type OnRecord = {
  deck: DeckId
  /** Where the finger is, from the spindle. */
  at: Point
  /** Whether it holds the record, or only pushes its rim. */
  holds: boolean
}

type Held = {
  reach: Reach
  start: Screen
  lastAt: number
  moved: boolean
  drag: ((moved: Screen) => number) | null
  record: OnRecord | null
  origin: { left: number; top: number }
  box: StageBox
}

function where(event: PointerEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect()
  return { at: { x: event.clientX - box.left, y: event.clientY - box.top }, box }
}

type HandsSetup = {
  engine: () => DjEngine | null
  /** The camera's shot on a stage of this width-to-height ratio. */
  shot: (aspect: number) => Shot
  disabled: () => boolean
  /** Marks a control while a finger holds it, for its ring. */
  hold: (control: BoothControl, on: boolean) => void
  /** Draws a control where the finger put it, ahead of the sound. */
  aim: (control: MovingControl, value: number, engine: DjEngine) => void
}

const isMoving = (control: BoothControl): control is MovingControl =>
  !control.endsWith(".platter") &&
  !control.endsWith(".start") &&
  !control.endsWith(".cue") &&
  !control.includes(".kill.")

function holdOrPush(engine: DjEngine, deck: DeckId, at: Point | null, stamp: number): OnRecord | null {
  if (!at) return null
  if (onRim(at) || !engine.deck(deck).track) return { deck, at, holds: false }
  const { held, needleDown } = engine.deck(deck)
  const holds = held || engine.grab(deck, stamp)
  if (holds && !needleDown) engine.drop(deck)
  return { deck, at, holds }
}

// Spec: a page gets one move a frame; the event holds every step the finger took since the last one.
function trail({ nativeEvent }: PointerEvent<HTMLElement>): readonly globalThis.PointerEvent[] {
  const between = "getCoalescedEvents" in nativeEvent ? nativeEvent.getCoalescedEvents() : []
  return between.length > 0 ? between : [nativeEvent]
}

/**
 * Fingers and a mouse on the booth's stage: a knob turns with a drag up or down, a fader follows the finger along its
 * slot, a button presses on release, a finger on a record holds it and drags it under the needle, and one on its rim
 * pushes it ahead or holds it back. Each finger holds its own control, so a record and the crossfader move together.
 */
function createHands({ engine, shot, disabled, hold, aim }: HandsSetup) {
  const held = new Map<number, Held>()
  const release = (event: PointerEvent<HTMLElement>, pressed: boolean) => {
    const finger = held.get(event.pointerId)
    if (!finger) return
    held.delete(event.pointerId)
    hold(finger.reach.control, false)
    const running = engine()
    const { record } = finger
    const stillHeld = [...held.values()].some((other) => other.record?.holds && other.record.deck === record?.deck)
    if (record?.holds && !stillHeld) running?.letGo(record.deck, event.timeStamp)
    if (pressed && running && finger.reach.grip === Grip.press && !finger.moved) press(running, finger.reach.control)
  }

  const turnRecord = (running: DjEngine, finger: Held, record: OnRecord, event: PointerEvent<HTMLElement>) => {
    const { box, origin, lastAt } = finger
    const seen = shot(box.width / Math.max(1, box.height))
    let around = 0
    const steps = trail(event).map(({ clientX, clientY, timeStamp }): TouchStep => {
      const at = onRecord(seen, box, record.deck, { x: clientX - origin.left, y: clientY - origin.top })
      const by = at ? turned(record.at, at) : 0
      if (at) record.at = at
      around += by
      return { by: by / recordSpeed, stamp: timeStamp }
    })
    if (record.holds) running.drag(record.deck, steps)
    else if (around !== 0)
      running.nudge(record.deck, rimPush(around, (event.timeStamp - lastAt) / 1000), rimPushSeconds)
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const running = engine()
      if (!running || disabled() || (event.pointerType === PointerType.mouse && event.button !== 0)) return
      event.currentTarget.focus({ preventScroll: true })
      const { at, box } = where(event)
      const seen = shot(box.width / Math.max(1, box.height))
      const found = reach(running, seen, box, at)
      if (!found) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const { control } = found
      const project = projector(seen, box)
      const drag =
        found.grip === Grip.knob && isMoving(control)
          ? knobDrag(running.read(control))
          : found.grip === Grip.fader && isMoving(control)
            ? faderDrag(control, running.read(control), project)
            : null
      const record =
        found.grip === Grip.platter
          ? holdOrPush(running, deckOf(control), onRecord(seen, box, deckOf(control), at), event.timeStamp)
          : null
      held.set(event.pointerId, {
        reach: found,
        start: at,
        lastAt: event.timeStamp,
        moved: false,
        drag,
        record,
        origin: { left: box.left, top: box.top },
        box: { width: box.width, height: box.height },
      })
      if (!record?.holds) hold(control, true)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const finger = held.get(event.pointerId)
      const running = engine()
      if (!finger || !running) return
      // Perf: the stage's box from the press, so a move reads no layout.
      const at = { x: event.clientX - finger.origin.left, y: event.clientY - finger.origin.top }
      const moved = { x: at.x - finger.start.x, y: at.y - finger.start.y }
      finger.moved ||= Math.hypot(moved.x, moved.y) > pressSlopPixels
      const { control } = finger.reach
      if (finger.drag && isMoving(control)) {
        const value = finger.drag(moved)
        turn(running, control, value)
        aim(control, value, running)
      }
      if (finger.record) turnRecord(running, finger, finger.record, event)
      finger.lastAt = event.timeStamp
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      release(event, true)
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      release(event, false)
    },
  }
}

export { createHands, nudge, press, togglePlay, turn }
