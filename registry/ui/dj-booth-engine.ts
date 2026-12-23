import { createAutomation } from "@/components/ui/dj-booth-automation"
import {
  bandGain,
  crossfaderGains,
  cueBlend,
  faderGain,
  filterCutoffs,
  outputGain,
  pitchRate,
  trimGain,
  CrossfaderCurve,
  FaderCurve,
} from "@/components/ui/dj-booth-curves"
import { createDrawn, heardTime } from "@/components/ui/dj-booth-drawn"
import { createOutput, createStrip, meterSize, type PhonesOutput, type Strip } from "@/components/ui/dj-booth-graph"
import { listenTo, type Listening } from "@/components/ui/dj-booth-listening"
import { arrival, eased, travelled } from "@/components/ui/dj-booth-lanes"
import { createPlatter, type Platter } from "@/components/ui/dj-booth-platter"
import { createStylus, loadStylus, type Stylus } from "@/components/ui/dj-booth-stylus"
import { createTouch, type Touch, type TouchStep } from "@/components/ui/dj-booth-touch"
import {
  bandIds,
  deckIds,
  knobIds,
  DeckPart,
  MasterControl,
  type DeckId,
  type BandId,
  type KnobId,
} from "@/components/ui/dj-booth-view"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import type { TrackWave } from "@/components/ui/dj-booth-wave"

/** A record: its audio, tempo and first downbeat, with the map an agent plans by and the wave drawn from it. */
type Track = { id: string; title: string; buffer: AudioBuffer; bpm: number; firstBeat: number } & {
  map?: TrackMap
  wave?: TrackWave
}

/** A control that moves over time: every knob and fader 0 to 1, a pitch fader -1 to 1. */
type MovingControl = `${DeckId}.${KnobId | typeof DeckPart.fader | typeof DeckPart.pitch}` | MasterControl

/** When a change happens, in seconds of the audio clock (`now()` and later), and over how long. */
type Timing = { at?: number; over?: number }

/** Where a deck's record is in the music. */
type BeatInfo = {
  /** The tempo it plays at now, with the pitch fader and the motor. */
  bpm: number
  /** Beats since the first downbeat, with the fraction: 64.5 is halfway through beat 65. */
  beat: number
  /** The bar, from 1, and the beat in it, from 1. */
  bar: number
  beatInBar: number
  /** The 16-bar phrase, from 1, and the bar in it, from 1. */
  phrase: number
  barInPhrase: number
}

/** How fast the motor brings a record up to speed: `fast` in 0.35 s, `classic` in 0.7 s like a 1200. */
export const Motor = { fast: "fast", classic: "classic" } as const
export type Motor = (typeof Motor)[keyof typeof Motor]

/** `AudioContext.state`, by name: a browser holds the sound suspended until a person presses something. */
export const SoundState = { suspended: "suspended", running: "running", closed: "closed" } as const
export type SoundState = (typeof SoundState)[keyof typeof SoundState]

const motorStartSeconds: Record<Motor, number> = { fast: 0.35, classic: 0.7 }
const motorBrake = 0.7
const needleFade = 0.015
const sourceFade = 0.012
const killFade = 0.006
const cueFade = 0.005
const shortestMoveSeconds = 0.01
const phraseBars = 16
const releaseLeadSeconds = 1.2

const RateLane = { motor: "motor", pitch: DeckPart.pitch, nudge: "nudge" } as const
type RateLane = (typeof RateLane)[keyof typeof RateLane]

const killName = (deck: DeckId, band: BandId) => `${deck}.kill.${band}`

function muteBetween(level: GainNode | null, at: number, until: number) {
  level?.gain.setValueAtTime(1, at)
  level?.gain.linearRampToValueAtTime(0, at + sourceFade)
  level?.gain.setValueAtTime(0, until)
  level?.gain.linearRampToValueAtTime(1, until + sourceFade)
}

type Deck = {
  track: Track | null
  source: AudioBufferSourceNode | null
  level: GainNode | null
  unbind: () => void
  needleDown: boolean
  platter: Platter
  touch: Touch
  /** Plays the record while a hand moves it; none until the browser has loaded it, or where it can't. */
  stylus: Stylus | null
}

/**
 * Two turntables and a two-channel mixer in Web Audio. Every control is a lane on the audio clock, so a move can be
 * scheduled ahead (a start on a downbeat, a fader over 16 bars) and plays to the sample; a record's position follows
 * its motor, pitch fader and nudges, as a platter does, so its tempo is matched by ear, not by a sync button.
 */
function createDjEngine({
  context = new AudioContext({ latencyHint: "interactive" }),
  pitchRange = 0.08,
  motor = Motor.fast,
}: { context?: AudioContext; pitchRange?: number; motor?: Motor } = {}) {
  const motorStart = motorStartSeconds[motor]
  const now = () => context.currentTime
  const automation = createAutomation(now)
  const output = createOutput(context)
  const strips = {
    a: createStrip(context, output.masterBus, output.cueBus),
    b: createStrip(context, output.masterBus, output.cueBus),
  } satisfies Record<DeckId, Strip>
  let fader: FaderCurve = FaderCurve.gentle
  let crossfader: CrossfaderCurve = CrossfaderCurve.blend
  const block = new Float32Array(meterSize)
  const spectrumBins = new Float32Array(output.spectrum.frequencyBinCount)

  for (const id of deckIds) {
    for (const knob of knobIds) automation.define(`${id}.${knob}`, 0.5)
    for (const band of bandIds) automation.define(killName(id, band), 0)
    for (const name of ["fader", "cue", "motor", "nudge", "needle"]) automation.define(`${id}.${name}`, 0)
    automation.define(`${id}.pitch`, 0)
  }
  automation.define("crossfader", 0.5)
  automation.define("master", 0.7)
  automation.define("cueMix", 0.5)
  automation.define("phones", 0.6)

  const rate = (deck: DeckId) => (time: number) =>
    automation.read(`${deck}.motor`, time) *
    pitchRate(automation.read(`${deck}.pitch`, time), pitchRange) *
    (1 + automation.read(`${deck}.nudge`, time))

  const deckOn = (deck: DeckId): Deck => {
    const platter = createPlatter(rate(deck))
    const touch = createTouch({
      now,
      platter,
      record: () => decks[deck].track?.buffer ?? null,
      stylus: () => decks[deck].stylus,
      play: (position, at) => {
        release(deck, now())
        playOnItsOwn(deck, position, at)
      },
      hush: (at, until) => {
        if (until === undefined) release(deck, at)
        else muteBetween(decks[deck].level, at, until)
      },
    })
    return {
      track: null,
      source: null,
      level: null,
      unbind: () => {},
      needleDown: false,
      platter,
      touch,
      stylus: null,
    }
  }
  const decks: Record<DeckId, Deck> = { a: deckOn("a"), b: deckOn("b") }

  for (const id of deckIds) {
    const { params } = strips[id]
    const lanes = (name: string) => `${id}.${name}`
    automation.bind(params.needle, [lanes("needle")], (time) => automation.read(lanes("needle"), time))
    automation.bind(params.trim, [lanes("trim")], (time) => trimGain(automation.read(lanes("trim"), time)))
    for (const band of bandIds) {
      automation.bind(
        params[band],
        [lanes(band), killName(id, band)],
        (time) => (1 - automation.read(killName(id, band), time)) * bandGain(automation.read(lanes(band), time)),
      )
    }
    automation.bind(params.lowPass, [lanes("filter")], (time) =>
      Math.min(context.sampleRate / 2, filterCutoffs(automation.read(lanes("filter"), time)).lowPass),
    )
    automation.bind(
      params.highPass,
      [lanes("filter")],
      (time) => filterCutoffs(automation.read(lanes("filter"), time)).highPass,
    )
    automation.bind(params.cue, [lanes("cue")], (time) => automation.read(lanes("cue"), time))
    automation.bind(params.fader, [lanes("fader")], (time) => faderGain(automation.read(lanes("fader"), time), fader))
    automation.bind(
      params.side,
      ["crossfader"],
      (time) => crossfaderGains(automation.read("crossfader", time), crossfader)[id === "a" ? 0 : 1],
    )
  }
  automation.bind(output.params.master, ["master"], (time) => outputGain(automation.read("master", time)))
  automation.bind(output.params.phones, ["phones"], (time) => outputGain(automation.read("phones", time)))
  automation.bind(output.params.phonesCue, ["cueMix"], (time) => cueBlend(automation.read("cueMix", time))[0])
  automation.bind(output.params.phonesMaster, ["cueMix"], (time) => cueBlend(automation.read("cueMix", time))[1])

  const positionAt = (deck: DeckId, time = now()) => {
    const { track, platter } = decks[deck]
    return track ? Math.min(track.buffer.duration, platter.at(time)) : 0
  }

  const heardAt = (wall: number) => heardTime(context.getOutputTimestamp(), now(), wall)

  const moveRate = (deck: DeckId, name: RateLane, value: number, at: number, over: number) => {
    const { platter, touch } = decks[deck]
    platter.settle(now())
    automation.move(`${deck}.${name}`, value, at, over)
    touch.settle()
  }

  const release = (deck: DeckId, at: number) => {
    const state = decks[deck]
    state.unbind()
    state.unbind = () => {}
    const muted = state.platter.scratching(at)
    state.level?.gain.cancelScheduledValues(at)
    state.level?.gain.setValueAtTime(muted ? 0 : 1, at)
    state.level?.gain.linearRampToValueAtTime(0, at + sourceFade)
    state.source?.stop(at + sourceFade)
    state.source = null
    state.level = null
  }

  const playOnItsOwn = (deck: DeckId, position: number, at: number) => {
    const state = decks[deck]
    if (!state.track) return
    const source = context.createBufferSource()
    source.buffer = state.track.buffer
    const level = context.createGain()
    // Spec: a source may start on the sample before its gain's first event, so the gain rests at 0 until then.
    level.gain.value = 0
    level.gain.setValueAtTime(0, at)
    level.gain.linearRampToValueAtTime(1, at + sourceFade)
    source.connect(level).connect(strips[deck].input)
    state.source = source
    state.level = level
    state.unbind = automation.bind(source.playbackRate, [`${deck}.motor`, `${deck}.pitch`, `${deck}.nudge`], rate(deck))
    source.start(at, Math.max(0, position))
  }

  const spin = (deck: DeckId, position: number, at: number) => {
    const { platter, touch } = decks[deck]
    release(deck, at)
    touch.clear(at)
    platter.place(position, at)
    playOnItsOwn(deck, position, at)
  }

  const beatAt = (deck: DeckId, time = now()): BeatInfo | null => {
    const track = decks[deck].track
    if (!track) return null
    const beat = ((positionAt(deck, time) - track.firstBeat) * track.bpm) / 60
    const whole = Math.floor(beat)
    const bar = Math.floor(whole / 4) + 1
    return {
      bpm: track.bpm * rate(deck)(time),
      beat,
      bar,
      beatInBar: (((whole % 4) + 4) % 4) + 1,
      phrase: Math.floor((bar - 1) / phraseBars) + 1,
      barInPhrase: ((((bar - 1) % phraseBars) + phraseBars) % phraseBars) + 1,
    }
  }

  const drawn = createDrawn({
    automation,
    output,
    strips,
    kill: killName,
    deck: (deck) => ({
      duration: decks[deck].track?.buffer.duration ?? null,
      needleDown: decks[deck].needleDown,
      platter: decks[deck].platter,
      rate: rate(deck),
    }),
  })

  let disposed = false
  void loadStylus(context).then((loaded) => {
    if (!loaded || disposed) return
    for (const id of deckIds)
      decks[id].stylus = createStylus({
        context,
        input: strips[id].input,
        follow: (speed) => automation.bind(speed, [`${id}.motor`, `${id}.pitch`, `${id}.nudge`], rate(id)),
        onFree: (freed) => {
          decks[id].touch.freed(freed)
        },
      })
  })

  return {
    context,
    now,
    /** Starts the audio clock; call it from a press, as browsers keep audio silent until one. */
    resume: () => context.resume(),
    /** A deck's record, whether its needle is down and whether a hand holds the record. */
    deck: (deck: DeckId) => ({
      track: decks[deck].track,
      needleDown: decks[deck].needleDown,
      held: decks[deck].platter.held(),
    }),
    /** Puts a record on the platter, at its start, with the needle up. */
    load(deck: DeckId, track: Track) {
      const at = now()
      automation.move(`${deck}.needle`, 0, at)
      decks[deck].track = track
      decks[deck].needleDown = false
      spin(deck, 0, at)
    },
    /** Drops the needle at `position` seconds into the record (where it is by default), at `at`. */
    drop(deck: DeckId, position?: number, at = now()) {
      if (!decks[deck].track) return
      if (position !== undefined) spin(deck, position, at)
      decks[deck].needleDown = true
      automation.move(`${deck}.needle`, 1, at, needleFade)
    },
    /** Lifts the needle off the record at `at`; the record keeps turning. */
    lift(deck: DeckId, at = now()) {
      automation.move(`${deck}.needle`, 0, at, needleFade)
      decks[deck].needleDown = false
    },
    /**
     * Holds the record still and lets it go with the motor so that `position` (seconds into the record) plays at `at`,
     * as a DJ releases a cued record on the downbeat; the needle goes down when it's let go.
     */
    releaseAt(deck: DeckId, position: number, at: number) {
      if (!decks[deck].track) return
      const launch = (from: number) =>
        travelled(
          (time) =>
            (time < from ? 0 : eased((time - from) / motorStart)) *
            pitchRate(automation.read(`${deck}.pitch`, time), pitchRange) *
            (1 + automation.read(`${deck}.nudge`, time)),
          from,
          at,
        )
      let letGo = Math.max(now() + 0.05, at - releaseLeadSeconds)
      if (launch(letGo) > position) {
        let late = at
        for (let step = 0; step < 24; step++) {
          const middle = (letGo + late) / 2
          if (launch(middle) > position) letGo = middle
          else late = middle
        }
        letGo = late
      }
      automation.move(`${deck}.motor`, 0, now())
      automation.move(`${deck}.motor`, 1, letGo, motorStart)
      spin(deck, Math.max(0, position - launch(letGo)), letGo)
      decks[deck].needleDown = true
      automation.move(`${deck}.needle`, 1, letGo, needleFade)
    },
    /**
     * How far `deck`'s beat is ahead of `reference`'s, in beats from -0.5 to 0.5, as an ear hears two kicks flam; null
     * unless both play.
     */
    offset(deck: DeckId, reference: DeckId, time = now()) {
      const beat = beatAt(deck, time)
      const other = beatAt(reference, time)
      if (!beat || !other) return null
      const apart = beat.beat - other.beat
      return apart - Math.round(apart)
    },
    /** The pitch fader's value that plays `deck` at `bpm`, or null past the fader's range or with no record. */
    pitchFor(deck: DeckId, bpm: number) {
      const track = decks[deck].track
      if (!track) return null
      const value = (bpm / track.bpm - 1) / pitchRange
      return Math.abs(value) <= 1 ? value : null
    },
    /** The motor: up to speed from `at`, in 0.35 s or 0.7 s by the engine's `motor`. */
    start: (deck: DeckId, at = now()) => {
      moveRate(deck, RateLane.motor, 1, at, motorStart)
    },
    /** The brake: the record winds down over most of a second, pitch falling with it. */
    stop: (deck: DeckId, at = now()) => {
      moveRate(deck, RateLane.motor, 0, at, motorBrake)
    },
    /** Pushes (`amount` above 0) or drags the platter by `amount` of its speed for `seconds`, to line up the beats. */
    nudge(deck: DeckId, amount: number, seconds: number, at = now()) {
      moveRate(deck, RateLane.nudge, amount, at, 0.05)
      moveRate(deck, RateLane.nudge, 0, at + seconds, 0.05)
    },
    /** A finger on a deck's record: it stops there. False where there's no record or it can't be played by hand. */
    grab: (deck: DeckId, stamp: number) => context.state === SoundState.running && decks[deck].touch.grab(stamp),
    drag: (deck: DeckId, steps: readonly TouchStep[]) => {
      decks[deck].touch.move(steps)
    },
    letGo: (deck: DeckId, stamp: number) => {
      decks[deck].touch.letGo(stamp)
    },
    /** Whether a scratch or a throw asked for has the record at any time from `at` to `until`. */
    scratching: (deck: DeckId, at: number, until: number) => decks[deck].touch.busy(at, until),
    /** Scratches the record from `at` for `seconds`, `offset(time)` seconds from where it would be; false as `grab`. */
    scratch: (deck: DeckId, at: number, seconds: number, offset: (time: number) => number) =>
      decks[deck].touch.scratch(at, seconds, offset),
    /** Throws the record backwards at `at`; false as `grab`. */
    throwBack: (deck: DeckId, at: number) => decks[deck].touch.throwBack(at),
    /** Moves a knob or a fader to `value`, from `at`, over `over` seconds. */
    move(control: MovingControl, value: number, { at = now(), over = 0 }: Timing = {}) {
      if (control.endsWith(".pitch")) moveRate(control.startsWith("b") ? "b" : "a", RateLane.pitch, value, at, over)
      else automation.move(control, value, at, Math.max(over, shortestMoveSeconds))
    },
    kill(deck: DeckId, band: BandId, on: boolean, at = now()) {
      automation.move(killName(deck, band), on ? 1 : 0, at, killFade)
    },
    cue(deck: DeckId, on: boolean, at = now()) {
      automation.move(`${deck}.cue`, on ? 1 : 0, at, cueFade)
    },
    curves(next: { fader?: FaderCurve; crossfader?: CrossfaderCurve }) {
      fader = next.fader ?? fader
      crossfader = next.crossfader ?? crossfader
      for (const id of deckIds) automation.move(`${id}.fader`, automation.read(`${id}.fader`, now()), now())
      automation.move("crossfader", automation.read("crossfader", now()), now())
    },
    route: (phones: PhonesOutput) => output.route(phones),
    listen: () => listenTo(output, spectrumBins, block),
    read: (name: string, time = now()) => automation.read(name, time),
    busy: (name: string) => automation.busy(name),
    /** Where a deck's record is drawn, with a scratch's back and forth, in seconds of its audio. */
    position: (deck: DeckId, time = now()) => {
      const { track, platter } = decks[deck]
      return track ? Math.min(track.buffer.duration, platter.shown(time)) : 0
    },
    /** The time on the audio clock that the speakers play now, smooth from frame to frame, for drawing. */
    heard: () => heardAt(performance.now()),
    /** A stream of the master as it leaves the limiter, for a recording; `close` disconnects it. */
    tap: () => output.tap(),
    beat: beatAt,
    /** When a deck reaches `beat` (counted as `BeatInfo.beat`), at its present motor and pitch; null past the end. */
    timeOfBeat(deck: DeckId, beat: number) {
      const track = decks[deck].track
      if (!track) return null
      const target = track.firstBeat + (beat * 60) / track.bpm
      return arrival(decks[deck].platter.speed, now(), positionAt(deck), target)
    },
    /** What the booth shows now: the records, the arms and every control, with the meters' levels. */
    view: () => drawn.view(heardAt),
    async dispose() {
      disposed = true
      for (const id of deckIds) {
        decks[id].touch.clear(now())
        decks[id].stylus?.dispose()
        release(id, now())
        strips[id].dispose()
      }
      output.dispose()
      await context.close()
    },
  }
}

type DjEngine = ReturnType<typeof createDjEngine>

export { createDjEngine }
export type { BeatInfo, DjEngine, Listening, MovingControl, Timing, Track }
