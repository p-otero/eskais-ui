import { createController, definePrimitive } from "@ui-sdk/core"

import {
  bandOf,
  barsToSeconds,
  boothStatus,
  clockDeck,
  controlOf,
  cueOf,
  cueText,
  deckFor,
  deckLetter,
  later,
  numberOf,
  onAir,
  playing,
  quoted,
  timeOf,
  when,
  type BoothStatus,
  type Cue,
} from "@/components/ui/dj-booth-agent"
import { blendFor, setBlend } from "@/components/ui/dj-booth-blend"
import { handSeconds } from "@/components/ui/dj-booth-gestures"
import { RecorderPhase, type BoothRecorder } from "@/components/ui/dj-booth-recorder"
import { createRecordActions } from "@/components/ui/dj-booth-record-actions"
import { rehearse } from "@/components/ui/dj-booth-rehearsal"
import { SoundState, type DjEngine, type Track } from "@/components/ui/dj-booth-engine"
import type { BoothControl, DeckId } from "@/components/ui/dj-booth-view"
import { createShelfActions, libraryStatus, type BoothLibrary } from "@/components/ui/dj-booth-shelf"
import { unavailable } from "@/lib/action-refusal"
import { isRecord, stringOf } from "@/lib/narrow"

/** A move the agent means to make, or has set, at a bar of a deck, as it shows on the booth's plan; `time` is when on the audio clock, null where it can't be told yet. */
type PlanItem = { deck: DeckId; bar: number; beat: number; text: string; time: number | null }

/**
 * A move on the booth: the controls it touches, when on the audio clock, and what it does in a sentence; `scheduled`
 * lists the moves it set for later bars, for the plan.
 */
type BoothAction = {
  controls: readonly BoothControl[]
  from: number
  until: number
  text: string
  scheduled?: readonly PlanItem[]
}

/** Lets the component that renders the booth keep the agent's view of it current. */
interface DjBoothController {
  refresh: () => void
  /** Turns the sound on; call it from a press, as browsers keep audio silent until one. */
  power: () => void
}

type DjBoothOptions = {
  controller?: DjBoothController
  engine?: DjEngine | null
  crate?: readonly Track[]
  pitchRange?: number
  disabled?: boolean
  /** Records the master for `startRecording` and `stopRecording`; without one, the booth doesn't record. */
  recorder?: BoothRecorder | null
  /** Adds records by URL and reads the person's folder for `addTrack`, `read` and `findRecords`; without one, neither. */
  library?: BoothLibrary | null
  onAction?: (action: BoothAction) => void
  /** The agent's plan, each time it sets one; an empty one clears it. */
  onPlan?: (plan: readonly PlanItem[]) => void
}

const startLeadSeconds = 1.3
const shortestTouchSeconds = 1.4
const pitchGlideSeconds = 0.4
const brakeSeconds = 0.8
const longestSaying = 120
const longestPlan = 16

function nextBar(engine: DjEngine): Cue {
  const clock = clockDeck(engine)
  const beat = clock ? engine.beat(clock) : null
  if (!clock || !beat) return null
  let bar = Math.max(1, beat.bar + 1)
  for (;;) {
    const at = engine.timeOfBeat(clock, (bar - 1) * 4)
    if (at === null) return null
    if (at - engine.now() >= startLeadSeconds) return { deck: clock, bar, beat: 1 }
    bar++
  }
}

const recordingOf = (recorder: BoothRecorder | null | undefined) => {
  const state = recorder?.state()
  return state?.phase === RecorderPhase.recording
    ? { on: true, seconds: Math.round((Date.now() - state.since) / 1000) }
    : { on: false, seconds: 0 }
}

const statusFrom = (engine: DjEngine, { crate = [], pitchRange = 0.08, recorder, library }: DjBoothOptions) =>
  boothStatus(engine, crate, pitchRange, recordingOf(recorder), libraryStatus(library))

const planned = (cue: Cue, time: number, text: string): PlanItem[] => (cue ? [{ ...cue, text, time }] : [])

/** A DJ booth's agent surface: two decks and a mixer, every move timed in bars on the audio clock. */
const djBooth = definePrimitive({
  name: "dj-booth",
  options: {
    controller: "value",
    engine: "value",
    crate: "value",
    pitchRange: "value",
    disabled: "value",
    recorder: "value",
    library: "value",
    onAction: "value",
    onPlan: "value",
  },
  state: (options: DjBoothOptions) => ({ value: null as BoothStatus | null, inert: Boolean(options.disabled) }),
  // Spec: records join the crate (a file read, a URL added, a folder record read) while nothing plays, so the value
  // follows the crate and the library as they change, not only the booth's refresh.
  sync: (options) => ({
    inert: Boolean(options.disabled),
    ...(options.engine ? { value: statusFrom(options.engine, options) } : {}),
  }),
  api: (context) => {
    const statusOf = (engine: DjEngine) => statusFrom(engine, context.options())
    const booth = (action: string) => {
      const { engine, disabled, crate = [], pitchRange = 0.08, onAction } = context.options()
      if (disabled) return unavailable(action, "isn't available while the booth is disabled")
      if (!engine) return unavailable(action, "isn't available until the booth is ready")
      if (engine.context.state !== SoundState.running) {
        return unavailable(action, "isn't available until the sound is on: a person has to press the power button")
      }
      const did = (
        text: string,
        controls: readonly BoothControl[],
        from = engine.now(),
        lasts = 0,
        scheduled: readonly PlanItem[] = [],
      ) => {
        onAction?.({ controls, from, until: from + Math.max(shortestTouchSeconds, lasts), text, scheduled })
        context.store.set({ value: statusOf(engine) })
        return text
      }
      return { engine, crate, pitchRange, did }
    }
    const announce = (text: string) => {
      const { engine, onAction } = context.options()
      const now = engine?.now() ?? 0
      onAction?.({ controls: [], from: now, until: now, text })
      if (engine) context.store.set({ value: statusOf(engine) })
    }
    const { loadFromFolder, ...shelfActions } = createShelfActions({ options: context.options, announce })
    return {
      power: () => {
        void context.options().engine?.resume()
      },
      /** Reads the booth into the state an agent's snapshot shows; the component calls it as the music plays. */
      refresh() {
        const { engine } = context.options()
        context.store.set({ value: engine ? statusOf(engine) : null })
      },
      /** Puts a record from the crate on a deck, needle up, ready at its first beat. Never on a deck that's on air. */
      load(deck: unknown, record: unknown) {
        const ready = booth("load")
        const id = deckFor("load", deck)
        const name = stringOf(record).trim().toLowerCase()
        const track = ready.crate.find((each) => each.title.toLowerCase() === name || each.id === record)
        if (onAir(ready.engine, id)) {
          return unavailable("load", `isn't available while deck ${deckLetter(id)} is on air: take it off first`)
        }
        if (track) {
          ready.engine.load(id, track)
          return ready.did(`${track.title} (${String(track.bpm)} BPM) is on deck ${deckLetter(id)}.`, [`${id}.platter`])
        }
        return loadFromFolder(id, record, ready)
      },
      ...shelfActions,
      /**
       * Lets the record go so that its next downbeat, or bar `fromBar` of it, lands on `at` ("A:49" is bar 49 of deck
       * A); by default the next bar of the deck on air, or now.
       */
      start(deck: unknown, at?: unknown, fromBar?: unknown) {
        const ready = booth("start")
        const id = deckFor("start", deck)
        const { engine } = ready
        const track = engine.deck(id).track
        if (!track) return unavailable("start", `isn't available: deck ${deckLetter(id)} has no record`)
        if (playing(engine, id)) return `Deck ${deckLetter(id)} is already playing.`
        const timing = when("start", engine, at, nextBar(engine))
        const bar = (4 * 60) / track.bpm
        const named = fromBar !== undefined && fromBar !== null
        const from = named ? numberOf(fromBar) : null
        if (named && (from === null || !Number.isInteger(from) || from < 1)) {
          return unavailable("start", `takes a bar of the record from 1 to start from, not ${quoted(fromBar)}`)
        }
        const bars =
          from === null ? Math.max(0, Math.ceil((engine.position(id) - track.firstBeat) / bar - 1e-6)) : from - 1
        engine.releaseAt(id, track.firstBeat + bars * bar, timing.time)
        return ready.did(
          `Deck ${deckLetter(id)} lets go so its bar ${String(bars + 1)} lands on ${cueText(timing.cue)}.`,
          [`${id}.platter`, `${id}.start`],
          timing.time - startLeadSeconds,
          startLeadSeconds,
          planned(timing.cue, timing.time, `${deckLetter(id)} in`),
        )
      },
      /** Brakes the record to a stop at `at` (now by default) and lifts the needle. */
      stop(deck: unknown, at?: unknown) {
        const ready = booth("stop")
        const id = deckFor("stop", deck)
        if (ready.engine.read(`${id}.motor`) < 0.5) return `Deck ${deckLetter(id)} is already stopped.`
        const timing = when("stop", ready.engine, at)
        ready.engine.stop(id, timing.time)
        ready.engine.lift(id, timing.time + brakeSeconds)
        return ready.did(
          `Deck ${deckLetter(id)} stops ${cueText(timing.cue)}.`,
          [`${id}.start`],
          timing.time,
          0,
          planned(timing.cue, timing.time, `${deckLetter(id)} stops`),
        )
      },
      /** Sets a deck's pitch fader, in percent of the record's speed (±8 by default). */
      setPitch(deck: unknown, percent: unknown) {
        const ready = booth("setPitch")
        const id = deckFor("setPitch", deck)
        const range = ready.pitchRange * 100
        const value = numberOf(percent)
        if (value === null || Math.abs(value) > range) {
          return unavailable(
            "setPitch",
            `takes a percent from -${String(range)} to ${String(range)}, not ${quoted(percent)}`,
          )
        }
        ready.engine.move(`${id}.pitch`, value / range, { over: pitchGlideSeconds })
        const track = ready.engine.deck(id).track
        const tempo = track ? ` (${(track.bpm * (1 + value / 100)).toFixed(2)} BPM)` : ""
        return ready.did(`Deck ${deckLetter(id)} pitch ${value >= 0 ? "+" : ""}${value.toFixed(2)} %${tempo}.`, [
          `${id}.pitch`,
        ])
      },
      ...createRecordActions(booth, planned),
      /**
       * Moves a knob or fader ("B low", "A filter", "crossfader", "master"…) to `value` from 0 to 1 (0.5 is the centre
       * of a knob), over `bars` bars, from `at` ("A:57", or now). With no bars it goes as fast as a hand does (under a
       * tenth of a second across a fader, about a quarter for a knob) and lands on `at`.
       */
      move(control: unknown, value: unknown, bars?: unknown, at?: unknown) {
        const ready = booth("move")
        const found = controlOf(control)
        if (!found) {
          return unavailable(
            "move",
            `takes a control like "A low", "B fader", "A filter", "crossfader" or "master", not ${quoted(control)}`,
          )
        }
        const target = numberOf(value)
        if (target === null || target < 0 || target > 1)
          return unavailable("move", `takes a value from 0 to 1, not ${quoted(value)}`)
        const length = bars === undefined || bars === null ? 0 : numberOf(bars)
        if (length === null || length < 0 || length > 64)
          return unavailable("move", `takes 0 to 64 bars, not ${quoted(bars)}`)
        const timing = when("move", ready.engine, at)
        const reach = handSeconds(found, target - ready.engine.read(found, timing.time))
        const over = Math.max(reach, barsToSeconds(ready.engine, timing.cue?.deck ?? clockDeck(ready.engine), length))
        ready.engine.move(found, target, {
          at: length > 0 ? timing.time : Math.max(ready.engine.now(), timing.time - reach),
          over,
        })
        const span = length > 0 ? ` over ${String(length)} bars` : ""
        return ready.did(
          `${stringOf(control)} to ${String(target)}${span}, ${cueText(timing.cue)}.`,
          [found],
          timing.time,
          over,
          planned(
            timing.cue,
            timing.time,
            `${stringOf(control)} → ${String(target)}${length > 0 ? ` (${String(length)})` : ""}`,
          ),
        )
      },
      /** Kills a band ("low", "mid", "high") of a deck, or brings it back with `on` false, at `at` or now. */
      kill(deck: unknown, band: unknown, on: unknown = true, at?: unknown) {
        const ready = booth("kill")
        const id = deckFor("kill", deck)
        const found = bandOf(band)
        if (!found) return unavailable("kill", `takes a band, "low", "mid" or "high", not ${quoted(band)}`)
        const timing = when("kill", ready.engine, at)
        ready.engine.kill(id, found, on !== false, timing.time)
        return ready.did(
          `Deck ${deckLetter(id)} ${found} ${on === false ? "back" : "killed"}, ${cueText(timing.cue)}.`,
          [`${id}.kill.${found}`],
          timing.time,
          0,
          planned(timing.cue, timing.time, `${deckLetter(id)} ${found} ${on === false ? "back" : "kill"}`),
        )
      },
      /** Says what the agent is doing or about to do, for the people watching: a line of up to 120 characters. */
      say(text: unknown) {
        const line = typeof text === "string" ? text.trim() : ""
        if (line === "" || line.length > longestSaying) {
          return unavailable("say", `takes a line of 1 to ${String(longestSaying)} characters, not ${quoted(text)}`)
        }
        announce(line)
        return line
      },
      /**
       * Shows the agent's plan on the booth: up to 16 moves, each `{ at, text }` with `at` a bar like "A:49", in the
       * order they'll happen. Each is marked done as its deck plays past it. An empty list clears the plan.
       */
      plan(items: unknown) {
        const { engine, onPlan } = context.options()
        const clock = engine ? clockDeck(engine) : null
        if (!Array.isArray(items) || items.length > longestPlan) {
          return unavailable(
            "plan",
            `takes a list of up to ${String(longestPlan)} moves like { at: "A:49", text: "Start B" }`,
          )
        }
        const plan = items.map((item: unknown, index) => {
          const at = isRecord(item) ? cueOf(item.at, clock) : undefined
          const text = isRecord(item) && typeof item.text === "string" ? item.text.trim() : ""
          if (!at || text === "" || text.length > longestSaying) {
            return unavailable(
              "plan",
              `takes moves like { at: "A:49", text: "Start B" }; move ${String(index + 1)} is ${quoted(JSON.stringify(item))}`,
            )
          }
          const time = engine ? timeOf(engine, at) : null
          return { ...at, text, time: typeof time === "number" ? time : null }
        })
        onPlan?.(plan)
        return plan.length === 0 ? "The plan is cleared." : `The plan has ${String(plan.length)} moves.`
      },
      /**
       * Mixes from the record on air into the one waiting on the other deck in one step: matches its tempo, lets it go
       * so its bar 1 lands on `at` (by default the next phrase of the playing deck), brings its fader up with its lows
       * out, swaps the lows halfway (`style` "swap", or "filter" to also close the outgoing filter) and takes the
       * outgoing record out by the end of `bars` bars (16 by default), every move on the bar clock.
       */
      blend(from: unknown, to: unknown, at?: unknown, bars?: unknown, style?: unknown) {
        const ready = booth("blend")
        const shape = blendFor("blend", ready.engine, ready.pitchRange, { from, to, at, bars, style })
        const scheduled = setBlend(ready.engine, shape)
        const { out, into, cue, bars: length, percent } = shape
        const a = deckLetter(out)
        const b = deckLetter(into)
        const closing = shape.filter ? ` as ${a}'s filter closes` : ""
        return ready.did(
          `${a} into ${b} over ${String(length)} bars from ${cueText(cue)}: ${b} at ${percent >= 0 ? "+" : ""}${percent.toFixed(2)} %, lows swap at ${cueText(later(cue, length / 2))}${closing}, ${a} out by ${cueText(later(cue, length))}.`,
          [`${into}.platter`, `${into}.start`, `${into}.pitch`, `${into}.fader`],
          shape.times.start - startLeadSeconds,
          startLeadSeconds,
          scheduled,
        )
      },
      /**
       * Plays a blend on paper, without touching the booth: the same arguments as `blend`, and back come the bars where
       * the energy would dip or pile up, how the keys sit and which sections meet.
       */
      rehearse(from: unknown, to: unknown, at?: unknown, bars?: unknown, style?: unknown) {
        const ready = booth("rehearse")
        const shape = blendFor("rehearse", ready.engine, ready.pitchRange, { from, to, at, bars, style })
        const outMap = ready.engine.deck(shape.out).track?.map
        const intoMap = ready.engine.deck(shape.into).track?.map
        if (!outMap || !intoMap) return unavailable("rehearse", "isn't available until both records are mapped")
        return rehearse({
          out: { letter: deckLetter(shape.out), map: outMap, bar: shape.cue.bar },
          into: { letter: deckLetter(shape.into), map: intoMap },
          bars: shape.bars,
          filter: shape.filter,
        })
      },
      /**
       * Starts recording the master to an audio file on this device. A person downloads it after `stopRecording`; the
       * file never leaves the device on its own.
       */
      startRecording() {
        const ready = booth("startRecording")
        const { recorder } = context.options()
        if (!recorder?.supported) return unavailable("startRecording", "isn't available: this browser can't record")
        if (recorder.state().phase === RecorderPhase.recording) {
          return unavailable("startRecording", "isn't available while recording: stop the recording first")
        }
        recorder.start(ready.engine)
        return ready.did("Recording the set.", [])
      },
      /** Stops the recording, which a person can then download. */
      stopRecording() {
        const ready = booth("stopRecording")
        const { recorder } = context.options()
        if (recorder?.state().phase !== RecorderPhase.recording) {
          return unavailable("stopRecording", "isn't available: nothing is recording")
        }
        const { seconds } = recordingOf(recorder)
        recorder.stop()
        return ready.did(`The recording stops after ${String(seconds)} seconds, ready to download.`, [])
      },
      /** Sends a deck to the headphones (`on` true) or takes it off. */
      cue(deck: unknown, on: unknown = true) {
        const ready = booth("cue")
        const id = deckFor("cue", deck)
        ready.engine.cue(id, on !== false)
        return ready.did(`Deck ${deckLetter(id)} ${on === false ? "off" : "in"} the headphones.`, [`${id}.cue`])
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: (state) => ({
        "data-disabled": state.inert ? "" : undefined,
        "data-powered": state.value?.powered === true ? "" : undefined,
      }),
    }),
  }),
  agent: {
    actions: [
      "load",
      "addTrack",
      "read",
      "findRecords",
      "start",
      "stop",
      "setPitch",
      "nudge",
      "scratch",
      "backspin",
      "move",
      "kill",
      "cue",
      "blend",
      "rehearse",
      "say",
      "plan",
      "startRecording",
      "stopRecording",
    ],
  },
})

function createDjBoothController() {
  return createController<DjBoothController>()
}

export { createDjBoothController, djBooth }
export type { BoothAction, DjBoothController, DjBoothOptions, PlanItem }
