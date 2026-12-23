import type { TrackMap, TrackSection } from "@/components/ui/dj-booth-map"
import { voicedAt } from "@/components/ui/dj-booth-voice"
import { SectionKind } from "@/components/ui/dj-booth-sections"

/** A blend to try before it plays: both records' maps, the outgoing bar it starts on, its length and style. */
type RehearsalPlan = {
  out: { letter: string; map: TrackMap; bar: number }
  into: { letter: string; map: TrackMap }
  bars: number
  filter: boolean
}

/**
 * How a blend would go, bar by bar from the maps: where the energy dips or piles up, where both records' voices are
 * heard together (where the voice model has heard both), how the keys sit.
 */
type Rehearsal = { dips: number[]; peaks: number[]; voices: number[]; keys: string; lines: string[] }

type BandLevels = { low: number; mid: number; high: number }

const dipShare = 0.6
const peakShare = 1.5
const filterFloor = 0.3

const ramp = (from: number, to: number, at: number) => Math.min(1, Math.max(0, (at - from) / Math.max(1, to - from)))

// Spec: the blend's gains in each bar, as `setBlend` sets them: the incoming fader up over the first quarter, the lows
// swapped at half, the outgoing filter closing over the second half and its fader down over the last quarter.
function gainsAt(bar: number, plan: RehearsalPlan) {
  const quarter = plan.bars / 4
  const half = plan.bars / 2
  const swapped = bar >= half
  const closing = plan.filter && swapped ? 1 - (1 - filterFloor) * ramp(half, plan.bars, bar) : 1
  return {
    into: { fader: ramp(-1, quarter - 1, bar), low: swapped ? 1 : 0 },
    out: { fader: 1 - ramp(plan.bars - quarter - 1, plan.bars - 1, bar), low: swapped ? 0 : 1, rest: closing },
  }
}

const levelsOf = (map: TrackMap, bar: number): BandLevels => map.bars[bar - 1] ?? { low: 0, mid: 0, high: 0 }

const camelotOf = (map: TrackMap) => {
  const match = map.key ? /^(\d+)([AB])$/.exec(map.key.camelot) : null
  return match ? { number: Number(match[1]), letter: match[2] } : null
}

function keysText(out: TrackMap, into: TrackMap) {
  const a = camelotOf(out)
  const b = camelotOf(into)
  if (!a || !b || !out.key || !into.key) return "keys unclear"
  const steps = Math.min(Math.abs(a.number - b.number), 12 - Math.abs(a.number - b.number))
  const fits = steps === 0 || (steps === 1 && a.letter === b.letter)
  return `keys ${out.key.camelot} → ${into.key.camelot}: ${fits ? "in harmony" : `${String(steps)} steps apart, they clash`}`
}

const spans = (bars: readonly number[]) => {
  const runs: string[] = []
  for (let index = 0; index < bars.length;) {
    let end = index
    while (end + 1 < bars.length && bars[end + 1] === bars[end]! + 1) end += 1
    runs.push(end === index ? String(bars[index]) : `${String(bars[index])}–${String(bars[end])}`)
    index = end + 1
  }
  return runs.join(", ")
}

const sectionAt = (map: TrackMap, bar: number): TrackSection | undefined =>
  map.sections.find((section) => bar >= section.from && bar <= section.to)

/**
 * Plays a blend on paper from both records' maps, before it is set: each bar's lows, mids and highs as the blend's
 * gains shape them, where the energy falls well below or climbs well above where it
 * started, where both voices are heard at once, how the keys sit on the Camelot wheel, and which sections meet. Bars are the outgoing record's.
 */
function rehearse(plan: RehearsalPlan): Rehearsal {
  const { out, into } = plan
  const start = levelsOf(out.map, out.bar)
  const startEnergy = start.low + start.mid + start.high
  const dips: number[] = []
  const peaks: number[] = []
  const voices: number[] = []
  for (let bar = 0; bar < plan.bars; bar += 1) {
    const gains = gainsAt(bar, plan)
    const outLevels = levelsOf(out.map, out.bar + bar)
    const intoLevels = levelsOf(into.map, 1 + bar)
    const outLow = outLevels.low * gains.out.low * gains.out.fader
    const intoLow = intoLevels.low * gains.into.low * gains.into.fader
    const energy =
      outLow +
      (outLevels.mid + outLevels.high) * gains.out.rest * gains.out.fader +
      intoLow +
      (intoLevels.mid + intoLevels.high) * gains.into.fader
    const at = out.bar + bar
    if (startEnergy > 0 && energy < startEnergy * dipShare) dips.push(at)
    if (startEnergy > 0 && energy > startEnergy * peakShare) peaks.push(at)
    const bothHeard = gains.into.fader > 0 && gains.out.fader > 0
    if (bothHeard && voicedAt(out.map, out.bar + bar) && voicedAt(into.map, 1 + bar)) voices.push(at)
  }
  const keys = keysText(out.map, into.map)
  const end = out.bar + plan.bars
  const lines = [
    dips.length > 0 ? `The energy dips on ${out.letter}:${spans(dips)}.` : "",
    peaks.length > 0 ? `The energy piles up on ${out.letter}:${spans(peaks)}: bring the incoming fader up later.` : "",
    voices.length > 0 ? `Both records' voices sound together on ${out.letter}:${spans(voices)}.` : "",
    `${keys.charAt(0).toUpperCase()}${keys.slice(1)}.`,
    ...sectionLines(plan, end),
  ].filter((line) => line !== "")
  return { dips, peaks, voices, keys, lines }
}

function sectionLines(plan: RehearsalPlan, end: number) {
  const { out, into } = plan
  const lines: string[] = []
  const breaking = out.map.sections.find(
    (section) => section.kind === SectionKind.break && section.from > out.bar && section.from < end,
  )
  if (breaking) lines.push(`${out.letter} breaks down at ${out.letter}:${String(breaking.from)}, inside the blend.`)
  const landing = sectionAt(into.map, plan.bars + 1)
  if (landing) {
    lines.push(
      `${into.letter} is in its ${landing.kind} (bars ${String(landing.from)}–${String(landing.to)}) as it takes over.`,
    )
  }
  return lines
}

export { rehearse }
export type { Rehearsal, RehearsalPlan }
