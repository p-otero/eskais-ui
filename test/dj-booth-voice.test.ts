import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { readGenre } from "@/components/ui/dj-booth-genre"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import { summary } from "@/components/ui/dj-booth-map"
import { logMel, melColumnsOf, resampleToMel, type Slices } from "@/components/ui/dj-booth-mel"
import { readVocals } from "@/components/ui/dj-booth-vocal"
import {
  hearVoice,
  voiceGridOf,
  voiceModelClasses,
  voiceText,
  withVoice,
  type VoiceFrames,
} from "@/components/ui/dj-booth-voice"

type Reference = { pick: number[]; frames: number; mel32: number[][]; mel48: number[][]; probs: number[][] }

const reference = JSON.parse(
  readFileSync(new URL("fixtures/dj-booth-voice-reference.json", import.meta.url), "utf8"),
) as Reference

/** The research's test signal: tones, a chirp, LCG noise and a stretch of digital silence. */
function signal(rate: number, seconds = 6) {
  const length = Math.floor(rate * seconds)
  const out = new Float32Array(length)
  let state = 12_345
  for (let index = 0; index < length; index++) {
    state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0
    const t = index / rate
    out[index] =
      0.3 * Math.sin(2 * Math.PI * 220 * t) +
      0.2 * Math.sin(2 * Math.PI * 1000 * t) +
      0.1 * Math.sin(2 * Math.PI * 5000 * t) +
      0.05 * Math.sin(2 * Math.PI * 12_000 * t) +
      0.1 * Math.sin(2 * Math.PI * (200 * t + 900 * t * t)) +
      0.05 * (state / 4_294_967_296 - 0.5)
  }
  out.fill(0, Math.floor(rate * 4.5), Math.floor(rate * 5.2))
  return out
}

function finish<T>(work: Slices<T>) {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

function compare(mel: Float32Array, expected: number[][]) {
  let worst = 0
  let sum = 0
  reference.pick.forEach((column, row) => {
    for (let band = 0; band < 128; band++) {
      const gap = Math.abs(mel[column * 128 + band]! - expected[row]![band]!)
      worst = Math.max(worst, gap)
      sum += gap
    }
  })
  return { worst, mean: sum / (reference.pick.length * 128) }
}

test("the log-mel matches the research's Python front-end", () => {
  const samples = signal(32_000)
  const columns = melColumnsOf(samples.length)
  expect(columns).toBe(reference.frames)
  expect(compare(logMel(samples, 0, columns), reference.mel32).worst).toBeLessThan(5e-4)
})

test("a stretch of the log-mel is the same columns of the whole", () => {
  const samples = signal(32_000)
  const whole = logMel(samples, 0, melColumnsOf(samples.length))
  expect(logMel(samples, 590, 601)).toEqual(whole.slice(590 * 128, 601 * 128))
  expect(logMel(samples, 0, 3)).toEqual(whole.slice(0, 3 * 128))
})

test("a 48 kHz record resampled to 32 kHz reads like scipy's resample_poly", () => {
  const samples = finish(resampleToMel(signal(48_000), 48_000))
  const columns = melColumnsOf(samples.length)
  expect(columns).toBe(reference.frames)
  const { worst, mean } = compare(logMel(samples, 0, columns), reference.mel48)
  expect(mean).toBeLessThan(0.01)
  expect(worst).toBeLessThan(0.25)
})

const barSeconds = 1.92
const silent = new Float32Array(voiceModelClasses)

/** Frames of six per bar (1.92 s at 0.32 s), each bar's frames set by `row(bar)` (1-based). */
function framesOf(bars: number, row: (bar: number) => Float32Array): VoiceFrames {
  const frames = bars * 6
  const probs = new Float32Array(frames * voiceModelClasses)
  for (let frame = 0; frame < frames; frame++) probs.set(row(Math.floor(frame / 6) + 1), frame * voiceModelClasses)
  return { probs, frames }
}

const classes = (values: Partial<Record<number, number>>) => {
  const row = new Float32Array(voiceModelClasses).fill(0.001)
  for (const [index, value] of Object.entries(values)) row[Number(index)] = value ?? 0
  return row
}

const singing = classes({ 0: 0.2, 5: 0.9, 9: 0.7 })
const speaking = classes({ 0: 0.9, 2: 0.6, 5: 0.05 })
const peaks = (rows: Float32Array[]) => rows.map((row) => Float64Array.from(row))
const eightBarsOf = (row: Float32Array) => Array.from({ length: 8 }, () => Float64Array.from(row))

function mapOf(bars: number, phrases: number[] = [1, 9]): TrackMap {
  return {
    bpm: 125,
    firstBeat: 0,
    barSeconds,
    grid: "tight",
    bars: Array.from({ length: bars }, () => ({
      low: 1,
      mid: 1,
      high: 1,
      loudness: 1,
      kick: true,
      bands: [],
      voice: null,
    })),
    phrases,
    sections: [
      { from: 1, to: 8, kind: "intro", energy: 0.5, kick: true },
      { from: 9, to: bars, kind: "drop", energy: 1, kick: true },
    ],
    events: [],
    key: null,
  }
}

test("the head hears singing and not a quiet bar, and smooths each bar toward its eight-bar block", () => {
  const map = mapOf(16)
  const reading = hearVoice(
    framesOf(16, (bar) => (bar >= 9 ? singing : bar === 4 ? speaking : classes({}))),
    voiceGridOf(map),
  )
  const drop = reading.voice.slice(8)
  expect(Math.min(...drop)).toBeGreaterThan(0.9)
  expect(Math.max(...reading.voice.slice(0, 3))).toBeLessThan(0.1)
  // A lone voiced bar is pulled halfway to its quiet block, under the line that counts as a voice.
  expect(reading.voice[3]).toBeGreaterThan(reading.voice[0]!)
  expect(reading.voice[3]).toBeLessThan(0.6)
})

test("digital silence, frames of zeros, reads as no voice", () => {
  const map = mapOf(8, [1])
  const reading = hearVoice(
    framesOf(8, () => silent),
    voiceGridOf(map),
  )
  expect(Math.max(...reading.voice)).toBeLessThan(0.01)
})

test("a section's voice is sung or spoken where enough of its bars have one", () => {
  const sections = [{ from: 1, to: 8 }]
  const voiced = Array.from({ length: 8 }, () => 0.9)
  expect(readVocals(peaks(Array.from({ length: 8 }, () => singing)), voiced, sections)).toEqual(["sung"])
  expect(readVocals(peaks(Array.from({ length: 8 }, () => speaking)), voiced, sections)).toEqual(["spoken"])
  const fewVoiced = [0.9, 0.9, 0.9, 0.1, 0.1, 0.1, 0.1, 0.1]
  expect(readVocals(peaks(Array.from({ length: 8 }, () => singing)), fewVoiced, sections)).toEqual([null])
})

test("the genre hint folds trance into techno and disco into house, and gives none for pop or a quiet record", () => {
  expect(readGenre(eightBarsOf(classes({ 15: 0.4, 16: 0.2 })))).toBe("techno")
  expect(readGenre(eightBarsOf(classes({ 17: 0.3, 14: 0.1 })))).toBe("house")
  expect(readGenre(eightBarsOf(classes({ 18: 0.12 })))).toBe("drum and bass")
  expect(readGenre(eightBarsOf(classes({ 19: 0.3, 14: 0.1 })))).toBeNull()
  expect(readGenre(eightBarsOf(classes({})))).toBeNull()
})

test("an agent reads where the voice is in phrase ranges, sung or spoken, with the genre", () => {
  const map = mapOf(32, [1, 9, 17, 25])
  expect(voiceText(map)).toBe("not measured")
  expect(summary(map)).toContain("; voice not measured")

  const sections = [
    { from: 1, to: 8, kind: "intro", energy: 0.5, kick: true },
    { from: 9, to: 24, kind: "drop", energy: 1, kick: true },
    { from: 25, to: 32, kind: "outro", energy: 0.5, kick: true },
  ] as const
  const voice = Array.from({ length: 32 }, (_, index) => {
    const bar = index + 1
    if (bar === 3 || bar === 14) return 0.3
    return (bar >= 9 && bar <= 24) || (bar >= 27 && bar <= 30) || bar === 6 ? 0.8 : 0.1
  })
  const heard = withVoice({ ...map, sections: [...sections] }, { voice, vocals: [null, "sung", null], genre: "techno" })
  expect(heard.sections[1]?.vocal).toBe("sung")
  expect(voiceText(heard)).toBe("9–24 sung, 27–30")
  expect(summary(heard)).toMatch(/; key unclear; techno; voice 9–24 sung, 27–30$/)
  expect(voiceText(withVoice(map, { voice: voice.map(() => 0.1), vocals: [], genre: null }))).toBe("none")
})
