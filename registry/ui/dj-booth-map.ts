import type { TrackShape } from "@/components/ui/dj-booth-analysis"
import type { TrackGenre } from "@/components/ui/dj-booth-genre"
import { readEvents, EventKind, type TrackEvent } from "@/components/ui/dj-booth-events"
import { estimateKey, type TrackKey } from "@/components/ui/dj-booth-key"
import { readPhrases, SectionKind, type TrackSection } from "@/components/ui/dj-booth-sections"
import { readTimbre } from "@/components/ui/dj-booth-timbre"
import { voiceText } from "@/components/ui/dj-booth-voice"
import { readWave, type TrackWave } from "@/components/ui/dj-booth-wave"

/** How well a record's beats keep to an even grid. */
export const GridFit = { tight: "tight", loose: "loose" } as const
export type GridFit = (typeof GridFit)[keyof typeof GridFit]

/** One bar of a track: its band and overall levels from 0 to 1 against the track's loudest bar, and whether a kick drives it. */
type BarMap = {
  /** Below 150 Hz: kick and bass. */
  low: number
  /** 150 Hz to 2.5 kHz: chords, vocals, leads. */
  mid: number
  /** Above 2.5 kHz: hats, cymbals, air. */
  high: number
  loudness: number
  /** A strong low onset on at least three of the bar's four beats. */
  kick: boolean
  /**
   * The bar's timbre: eleven bands from 30 Hz to 18 kHz (`bandEdges` in `dj-booth-timbre`), each its share of the
   * bar's power from -60 dB (0) to all of it (1), so they show what plays whatever the bar's loudness.
   */
  bands: number[]
  /**
   * How surely a voice sings or speaks in the bar, from 0 to 1 and smoothed over its eight-bar block (0.5 and up
   * counts as a voice), or null where the voice model hasn't heard the record: not yet, turned off, or unavailable.
   */
  voice: number | null
}

/**
 * A map of a record for a DJ that can't hear it: bars of four beats from `firstBeat`, whether the beats sit tight on
 * that grid or only near it (`loose`, so its tempo is approximate), where phrases start (1-based bar numbers), the
 * sections they make up, the events heard around them and the key, or `null` when the key isn't clear. Once the
 * voice model has heard it, each bar's `voice` and a `genre` hint where one stands out.
 */
type TrackMap = {
  bpm: number
  firstBeat: number
  barSeconds: number
  grid: GridFit
  bars: BarMap[]
  phrases: number[]
  sections: TrackSection[]
  events: TrackEvent[]
  key: TrackKey | null
  genre?: TrackGenre
}

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number }

type Frames = {
  hop: number
  low: Float64Array
  mid: Float64Array
  high: Float64Array
  all: Float64Array
  decimated: Float32Array
  decimatedRate: number
  bass: Float32Array
  bassRate: number
}

const lowCutoffHz = 150
const highCutoffHz = 2500
const framesPerSecond = 200
const decimatedTargetHz = 5500
const bassFactor = 8
const kickRise = 1.5
const kickDipRise = 3
const kickAttack = 0.15
const kickLead = 0.08
const kickSmoothing = 0.03
const kickFloor = 0.15
const fullBarShare = 0.02
const round2 = (value: number) => Math.round(value * 100) / 100

function biquad(cutoff: number, sampleRate: number, high: boolean): Biquad {
  const omega = (2 * Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate
  const alpha = Math.sin(omega) / (2 * Math.SQRT1_2)
  const cosine = Math.cos(omega)
  const norm = 1 + alpha
  const b1 = (high ? -(1 + cosine) : 1 - cosine) / norm
  const b0 = high ? -b1 / 2 : b1 / 2
  return { b0, b1, b2: b0, a1: (-2 * cosine) / norm, a2: (1 - alpha) / norm }
}

function cascade(filter: Biquad, stages: number) {
  const state = new Float64Array(stages * 4)
  return (input: number) => {
    let value = input
    for (let at = 0; at < state.length; at += 4) {
      const output =
        filter.b0 * value +
        filter.b1 * state[at]! +
        filter.b2 * state[at + 1]! -
        filter.a1 * state[at + 2]! -
        filter.a2 * state[at + 3]!
      state[at + 1] = state[at]!
      state[at] = value
      state[at + 3] = state[at + 2]!
      state[at + 2] = output
      value = output
    }
    return value
  }
}

function readFrames(track: TrackShape): Frames {
  const { sampleRate } = track
  const factor = Math.max(1, Math.floor(sampleRate / decimatedTargetHz))
  const hop = factor * Math.max(1, Math.round(sampleRate / framesPerSecond / factor))
  const count = Math.floor(track.length / hop)
  const left = track.getChannelData(0)
  const right = track.numberOfChannels > 1 ? track.getChannelData(1) : left
  const scale = track.numberOfChannels > 1 ? 0.5 : 1
  const decimatedRate = sampleRate / factor
  const frames: Frames = {
    hop,
    low: new Float64Array(count),
    mid: new Float64Array(count),
    high: new Float64Array(count),
    all: new Float64Array(count),
    decimated: new Float32Array((count * hop) / factor),
    decimatedRate,
    bass: new Float32Array(Math.floor((count * hop) / factor / bassFactor)),
    bassRate: decimatedRate / bassFactor,
  }
  const under = biquad(highCutoffHz, sampleRate, false)
  const over = biquad(highCutoffHz, sampleRate, true)
  // Perf: the low and mid bands lie under the 2.5 kHz split, so they filter the decimated signal at an eighth of the rate.
  const lowBand = cascade(biquad(lowCutoffHz, decimatedRate, false), 2)
  const midBand = cascade(biquad(lowCutoffHz, decimatedRate, true), 2)
  let x1 = 0
  let x2 = 0
  let u1 = 0
  let u2 = 0
  let o1 = 0
  let o2 = 0
  let index = 0
  let out = 0
  let bassSum = 0
  for (let frame = 0; frame < count; frame++) {
    let lowSum = 0
    let midSum = 0
    let highSum = 0
    let allSum = 0
    for (let group = 0; group < hop; group += factor) {
      let decimatedSum = 0
      for (let step = 0; step < factor; step++, index++) {
        const sample = (left[index]! + right[index]!) * scale
        const low = under.b0 * sample + under.b1 * x1 + under.b2 * x2 - under.a1 * u1 - under.a2 * u2
        const high = over.b0 * sample + over.b1 * x1 + over.b2 * x2 - over.a1 * o1 - over.a2 * o2
        x2 = x1
        x1 = sample
        u2 = u1
        u1 = low
        o2 = o1
        o1 = high
        highSum += high * high
        allSum += sample * sample
        decimatedSum += low
      }
      const decimated = decimatedSum / factor
      const low = lowBand(decimated)
      const mid = midBand(decimated)
      lowSum += low * low
      midSum += mid * mid
      frames.decimated[out++] = mid
      bassSum += low
      if (out % bassFactor === 0) {
        frames.bass[out / bassFactor - 1] = bassSum / bassFactor
        bassSum = 0
      }
    }
    frames.low[frame] = lowSum * factor
    frames.mid[frame] = midSum * factor
    frames.high[frame] = highSum
    frames.all[frame] = allSum
  }
  return frames
}

function percentile(values: number[], fraction: number) {
  if (values.length === 0) return 0
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!
}

function windowMax(values: Float64Array, from: number, to: number) {
  let peak = 0
  for (let index = Math.max(0, from); index <= Math.min(values.length - 1, to); index++) {
    if (values[index]! > peak) peak = values[index]!
  }
  return peak
}

function smoothed(values: Float64Array, half: number) {
  const out = new Float64Array(values.length)
  let sum = 0
  for (let index = -half; index < values.length + half; index++) {
    sum += values[index + half] ?? 0
    sum -= values[index - half - 1] ?? 0
    if (index >= 0 && index < values.length) out[index] = sum / (2 * half + 1)
  }
  return out
}

function windowMedian(values: Float64Array, from: number, to: number) {
  const span = values.subarray(Math.max(0, from), Math.min(values.length, to + 1)).toSorted()
  return span.length > 0 ? span[span.length >> 1]! : 0
}

function windowMin(values: Float64Array, from: number, to: number) {
  let low = Infinity
  for (let index = Math.max(0, from); index <= Math.min(values.length - 1, to); index++) {
    if (values[index]! < low) low = values[index]!
  }
  return low
}

// Spec: a punchy kick peaks within 60 ms and stands over the rest of its beat. A distorted or rumbling hard-techno kick
// peaks up to 150 ms after the beat and its tail fills the beat, but the low band still dips just before it.
function kickBars(frames: Frames, frameRate: number, firstBeat: number, beatSeconds: number, barCount: number) {
  const toFrame = (seconds: number) => Math.round(seconds * frameRate)
  const envelope = smoothed(frames.low, toFrame(kickSmoothing / 2))
  const peaks: number[] = []
  const hits: boolean[] = []
  for (let beat = 0; beat < barCount * 4; beat++) {
    const time = firstBeat + beat * beatSeconds
    const peak = windowMax(envelope, toFrame(time - 0.01), toFrame(time + 0.06))
    const late = windowMax(envelope, toFrame(time - 0.01), toFrame(time + kickAttack))
    const rest = windowMedian(envelope, toFrame(time), toFrame(time + beatSeconds) - 1)
    const dip = windowMin(envelope, toFrame(time - kickLead), toFrame(time + 0.01))
    peaks.push(late)
    hits.push(peak >= kickRise * rest || late >= kickDipRise * dip)
  }
  const floor = kickFloor * percentile(peaks, 0.9)
  return Array.from({ length: barCount }, (_, bar) => {
    let count = 0
    for (let beat = bar * 4; beat < bar * 4 + 4; beat++) if (hits[beat] === true && peaks[beat]! > floor) count++
    return count >= 3
  })
}

function normalise(values: number[]) {
  const peak = Math.max(0, ...values)
  return values.map((value) => (peak > 0 ? value / peak : 0))
}

function readBars(
  frames: Frames,
  sampleRate: number,
  firstBeat: number,
  barSeconds: number,
  barCount: number,
  bands: number[][],
): BarMap[] {
  const sums = { low: new Float64Array(barCount), mid: new Float64Array(barCount), high: new Float64Array(barCount) }
  const all = new Float64Array(barCount)
  const counts = new Float64Array(barCount)
  const frameSeconds = frames.hop / sampleRate
  for (let frame = 0; frame < frames.all.length; frame++) {
    const bar = Math.floor(((frame + 0.5) * frameSeconds - firstBeat) / barSeconds)
    if (bar < 0 || bar >= barCount) continue
    sums.low[bar]! += frames.low[frame]!
    sums.mid[bar]! += frames.mid[frame]!
    sums.high[bar]! += frames.high[frame]!
    all[bar]! += frames.all[frame]!
    counts[bar]! += frames.hop
  }
  const rms = (values: Float64Array) =>
    Array.from(values, (value, bar) => (counts[bar]! > 0 ? Math.sqrt(value / counts[bar]!) : 0))
  const low = normalise(rms(sums.low))
  const mid = normalise(rms(sums.mid))
  const high = normalise(rms(sums.high))
  const loudness = normalise(rms(all))
  const kicks = kickBars(frames, sampleRate / frames.hop, firstBeat, barSeconds / 4, barCount)
  return kicks.map((kick, bar) => ({
    low: round2(low[bar]!),
    mid: round2(mid[bar]!),
    high: round2(high[bar]!),
    loudness: round2(loudness[bar]!),
    kick,
    bands: bands[bar]!,
    voice: null,
  }))
}

/**
 * Maps a record before it plays, for an agent that can't hear it: each bar's levels, kick and timbre, its phrases,
 * sections and events, and its key. Bars are four beats from `firstBeat` (before it is the pickup; a tail under a bar
 * isn't one), and a `loose` grid from `analyzeBeats` marks the tempo approximate. Pure and synchronous.
 */
const mapTrack = (track: TrackShape, grid: { bpm: number; firstBeat: number; loose?: boolean }): TrackMap =>
  readMap(track, grid).map

const noWave = (): TrackWave => ({
  start: 0,
  slotSeconds: 1,
  low: new Uint8Array(0),
  mid: new Uint8Array(0),
  high: new Uint8Array(0),
})

/**
 * `mapTrack` and, from the same pass over the samples, the record's fine waveform for drawing (`TrackWave`), which is
 * kept apart from the map so no agent reads it.
 */
function readMap(
  track: TrackShape,
  grid: { bpm: number; firstBeat: number; loose?: boolean },
): { map: TrackMap; wave: TrackWave } {
  const barSeconds = 240 / grid.bpm
  const firstBeat = Math.max(0, grid.firstBeat)
  const empty: TrackMap = {
    bpm: grid.bpm,
    firstBeat,
    barSeconds,
    grid: grid.loose === true ? GridFit.loose : GridFit.tight,
    bars: [],
    phrases: [],
    sections: [],
    events: [],
    key: null,
  }
  if (!(track.sampleRate > 0) || track.numberOfChannels < 1 || !(barSeconds > 0) || !Number.isFinite(barSeconds)) {
    return { map: empty, wave: noWave() }
  }
  const frames = readFrames(track)
  const wave = readWave(frames, track.sampleRate, track.length / track.sampleRate, { bpm: grid.bpm, firstBeat })
  const barCount = Math.max(0, Math.floor((track.length / track.sampleRate - firstBeat) / barSeconds + fullBarShare))
  const key = estimateKey(
    { samples: frames.decimated, sampleRate: frames.decimatedRate },
    { samples: frames.bass, sampleRate: frames.bassRate },
  )
  if (barCount === 0) return { map: { ...empty, key }, wave }
  const timbre = readTimbre(track, firstBeat, barSeconds, barCount)
  const bars = readBars(frames, track.sampleRate, firstBeat, barSeconds, barCount, timbre.bars)
  const frameRate = track.sampleRate / frames.hop
  const onsets = { mid: frames.mid, frameRate, firstBeat, beatSeconds: barSeconds / 4 }
  const events = readEvents(
    timbre,
    onsets,
    bars.map((bar) => bar.kick),
  )
  const { phrases, sections } = readPhrases(bars, events)
  return { map: { ...empty, bars, phrases, sections, events, key }, wave }
}

const eventWords: Record<EventKind, string> = {
  riser: "riser",
  roll: "roll",
  gap: "gap",
  sweep: "filter opening",
  impact: "impact",
}

const span = (from: number, to: number) => (to > from ? `${String(from)}–${String(to)}` : String(from))

function eventsOf(map: TrackMap, section: TrackSection) {
  return map.events.flatMap((event) => {
    const end = event.bar + event.bars - 1
    if (event.kind === EventKind.impact) return event.bar === section.from ? [eventWords.impact] : []
    if (end < section.to - 1 || end > section.to) return []
    return [`${eventWords[event.kind]} ${span(event.bar, end)}`]
  })
}

/**
 * One line an agent reads before it plans a mix: "Intro 1–16 (no kick), build 41–48 (riser 45–48), drop 49–80
 * (impact), …; key A minor (8A); techno; voice 33–48 sung", with "tempo ≈98, loose" where the grid is loose, the
 * genre hint where one stands out, and the voice as `voiceText` gives it.
 */
function summary(map: TrackMap) {
  const parts = map.sections.map((section, index) => {
    const label = index === 0 ? section.kind.charAt(0).toUpperCase() + section.kind.slice(1) : section.kind
    const notes = [
      ...(!section.kick && section.kind !== SectionKind.break ? ["no kick"] : []),
      ...eventsOf(map, section),
    ]
    const aside = notes.length > 0 ? ` (${notes.join(", ")})` : ""
    return `${label} ${span(section.from, section.to)}${aside}`
  })
  const key = map.key ? `key ${map.key.name} (${map.key.camelot})` : "key unclear"
  const tempo = map.grid === GridFit.loose ? `; tempo ≈${String(Math.round(map.bpm))}, loose` : ""
  const genre = map.genre ? `; ${map.genre}` : ""
  const voice = map.bars.length > 0 ? `; voice ${voiceText(map)}` : ""
  return `${parts.length > 0 ? parts.join(", ") : "No bars"}; ${key}${tempo}${genre}${voice}`
}

export { mapTrack, readMap, summary }
export type { BarMap, EventKind, SectionKind, TrackEvent, TrackKey, TrackMap, TrackSection }
