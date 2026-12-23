import type { TrackShape } from "@/components/ui/dj-booth-analysis"
import { fft, fftTables } from "@/components/ui/dj-booth-key"

/**
 * A record's timbre on its bar grid: the power in each band of every eighth note (`power[eighth * bands + band]`),
 * and each bar's band levels from 0 to 1, as the band's share of the bar's power on a 60 dB scale, so they show what
 * plays whatever the bar's loudness.
 */
type Timbre = { bands: number; eighths: number; power: Float64Array; bars: number[][] }

/** The edges in Hz of the timbre's bands: eleven, an octave wide up to 2 kHz and narrower above, like the ear's. */
const bandEdges = [30, 60, 120, 250, 500, 1000, 2000, 3500, 6000, 9000, 13_000, 18_000]
const bandCount = bandEdges.length - 1
const eighthsPerBar = 8
const levelRange = 60
const windowLead = 0.25

const round2 = (value: number) => Math.round(value * 100) / 100

function binRanges(size: number, sampleRate: number) {
  const binHz = sampleRate / size
  const top = size / 2 - 1
  return Array.from({ length: bandCount }, (_, band) => ({
    from: Math.max(1, Math.min(top + 1, Math.round(bandEdges[band]! / binHz))),
    to: Math.min(top, Math.round(bandEdges[band + 1]! / binHz) - 1),
  }))
}

function levelsOf(power: Float64Array, from: number) {
  let total = 0
  for (let band = 0; band < bandCount; band++) total += power[from + band]!
  return Array.from({ length: bandCount }, (_, band) => {
    const share = total > 0 ? power[from + band]! / total : 0
    const decibels = share > 0 ? 10 * Math.log10(share) : -levelRange
    return round2(Math.max(0, 1 + decibels / levelRange))
  })
}

// Perf: one complex FFT reads two eighths at once, as its real and imaginary parts, from a window on each eighth note
// rather than every frame: the bars repeat on the grid, so the same places in each bar compare like with like.
function readTimbre(track: TrackShape, firstBeat: number, barSeconds: number, barCount: number): Timbre {
  const size = track.sampleRate >= 32_000 ? 2048 : 1024
  const half = size / 2
  const eighths = barCount * eighthsPerBar
  const power = new Float64Array(eighths * bandCount)
  const left = track.getChannelData(0)
  const right = track.numberOfChannels > 1 ? track.getChannelData(1) : left
  const tables = fftTables(size)
  const ranges = binRanges(size, track.sampleRate)
  const window = Float64Array.from({ length: size }, (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / size))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const eighthSeconds = barSeconds / eighthsPerBar
  const fill = (target: Float64Array, eighth: number) => {
    const start = Math.round((firstBeat + eighth * eighthSeconds) * track.sampleRate - windowLead * size)
    for (let index = 0; index < size; index++) {
      const at = start + index
      const sample = at >= 0 && at < track.length ? left[at]! + right[at]! : 0
      target[index] = sample * window[index]!
    }
  }
  for (let eighth = 0; eighth < eighths; eighth += 2) {
    fill(re, eighth)
    if (eighth + 1 < eighths) fill(im, eighth + 1)
    else im.fill(0)
    fft(re, im, tables)
    for (let band = 0; band < bandCount; band++) {
      const { from, to } = ranges[band]!
      let first = 0
      let second = 0
      for (let bin = from; bin <= to; bin++) {
        const mirror = size - bin
        const ar = re[bin]! + re[mirror]!
        const ai = im[bin]! - im[mirror]!
        const br = im[bin]! + im[mirror]!
        const bi = re[mirror]! - re[bin]!
        first += ar * ar + ai * ai
        second += br * br + bi * bi
      }
      power[eighth * bandCount + band] = first / half
      if (eighth + 1 < eighths) power[(eighth + 1) * bandCount + band] = second / half
    }
  }
  const sums = new Float64Array(barCount * bandCount)
  for (let eighth = 0; eighth < eighths; eighth++) {
    const bar = Math.floor(eighth / eighthsPerBar)
    for (let band = 0; band < bandCount; band++) sums[bar * bandCount + band]! += power[eighth * bandCount + band]!
  }
  const bars = Array.from({ length: barCount }, (_, bar) => levelsOf(sums, bar * bandCount))
  return { bands: bandCount, eighths, power, bars }
}

/** How far apart two stretches of bars sound: the mean gap between their band levels, from 0 to 1. */
function timbreDistance(bars: number[][], before: [from: number, to: number], after: [from: number, to: number]) {
  const average = ([from, to]: [number, number]) => {
    const sum = new Float64Array(bandCount)
    for (let bar = from; bar < to; bar++) for (let band = 0; band < bandCount; band++) sum[band]! += bars[bar]![band]!
    return sum.map((value) => value / Math.max(1, to - from))
  }
  const a = average(before)
  const b = average(after)
  let distance = 0
  for (let band = 0; band < bandCount; band++) distance += Math.abs(a[band]! - b[band]!)
  return distance / bandCount
}

export { bandEdges, eighthsPerBar, readTimbre, timbreDistance }
export type { Timbre }
