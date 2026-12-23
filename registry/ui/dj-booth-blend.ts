import {
  cueText,
  deckFor,
  deckLetter,
  lastBarOf,
  later,
  numberOf,
  phraseAfter,
  playing,
  quoted,
  timeOf,
  when,
  type Cue,
} from "@/components/ui/dj-booth-agent"
import type { DjEngine, MovingControl } from "@/components/ui/dj-booth-engine"
import { handSeconds } from "@/components/ui/dj-booth-gestures"
import type { PlanItem } from "@/components/ui/dj-booth-primitive"
import type { DeckId } from "@/components/ui/dj-booth-view"
import { unavailable } from "@/lib/action-refusal"
import { isOneOf } from "@/lib/narrow"

/** A blend's shape: the decks, its first bar and when each step falls on the audio clock. */
type BlendSteps = {
  out: DeckId
  into: DeckId
  cue: { deck: DeckId; bar: number; beat: number }
  bars: number
  filter: boolean
  /** The pitch fader position (-1 to 1) that plays the incoming record at the outgoing tempo. */
  pitch: number
  firstBeat: number
  secondsPerBar: number
  times: { start: number; swap: number; out: number; end: number }
  /** The incoming record's pitch, in percent. */
  percent: number
}

/** What an agent passes to `blend` and `rehearse`, as it passed it. */
type BlendRequest = { from: unknown; to: unknown; at?: unknown; bars?: unknown; style?: unknown }

const BlendStyle = { swap: "swap", filter: "filter" } as const
const blendStyles = Object.values(BlendStyle)
const blendLead = 2

/** Checks a blend against the booth and works out its shape, refusing for `action` with why when it can't play. */
function blendFor(action: string, engine: DjEngine, pitchRange: number, request: BlendRequest): BlendSteps {
  const { from, to, at, bars, style } = request
  const out = deckFor(action, from)
  const into = deckFor(action, to)
  if (out === into) return unavailable(action, `takes two different decks, like ${action}("A", "B")`)
  const track = engine.deck(into).track
  if (!track) return unavailable(action, `isn't available: deck ${deckLetter(into)} has no record`)
  if (playing(engine, into)) return unavailable(action, `isn't available: deck ${deckLetter(into)} is already playing`)
  const beat = engine.beat(out)
  if (!playing(engine, out) || !beat)
    return unavailable(action, `isn't available: deck ${deckLetter(out)} isn't playing`)
  const kind = style ?? BlendStyle.swap
  if (!isOneOf(blendStyles, kind)) return unavailable(action, `takes a style, "swap" or "filter", not ${quoted(style)}`)
  const length = bars === undefined || bars === null ? 16 : numberOf(bars)
  if (length === null || !Number.isInteger(length) || length < 4 || length > 64 || length % 4 !== 0) {
    return unavailable(action, `takes 4 to 64 bars in fours, not ${quoted(bars)}`)
  }
  const firstPhrase: Cue = { deck: out, bar: phraseAfter(beat.bar + blendLead, engine.deck(out).track?.map), beat: 1 }
  const timing = when(action, engine, at, firstPhrase)
  const { cue } = timing
  if (!cue) return unavailable(action, `takes a bar to start on, like "${deckLetter(out)}:33", not "now"`)
  const tempo = engine.beat(out, timing.time)?.bpm ?? beat.bpm
  const range = pitchRange * 100
  const percent = Math.round((tempo / track.bpm - 1) * 10000) / 100
  if (Math.abs(percent) > range) {
    return unavailable(
      action,
      `can't match: ${track.title} needs ${percent.toFixed(2)} % to play at ${tempo.toFixed(2)} BPM, past ±${String(range)} %`,
    )
  }
  const outTrack = engine.deck(out).track
  const lastBar = outTrack ? lastBarOf(outTrack) : 0
  if (cue.deck === out && cue.bar + length > lastBar) {
    return unavailable(
      action,
      `can't end in time: ${String(length)} bars from ${cueText(cue)} pass deck ${deckLetter(out)}'s last bar, ${String(lastBar)}`,
    )
  }
  const timeAt = (offset: number) => {
    const time = timeOf(engine, later(cue, offset))
    return typeof time === "number" ? time : unavailable(action, `can't happen then: ${time}`)
  }
  return {
    out,
    into,
    cue,
    bars: length,
    filter: kind === BlendStyle.filter,
    pitch: percent / range,
    percent,
    firstBeat: track.firstBeat,
    secondsPerBar: (4 * 60) / tempo,
    times: { start: timing.time, swap: timeAt(length / 2), out: timeAt(length - length / 4), end: timeAt(length) },
  }
}

const onAirFader = 0.85
const filterClosed = 0.2
const pitchGlideSeconds = 0.4
const brakeSeconds = 0.8

function setAtHandSpeed(engine: DjEngine, control: MovingControl, value: number, at = engine.now()) {
  engine.move(control, value, { at, over: handSeconds(control, value - engine.read(control, at)) })
}

/** Sets every move of a blend on the engine and returns them for the plan. */
function setBlend(engine: DjEngine, blend: BlendSteps): PlanItem[] {
  const { out, into, cue, bars, filter, secondsPerBar, times } = blend
  const quarter = bars / 4
  const half = bars / 2
  engine.move(`${into}.pitch`, blend.pitch, { over: pitchGlideSeconds })
  setAtHandSpeed(engine, `${into}.low`, 0)
  setAtHandSpeed(engine, `${into}.filter`, 0.5)
  setAtHandSpeed(engine, `${into}.fader`, 0)
  engine.releaseAt(into, blend.firstBeat, times.start)
  engine.move(`${into}.fader`, onAirFader, { at: times.start, over: quarter * secondsPerBar })
  engine.move(`${out}.low`, 0, { at: times.swap, over: secondsPerBar })
  engine.move(`${into}.low`, 0.5, { at: times.swap, over: secondsPerBar })
  if (filter) engine.move(`${out}.filter`, filterClosed, { at: times.swap, over: half * secondsPerBar })
  engine.move(`${out}.fader`, 0, { at: times.out, over: quarter * secondsPerBar })
  engine.stop(out, times.end)
  engine.lift(out, times.end + brakeSeconds)
  setAtHandSpeed(engine, `${out}.low`, 0.5, times.end + brakeSeconds)
  setAtHandSpeed(engine, `${out}.filter`, 0.5, times.end + brakeSeconds)
  const a = deckLetter(out)
  const b = deckLetter(into)
  return [
    { ...cue, text: `${b} in, lows out`, time: times.start },
    { ...later(cue, half), text: filter ? `Lows swap, ${a} filter closes` : "Lows swap", time: times.swap },
    { ...later(cue, bars - quarter), text: `${a} fades out`, time: times.out },
    { ...later(cue, bars), text: `${a} stops`, time: times.end },
  ]
}

export { blendFor, setBlend }
export type { BlendRequest, BlendSteps }
