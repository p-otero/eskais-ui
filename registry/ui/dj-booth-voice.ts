import { readGenre, type TrackGenre } from "@/components/ui/dj-booth-genre"
import type { TrackMap, TrackSection } from "@/components/ui/dj-booth-map"
import { readVocals, type Vocal } from "@/components/ui/dj-booth-vocal"

/**
 * What the voice model heard in a record: per 0.32 s frame from the record's start, the probability of each of its
 * `voiceModelClasses` classes, frame by frame (frame `f`, class `c` at `f * voiceModelClasses + c`).
 */
type VoiceFrames = { probs: Float32Array; frames: number }

/** The bars of a record's map the voice is read on: its grid, bar count, phrases and sections. */
type VoiceGrid = {
  firstBeat: number
  barSeconds: number
  bars: number
  phrases: readonly number[]
  sections: readonly { from: number; to: number }[]
}

/** What listening found: each bar's voice from 0 to 1, each section's sung or spoken voice, and a genre hint. */
type VoiceReading = { voice: number[]; vocals: (Vocal | null)[]; genre: TrackGenre | null }

/** Classes of the voice model, in its output's order: AudioSet's 14 voice classes, then 7 genres. */
const voiceModelClasses = 21
const voiceClasses = 14
const frameSeconds = 0.32
/** From here up a bar counts as voiced, where the head's measured false voice was 8 % and its recall 0.82. */
const voiceLevel = 0.5

// Spec: a logistic head over the logits of the 14 voice classes, trained on 41 tracks against Demucs vocal stems. It
// re-weights `Speech`, which lead synths and stabs set off, under `Singing`; with 8-bar smoothing its AUC is 0.94.
const headWeights = [
  0.4357, -0.1731, 0.3588, -0.0301, -0.1629, 0.912, -0.8007, 0.5016, 0.3899, 0.0372, -0.0451, 0.2131, -0.0316, 0.0448,
] as const
const headBias = 7.6956
const smoothingBars = 8
const round2 = (value: number) => Math.round(value * 100) / 100

const logit = (p: number) => {
  const clipped = Math.min(1 - 1e-4, Math.max(1e-4, p))
  return Math.log(clipped / (1 - clipped))
}

const BarFold = { max: "max", mean: "mean" } as const
type BarFold = (typeof BarFold)[keyof typeof BarFold]

function barClasses(frames: VoiceFrames, grid: VoiceGrid, how: BarFold) {
  const out = Array.from({ length: grid.bars }, () => new Float64Array(voiceModelClasses))
  const counts = new Float64Array(grid.bars)
  for (let frame = 0; frame < frames.frames; frame++) {
    const centre = (frame + 0.5) * frameSeconds
    const bar = Math.floor((centre - grid.firstBeat) / grid.barSeconds)
    if (bar < 0 || bar >= grid.bars) continue
    const row = out[bar]!
    counts[bar]! += 1
    for (let index = 0; index < voiceModelClasses; index++) {
      const p = frames.probs[frame * voiceModelClasses + index]!
      row[index] = how === BarFold.max ? Math.max(row[index]!, p) : row[index]! + p
    }
  }
  if (how === BarFold.mean) {
    out.forEach((row, bar) => {
      row.forEach((sum, index) => {
        row[index] = sum / Math.max(1, counts[bar]!)
      })
    })
  }
  return out
}

function blocksOf(grid: VoiceGrid) {
  const starts = [1, ...grid.phrases.filter((bar) => bar > 1)].toSorted((a, b) => a - b)
  const blocks: { from: number; to: number }[] = []
  starts.forEach((start, index) => {
    const end = Math.min(grid.bars, (starts[index + 1] ?? grid.bars + 1) - 1)
    for (let from = start; from <= end; from += smoothingBars) {
      blocks.push({ from: from - 1, to: Math.min(end, from + smoothingBars - 1) - 1 })
    }
  })
  return blocks
}

function smooth(raw: number[], grid: VoiceGrid) {
  const out = [...raw]
  for (const { from, to } of blocksOf(grid)) {
    let sum = 0
    for (let bar = from; bar <= to; bar++) sum += raw[bar]!
    const mean = sum / (to - from + 1)
    for (let bar = from; bar <= to; bar++) out[bar] = 0.5 * raw[bar]! + 0.5 * mean
  }
  return out
}

/** Reads a record's voice per bar from the model's frames: the head over each bar's loudest frames, then smoothed. */
function hearVoice(frames: VoiceFrames, grid: VoiceGrid): VoiceReading {
  const peaks = barClasses(frames, grid, BarFold.max)
  const raw = peaks.map((row) => {
    let sum = headBias
    for (let index = 0; index < voiceClasses; index++) sum += headWeights[index]! * logit(row[index]!)
    return 1 / (1 + Math.exp(-sum))
  })
  const voice = smooth(raw, grid).map(round2)
  return {
    voice,
    vocals: readVocals(peaks, voice, grid.sections),
    genre: readGenre(barClasses(frames, grid, BarFold.mean)),
  }
}

/** The grid `hearVoice` reads a map on. */
const voiceGridOf = (map: TrackMap): VoiceGrid => ({
  firstBeat: map.firstBeat,
  barSeconds: map.barSeconds,
  bars: map.bars.length,
  phrases: map.phrases,
  sections: map.sections.map(({ from, to }) => ({ from, to })),
})

/** The map with what listening found: each bar's voice, each section's vocal where it is clear, the genre hint. */
function withVoice(map: TrackMap, reading: VoiceReading): TrackMap {
  const { genre } = reading
  return {
    ...map,
    bars: map.bars.map((bar, index) => ({ ...bar, voice: reading.voice[index] ?? null })),
    sections: map.sections.map((section, index): TrackSection => {
      const vocal = reading.vocals[index]
      return vocal ? { ...section, vocal } : section
    }),
    ...(genre ? { genre } : {}),
  }
}

/** Runs of voiced bars, 1-based and inclusive: a one-bar gap is bridged and a lone bar dropped. */
function voiceRuns(map: TrackMap) {
  const runs: { from: number; to: number }[] = []
  map.bars.forEach((bar, index) => {
    if (bar.voice === null || bar.voice < voiceLevel) return
    const last = runs.at(-1)
    if (last && index + 1 - last.to <= 2) last.to = index + 1
    else runs.push({ from: index + 1, to: index + 1 })
  })
  return runs.filter((run) => run.to > run.from)
}

function vocalOf(map: TrackMap, run: { from: number; to: number }) {
  const vocals = new Set(
    map.sections.filter((section) => section.from <= run.to && section.to >= run.from).map((section) => section.vocal),
  )
  const [only] = vocals
  return vocals.size === 1 && only ? ` ${only}` : ""
}

/**
 * Where a record has a voice, for an agent: "33–48 sung, 65–80", "none", or "not measured" while (or where) the voice
 * model hasn't heard it.
 */
function voiceText(map: TrackMap) {
  if (map.bars.length === 0 || map.bars.some((bar) => bar.voice === null)) return "not measured"
  const runs = voiceRuns(map)
  if (runs.length === 0) return "none"
  return runs.map((run) => `${String(run.from)}–${String(run.to)}${vocalOf(map, run)}`).join(", ")
}

/** Whether a bar (1-based) of a record has a voice; false where it hasn't been measured. */
const voicedAt = (map: TrackMap | undefined, bar: number) => (map?.bars[bar - 1]?.voice ?? 0) >= voiceLevel

export {
  frameSeconds,
  hearVoice,
  voicedAt,
  voiceGridOf,
  voiceLevel,
  voiceModelClasses,
  voiceRuns,
  voiceText,
  withVoice,
}
export type { VoiceFrames, VoiceGrid, VoiceReading }
