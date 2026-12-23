import { eighthsPerBar, type Timbre } from "@/components/ui/dj-booth-timbre"

/**
 * What a listener hears happen around a change: noise or pitch rising over bars (`riser`), a snare roll that speeds up
 * (`roll`), a near-silent half bar or bar before a downbeat (`gap`), a filter opening on the mix (`sweep`) and a crash
 * or big broadband hit on a downbeat (`impact`).
 */
export const EventKind = { riser: "riser", roll: "roll", gap: "gap", sweep: "sweep", impact: "impact" } as const
export type EventKind = (typeof EventKind)[keyof typeof EventKind]

/** An event on a record's map: the bar it starts on (from 1) and how many bars it lasts. */
type TrackEvent = { bar: number; kind: EventKind; bars: number }

/** The onset envelope of a record's mid band, to count a roll's hits, and its frame rate. */
type MidOnsets = { mid: Float64Array; frameRate: number; firstBeat: number; beatSeconds: number }

const upperBand = 7
const edgeLevel = -30
const riserRise = 6
const riserMin = 2
const riserMax = 16
const maxStepShare = 0.6
const riserRange = 24
const sweepBands = 2
const sweepFrom = 6
const gapDrop = -15
const gapReturn = -6
const hitRise = 6
const impactRise = 6
const impactLookBack = 4
const rollHits = 4
const rollGrowth = 2

const decibels = (value: number) => 10 * Math.log10(value + 1e-12)

const eighthPower = (timbre: Timbre, eighth: number, from = 0) => {
  let sum = 0
  for (let band = from; band < timbre.bands; band++) sum += timbre.power[eighth * timbre.bands + band]!
  return sum
}

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0

function barPowers(timbre: Timbre, bar: number) {
  const sums = new Float64Array(timbre.bands)
  for (let eighth = bar * eighthsPerBar; eighth < (bar + 1) * eighthsPerBar; eighth++) {
    for (let band = 0; band < timbre.bands; band++) sums[band]! += timbre.power[eighth * timbre.bands + band]!
  }
  return sums
}

// Spec: a bar's steady power above 3.5 kHz is the median of its eighths, so a hat or a crash doesn't count, and a
// filter moves the highest and lowest bands within 30 dB of its loudest.
function shapeOf(timbre: Timbre, bars: number) {
  const upper: number[] = []
  const edge: number[] = []
  const floor: number[] = []
  for (let bar = 0; bar < bars; bar++) {
    const powers = barPowers(timbre, bar)
    const eighths = Array.from({ length: eighthsPerBar }, (_, eighth) =>
      eighthPower(timbre, bar * eighthsPerBar + eighth, upperBand),
    )
    upper.push(decibels(middle(eighths)))
    const loudest = Math.max(...powers)
    const heard = Array.from(powers, (power) => decibels(power / (loudest + 1e-12)) >= edgeLevel)
    edge.push(heard.lastIndexOf(true))
    floor.push(-heard.indexOf(true))
  }
  return { upper, edge, floor }
}

// Spec: a riser, a roll or an opening filter (its top edge climbing, or its bottom edge falling) climbs bar after bar,
// at most 16 bars, by steps: a run that climbs mostly in one step is a part coming in or out, not a climb. A level in
// dB counts from `range` under where it ends, so a riser out of silence climbs from there.
function climbs(values: number[], enough: (start: number, end: number) => boolean, range = Infinity) {
  const runs: { from: number; to: number }[] = []
  let start = 0
  for (let bar = 1; bar <= values.length; bar++) {
    const rising = bar < values.length && values[bar]! > values[bar - 1]!
    if (rising) continue
    const end = bar - 1
    const from = Math.max(start, end - riserMax)
    const level = (at: number) => Math.max(values[at]!, values[end]! - range)
    let step = 0
    for (let at = from + 1; at <= end; at++) step = Math.max(step, level(at) - level(at - 1))
    const gradual = step <= maxStepShare * (level(end) - level(from))
    let first = from
    while (first < end && level(first + 1) <= level(from)) first++
    if (end - first >= riserMin && gradual && enough(first, end)) runs.push({ from: first + 1, to: end })
    start = bar
  }
  return runs
}

// Spec: a gap is the music stopping for at least the last beat before a downbeat, 15 dB under the two bars before it,
// and coming back on the downbeat.
function gaps(timbre: Timbre, bars: number) {
  const found: TrackEvent[] = []
  for (let bar = 2; bar + 1 < bars; bar++) {
    const around: number[] = []
    for (let eighth = (bar - 2) * eighthsPerBar; eighth < bar * eighthsPerBar; eighth++) {
      around.push(eighthPower(timbre, eighth))
    }
    const reference = middle(around)
    const last = bar * eighthsPerBar + eighthsPerBar - 2
    const silent = Math.max(eighthPower(timbre, last), eighthPower(timbre, last + 1))
    const back = eighthPower(timbre, (bar + 1) * eighthsPerBar)
    if (decibels(silent / (reference + 1e-12)) <= gapDrop && decibels(back / (reference + 1e-12)) >= gapReturn) {
      found.push({ bar: bar + 1, kind: EventKind.gap, bars: 1 })
    }
  }
  return found
}

// Spec: an impact is a downbeat whose power above 3.5 kHz jumps 6 dB over the end of the bar before it and over the
// four downbeats before it, as loud at least as the record's usual downbeat: a crash, not a riser's climb.
function impacts(timbre: Timbre, bars: number) {
  const upper = Array.from({ length: bars * eighthsPerBar }, (_, eighth) => eighthPower(timbre, eighth, upperBand))
  const downbeats = Array.from({ length: bars }, (_, bar) => upper[bar * eighthsPerBar]!)
  const typical = middle(downbeats)
  const found: TrackEvent[] = []
  for (let bar = 1; bar < bars; bar++) {
    const before = Math.max(
      ...downbeats.slice(Math.max(0, bar - impactLookBack), bar),
      ...upper.slice(bar * eighthsPerBar - eighthsPerBar / 2, bar * eighthsPerBar),
    )
    const hit = downbeats[bar]!
    if (decibels(hit / (before + 1e-12)) >= impactRise && hit >= typical)
      found.push({ bar: bar + 1, kind: EventKind.impact, bars: 1 })
  }
  return found
}

// Spec: a hit is a frame whose mid-band level jumps 6 dB over the lowest of the three frames before it, 15 ms.
function hitsPerBar(onsets: MidOnsets, bars: number) {
  const { mid, frameRate, firstBeat, beatSeconds } = onsets
  const counts = Array.from({ length: bars }, () => 0)
  const floor = middle(Array.from(mid)) * 0.01 + 1e-12
  for (let frame = 3; frame < mid.length - 1; frame++) {
    const value = mid[frame]!
    if (value < mid[frame - 1]! || value <= mid[frame + 1]!) continue
    const before = Math.min(mid[frame - 1]!, mid[frame - 2]!, mid[frame - 3]!)
    if (decibels((value + floor) / (before + floor)) < hitRise) continue
    const bar = Math.floor((frame / frameRate - firstBeat) / (beatSeconds * 4))
    if (bar >= 0 && bar < bars) counts[bar]! += 1
  }
  return counts
}

// Spec: a roll that speeds up has more mid-band hits each bar, at least twice as many at its end as at its start and
// as the record's usual bar, ending on at least four a beat.
function rolls(onsets: MidOnsets, bars: number) {
  const hits = hitsPerBar(onsets, bars)
  const typical = middle(hits)
  const enough = (from: number, to: number) =>
    hits[to]! >= rollHits * 4 && hits[to]! >= rollGrowth * Math.max(typical, hits[from]!)
  return climbs(hits, enough)
}

// Spec: a climb ends where what it leads to begins: before the kick comes in or an impact lands, and on a gap's bar.
function until(stops: { kicks: boolean[]; marks: TrackEvent[] }, kind: EventKind) {
  return ({ from, to }: { from: number; to: number }): TrackEvent => {
    let end = to
    for (let bar = from + 1; bar <= to; bar++) {
      if (stops.kicks[bar] === true && stops.kicks[bar - 1] !== true) {
        end = bar - 1
        break
      }
    }
    for (const mark of stops.marks) {
      const stop = mark.kind === EventKind.gap ? mark.bar - 1 : mark.bar - 2
      if (mark.bar - 1 > from && stop < end) end = stop
    }
    return { bar: from + 1, kind, bars: end - from + 1 }
  }
}

/**
 * Finds the events a listener hears around a record's changes, bar by bar, from its timbre, mid-band onsets and which
 * bars have a kick: risers and filters opening over bars, speeding rolls, gaps before a downbeat and impacts on one. In
 * bar order.
 */
function readEvents(timbre: Timbre, onsets: MidOnsets, kicks: boolean[]): TrackEvent[] {
  const bars = kicks.length
  if (bars < 2) return []
  const marks = [...gaps(timbre, bars), ...impacts(timbre, bars)]
  const stops = { kicks, marks }
  const { upper, edge, floor } = shapeOf(timbre, bars)
  const lowPass = climbs(edge, (from, to) => edge[from]! <= sweepFrom && edge[to]! - edge[from]! >= sweepBands)
  const highPass = climbs(floor, (from, to) => floor[to]! - floor[from]! >= sweepBands)
  const sweeps = [...lowPass, ...highPass].map(until(stops, EventKind.sweep))
  const risers = climbs(upper, (from, to) => upper[to]! - upper[from]! >= riserRise, riserRange)
    .filter(({ from, to }) => !sweeps.some((sweep) => sweep.bar - 1 <= to && sweep.bar - 1 + sweep.bars > from))
    .map(until(stops, EventKind.riser))
  const climbing = [...risers, ...sweeps, ...rolls(onsets, bars).map(until(stops, EventKind.roll))]
  return [...climbing, ...marks].toSorted((a, b) => a.bar - b.bar)
}

export { readEvents }
export type { MidOnsets, TrackEvent }
