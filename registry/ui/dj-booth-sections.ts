import { EventKind, type TrackEvent } from "@/components/ui/dj-booth-events"
import type { BarMap } from "@/components/ui/dj-booth-map"
import type { Vocal } from "@/components/ui/dj-booth-vocal"

/**
 * What a stretch of bars does in a mix: a groove has the kick and bass in, comes in without a build, a break or a riser,
 * roll, gap, sweep or impact before it, and runs into something fuller within 16 bars; a drop is set up, or is as full
 * as it gets.
 */
export const SectionKind = {
  intro: "intro",
  groove: "groove",
  build: "build",
  drop: "drop",
  break: "break",
  outro: "outro",
} as const
export type SectionKind = (typeof SectionKind)[keyof typeof SectionKind]

/**
 * A run of bars, 1-based and inclusive, with its mean energy from 0 to 1 against the track's loudest stretch, and
 * whether its voice is sung or spoken where the voice model heard one clearly.
 */
type TrackSection = { from: number; to: number; kind: SectionKind; energy: number; kick: boolean; vocal?: Vocal }

type Block = {
  from: number
  to: number
  energy: number
  low: number
  kick: number
  rising: boolean
  tone: Float64Array
}

const blockBars = 8
const maxPhraseBars = 32
const noveltyBars = 4
const noveltyThreshold = 0.2
const noveltyShare = 0.05
const toneWeight = 2
const toneSplit = 0.15
const minSplitBars = 16
const splitReach = 2
const toneBands = 3
const dropEnergy = 0.85
const dropLow = 0.5
const grooveGap = 0.03
const grooveReach = 2
const risingRatio = 1.3
const setUpReach = 2
const setUps = new Set<EventKind>([EventKind.riser, EventKind.roll, EventKind.gap, EventKind.sweep])
const clampUnit = (value: number) => Math.max(0, Math.min(1, value))
const round2 = (value: number) => Math.round(value * 100) / 100
const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length

function barEnergy(bar: BarMap) {
  return (bar.loudness + bar.low + bar.mid + bar.high) / 4
}

function toneOf(bars: BarMap[], from: number, to: number) {
  const bands = bars[from]?.bands.length ?? 0
  const sum = new Float64Array(bands)
  for (let bar = from; bar < to; bar++) for (let band = 0; band < bands; band++) sum[band]! += bars[bar]!.bands[band]!
  return sum.map((value) => value / Math.max(1, to - from))
}

// Spec: two timbres are as far apart as the three bands that moved most, so a part coming in over a constant kick and
// bass shows however few bands it fills.
function toneDistance(a: Float64Array, b: Float64Array) {
  const gaps = Array.from(a, (value, band) => Math.abs(value - b[band]!)).toSorted((x, y) => y - x)
  return gaps.length > 0 ? mean(gaps.slice(0, toneBands)) : 0
}

const features = (bar: BarMap) => [bar.low, bar.mid, bar.high, bar.loudness, bar.kick ? 1 : 0]

function novelty(bars: BarMap[], boundary: number) {
  const width = Math.min(noveltyBars, boundary, bars.length - boundary)
  if (width < 1) return 0
  const before = [0, 0, 0, 0, 0]
  const after = [0, 0, 0, 0, 0]
  for (let offset = 0; offset < width; offset++) {
    features(bars[boundary - 1 - offset]!).forEach((value, feature) => {
      before[feature]! += value / width
    })
    features(bars[boundary + offset]!).forEach((value, feature) => {
      after[feature]! += value / width
    })
  }
  const levels = before.reduce((total, value, feature) => total + Math.abs(value - after[feature]!), 0)
  const tone = toneDistance(toneOf(bars, boundary - width, boundary), toneOf(bars, boundary, boundary + width))
  return levels + toneWeight * tone
}

function gridOffset(changes: number[]) {
  const totals = Array.from({ length: blockBars }, () => 0)
  changes.forEach((change, boundary) => {
    totals[boundary % blockBars]! += change
  })
  let best = 0
  for (let offset = 1; offset < blockBars; offset++) if (totals[offset]! > totals[best]!) best = offset
  return totals[best]! > 1.5 * totals[0]! ? best : 0
}

function readBlocks(bars: BarMap[], starts: number[]): Block[] {
  const energies = bars.map(barEnergy)
  const raw = starts.map((from, index) => {
    const to = (starts[index + 1] ?? bars.length) - 1
    const span = bars.slice(from, to + 1)
    const quarter = Math.max(1, Math.floor(span.length / 4))
    const head = mean(energies.slice(from, from + quarter))
    const tail = mean(energies.slice(to + 1 - quarter, to + 1))
    return {
      from,
      to,
      energy: mean(energies.slice(from, to + 1)),
      low: mean(span.map((bar) => bar.low)),
      kick: span.filter((bar) => bar.kick).length / span.length,
      rising: span.length >= 4 && tail > risingRatio * head + 0.02,
      tone: toneOf(bars, from, to + 1),
    }
  })
  const peakEnergy = Math.max(Number.MIN_VALUE, ...raw.map((block) => block.energy))
  const peakLow = Math.max(Number.MIN_VALUE, ...raw.map((block) => block.low))
  return raw.map((block) => ({ ...block, energy: block.energy / peakEnergy, low: block.low / peakLow }))
}

function setUp(block: Block, events: TrackEvent[]) {
  const first = block.from + 1
  return events.some((event) => {
    if (event.kind === EventKind.impact) return event.bar === first
    const end = event.bar + event.bars - 1
    return setUps.has(event.kind) && end < first && end >= first - setUpReach
  })
}

const climbsInto = (block: Block, events: TrackEvent[]) =>
  events.some(
    (event) =>
      setUps.has(event.kind) &&
      event.kind !== EventKind.gap &&
      event.bar - 1 <= block.to &&
      event.bar + event.bars >= block.to + 1,
  )

function classify(blocks: Block[], events: TrackEvent[]): SectionKind[] {
  const isFull = blocks.map((block) => block.kick >= 0.5 && block.energy >= dropEnergy && block.low >= dropLow)
  if (!isFull.includes(true)) {
    const peak = Math.max(...blocks.map((block) => block.energy))
    blocks.forEach((block, index) => {
      isFull[index] = block.energy >= peak
    })
  }
  const firstFull = isFull.indexOf(true)
  const lastFull = isFull.lastIndexOf(true)
  const kinds: SectionKind[] = []
  blocks.forEach((block, index) => {
    const previous = kinds[index - 1]
    if (isFull[index]) {
      const led = previous === SectionKind.drop || previous === SectionKind.break || previous === SectionKind.build
      const end = isFull.indexOf(false, index)
      const ahead = blocks.slice(index + 1, Math.min(index + 1 + grooveReach, end === -1 ? blocks.length : end))
      const builds = ahead.some((later) => later.energy >= block.energy + grooveGap)
      kinds.push(led || !builds || setUp(block, events) ? SectionKind.drop : SectionKind.groove)
      return
    }
    const kicked = block.kick >= 0.5
    const into = isFull[index + 1] === true
    if (into && (block.rising || (!kicked && climbsInto(block, events)))) kinds.push(SectionKind.build)
    else if (index < firstFull)
      kinds.push(
        !kicked && blocks.slice(0, index).some((earlier) => earlier.kick >= 0.5)
          ? SectionKind.break
          : SectionKind.intro,
      )
    else if (index > lastFull)
      kinds.push(
        !kicked && blocks.slice(index + 1).some((later) => later.kick >= 0.5) ? SectionKind.break : SectionKind.outro,
      )
    else kinds.push(SectionKind.break)
  })
  return kinds
}

function merge(blocks: Block[], kinds: SectionKind[]) {
  const runs: { kind: SectionKind; blocks: Block[] }[] = []
  blocks.forEach((block, index) => {
    const kind = kinds[index]!
    const previous = runs.at(-1)
    if (previous?.kind === kind) previous.blocks.push(block)
    else runs.push({ kind, blocks: [block] })
  })
  return runs
}

// Spec: a brickwalled record plays its kick and bass at one level from end to end, so its drops are told apart by what
// plays over them: a long kicked run splits where the timbre before and after differ most, while both sides keep at
// least 16 bars, comparing up to 16 bars each side, and again inside each side.
function splitByTone(run: { kind: SectionKind; blocks: Block[] }): { kind: SectionKind; blocks: Block[] }[] {
  const { blocks } = run
  const bars = (part: Block[]) => part.reduce((total, block) => total + block.to - block.from + 1, 0)
  const tone = (part: Block[]) => {
    const sum = new Float64Array(part[0]!.tone.length)
    for (const block of part) {
      const weight = (block.to - block.from + 1) / bars(part)
      block.tone.forEach((value, band) => {
        sum[band]! += value * weight
      })
    }
    return sum
  }
  let best = { at: 0, distance: toneSplit }
  for (let at = 1; at < blocks.length; at++) {
    const before = blocks.slice(0, at)
    const after = blocks.slice(at)
    if (bars(before) < minSplitBars || bars(after) < minSplitBars) continue
    const distance = toneDistance(tone(before.slice(-splitReach)), tone(after.slice(0, splitReach)))
    if (distance >= best.distance) best = { at, distance }
  }
  if (best.at === 0) return [run]
  return [
    ...splitByTone({ kind: run.kind, blocks: blocks.slice(0, best.at) }),
    ...splitByTone({ kind: run.kind, blocks: blocks.slice(best.at) }),
  ]
}

function readSections(bars: BarMap[], starts: number[], events: TrackEvent[]): TrackSection[] {
  const blocks = readBlocks(bars, starts)
  const runs = merge(blocks, classify(blocks, events)).flatMap((run) =>
    run.kind === SectionKind.drop || run.kind === SectionKind.groove ? splitByTone(run) : [run],
  )
  return runs.map(({ kind, blocks: part }) => {
    const from = part[0]!.from
    const to = part.at(-1)!.to
    const length = to - from + 1
    let energy = 0
    let kicked = 0
    for (const block of part) {
      const size = block.to - block.from + 1
      energy += block.energy * size
      kicked += block.kick * size
    }
    return {
      from: from + 1,
      to: to + 1,
      kind,
      energy: round2(clampUnit(energy / length)),
      kick: kicked / length >= 0.5,
    }
  })
}

/**
 * Reads a record's phrases and sections from its bars and events: 8-bar blocks on the grid from bar 1, or from the bar
 * where the changes in level and timbre line up, each named by its kick, bass, energy and what leads into it, joined
 * while they stay the same kind and sound; phrases start on every section and every block where the sound changes.
 */
function readPhrases(bars: BarMap[], events: TrackEvent[]) {
  const changes = bars.map((_, boundary) => novelty(bars, boundary))
  const offset = gridOffset(changes)
  const grid = [0]
  for (let start = offset === 0 ? blockBars : offset; start < bars.length; start += blockBars) grid.push(start)
  const sections = readSections(bars, grid, events)
  const starts = new Set(sections.map((section) => section.from - 1))
  const peak = Math.max(0, ...changes)
  for (const start of grid) if (changes[start]! >= Math.max(noveltyThreshold, noveltyShare * peak)) starts.add(start)
  const sorted = [...starts].toSorted((a, b) => a - b)
  const phrases: number[] = []
  sorted.forEach((start, index) => {
    phrases.push(start + 1)
    const next = sorted[index + 1] ?? bars.length
    for (let fill = start + maxPhraseBars; fill < next; fill += maxPhraseBars) phrases.push(fill + 1)
  })
  return { phrases, sections }
}

export { readPhrases }
export type { TrackSection }
