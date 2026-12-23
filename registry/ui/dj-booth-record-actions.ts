import { cueText, deckFor, deckLetter, numberOf, playing, quoted, when, type Cue } from "@/components/ui/dj-booth-agent"
import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { scratchOffset, scratchStyles, ScratchStyle } from "@/components/ui/dj-booth-gestures"
import type { PlanItem } from "@/components/ui/dj-booth-primitive"
import type { BoothControl } from "@/components/ui/dj-booth-view"
import { unavailable } from "@/lib/action-refusal"
import { isOneOf } from "@/lib/narrow"

/** The booth once an action may act on it, and how the action says what it did. */
type ReadyBooth = {
  engine: DjEngine
  did: (
    text: string,
    controls: readonly BoothControl[],
    from?: number,
    lasts?: number,
    scheduled?: readonly PlanItem[],
  ) => string
}

const nudgeAmount = 0.06
const backspinSeconds = 1.3
const longestScratch = 8

/** The agent's hands on a record: a push, a scratch and a throw backwards. */
function createRecordActions(
  booth: (action: string) => ReadyBooth,
  planned: (cue: Cue, time: number, text: string) => PlanItem[],
) {
  return {
    /** Pushes the platter ahead (beats above 0) or drags it back, by up to half a beat, to line up the kicks. */
    nudge(deck: unknown, beats: unknown) {
      const ready = booth("nudge")
      const id = deckFor("nudge", deck)
      const shift = numberOf(beats)
      if (shift === null || shift === 0 || Math.abs(shift) > 0.5) {
        return unavailable("nudge", `takes a fraction of a beat from -0.5 to 0.5, not ${quoted(beats)}`)
      }
      const beat = ready.engine.beat(id)
      if (!playing(ready.engine, id) || !beat) {
        return unavailable("nudge", `isn't available: deck ${deckLetter(id)} isn't playing`)
      }
      const seconds = (Math.abs(shift) * 60) / beat.bpm / nudgeAmount
      ready.engine.nudge(id, shift > 0 ? nudgeAmount : -nudgeAmount, seconds)
      return ready.did(
        `Deck ${deckLetter(id)} ${shift > 0 ? "pushed ahead" : "held back"} by ${String(Math.abs(shift))} beats.`,
        [`${id}.platter`],
        ready.engine.now(),
        seconds,
      )
    },
    /**
     * Scratches a playing record for `beats` beats (1 by default, up to 8) from `at` or now, and leaves it where it
     * would have been, in time: "baby" back and forth, "tear" back in one pull and forward in two, or "scribble", a
     * fast tremble.
     */
    scratch(deck: unknown, beats: unknown = 1, style: unknown = ScratchStyle.baby, at?: unknown) {
      const ready = booth("scratch")
      const id = deckFor("scratch", deck)
      const length = numberOf(beats)
      if (length === null || !Number.isInteger(length) || length < 1 || length > longestScratch) {
        return unavailable("scratch", `takes 1 to ${String(longestScratch)} beats, not ${quoted(beats)}`)
      }
      if (!isOneOf(scratchStyles, style)) {
        return unavailable("scratch", `takes a style, "baby", "tear" or "scribble", not ${quoted(style)}`)
      }
      const { engine } = ready
      const beat = engine.beat(id)
      if (!playing(engine, id) || !beat) {
        return unavailable("scratch", `isn't available: deck ${deckLetter(id)} isn't playing`)
      }
      const timing = when("scratch", engine, at)
      const secondsPerBeat = 60 / beat.bpm
      const seconds = length * secondsPerBeat
      if (engine.scratching(id, timing.time, timing.time + seconds)) {
        return unavailable("scratch", `isn't available then: another scratch has deck ${deckLetter(id)}`)
      }
      if (!engine.scratch(id, timing.time, seconds, scratchOffset(style, secondsPerBeat))) {
        return unavailable("scratch", "isn't available: this browser can't play a record by hand")
      }
      return ready.did(
        `Deck ${deckLetter(id)} scratches ${String(length)} beat${length === 1 ? "" : "s"} (${style}), ${cueText(timing.cue)}.`,
        [`${id}.platter`],
        timing.time,
        seconds,
        planned(timing.cue, timing.time, `${deckLetter(id)} scratch`),
      )
    },
    /** Throws a playing record backwards at `at` (now by default) and stops its motor: it spins back to a halt. */
    backspin(deck: unknown, at?: unknown) {
      const ready = booth("backspin")
      const id = deckFor("backspin", deck)
      const { engine } = ready
      if (!playing(engine, id)) {
        return unavailable("backspin", `isn't available: deck ${deckLetter(id)} isn't playing`)
      }
      const timing = when("backspin", engine, at)
      if (engine.scratching(id, timing.time, timing.time + backspinSeconds)) {
        return unavailable("backspin", `isn't available then: a scratch has deck ${deckLetter(id)}`)
      }
      if (!engine.throwBack(id, timing.time)) {
        return unavailable("backspin", "isn't available: this browser can't play a record by hand")
      }
      engine.stop(id, timing.time)
      engine.lift(id, timing.time + backspinSeconds)
      return ready.did(
        `Deck ${deckLetter(id)} spins back and stops, ${cueText(timing.cue)}.`,
        [`${id}.platter`],
        timing.time,
        backspinSeconds,
        planned(timing.cue, timing.time, `${deckLetter(id)} backspin`),
      )
    },
  }
}

export { createRecordActions }
export type { ReadyBooth }
