import { loosePulse } from "@/components/ui/dj-booth-pulse"

/** The decoded audio a beat analysis reads: an `AudioBuffer`, or the same shape copied into a worker. */
type TrackShape = {
  sampleRate: number
  length: number
  numberOfChannels: number
  getChannelData: (channel: number) => Float32Array
}

/**
 * A track's beat grid: its tempo in beats per minute (to 0.01), the time in seconds of its first downbeat (the earliest
 * bar start on the grid at or after 0), how sure the analysis is, from 0 to 1, and whether the beats only sit near the
 * grid (`loose`, like a band's), whose tempo is approximate and whose confidence stays under 0.25.
 */
type BeatGrid = { bpm: number; firstBeat: number; confidence: number; loose: boolean }

type Bands = { low: Float64Array; high: Float64Array; peak: number }

type Onsets = { strength: Float64Array; low: Float64Array; lowEnergy: Float64Array }

type SparseOnsets = { frames: Float64Array; values: Float64Array }

type GridBeat = { index: number; frame: number; strength: number }

type GridFit = { intercept: number; slope: number; beats: GridBeat[] }

const hopAt44k = 128
const envelopeSeconds = 0.02
const lowCutoffHz = 150
const highFluxWeight = 0.5
const minBpm = 70
const maxBpm = 180
const preferredBpm = 125
const tempoPriorOctaves = 0.5
const tempoCandidates = 4
const minTrackSeconds = 8
const silencePeak = 1e-4
const noiseFloor = 0.01
const minConfidence = 0.25
const looseConfidence = 0.24
const integerSnapBpm = 0.02
const kickReach = 0.15
const offbeatKickRatio = 1.3
// Spec: where a kick starts relative to the frame its flux peaks in, measured on synthetic kicks: the peak frame
// mostly begins just after the attack.
const frameOnsetOffset = -0.25

function lowpassCoefficients(cutoff: number, sampleRate: number) {
  const omega = (2 * Math.PI * cutoff) / sampleRate
  const alpha = Math.sin(omega) / (2 * Math.SQRT1_2)
  const cosine = Math.cos(omega)
  const norm = 1 + alpha
  const b1 = (1 - cosine) / norm
  return { b0: b1 / 2, b1, b2: b1 / 2, a1: (-2 * cosine) / norm, a2: (1 - alpha) / norm }
}

function frameBands(track: TrackShape, hop: number): Bands {
  const left = track.getChannelData(0)
  const right = track.numberOfChannels > 1 ? track.getChannelData(1) : left
  const frames = Math.floor(track.length / hop)
  const low = new Float64Array(frames)
  const high = new Float64Array(frames)
  const { b0, b1, b2, a1, a2 } = lowpassCoefficients(lowCutoffHz, track.sampleRate)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  let previous = 0
  let peak = 0
  let index = 0
  for (let frame = 0; frame < frames; frame++) {
    let lowSum = 0
    let highSum = 0
    const end = index + hop
    for (; index < end; index++) {
      const sample = left[index]! + right[index]!
      const filtered = b0 * sample + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = sample
      y2 = y1
      y1 = filtered
      lowSum += filtered * filtered
      const delta = sample - previous
      previous = sample
      highSum += delta * delta
      const magnitude = sample < 0 ? -sample : sample
      if (magnitude > peak) peak = magnitude
    }
    low[frame] = lowSum
    high[frame] = highSum
  }
  return { low, high, peak: peak / 2 }
}

function movingSum(values: Float64Array, width: number) {
  const sums = new Float64Array(values.length)
  let running = 0
  for (let index = 0; index < values.length; index++) {
    running += values[index]!
    if (index >= width) running -= values[index - width]!
    sums[index] = running
  }
  return sums
}

function mean(values: Float64Array) {
  let total = 0
  for (const value of values) total += value
  return values.length > 0 ? total / values.length : 0
}

function logFlux(energy: Float64Array) {
  const flux = new Float64Array(energy.length)
  const floor = mean(energy) * noiseFloor + Number.MIN_VALUE
  let previous = Math.log(energy[0]! + floor)
  for (let index = 1; index < energy.length; index++) {
    const current = Math.log(energy[index]! + floor)
    const rise = current - previous
    flux[index] = rise > 0 ? rise : 0
    previous = current
  }
  return flux
}

function onsetStrength(bands: Bands, frameRate: number): Onsets {
  const width = Math.max(1, Math.round(envelopeSeconds * frameRate))
  const lowEnergy = movingSum(bands.low, width)
  const low = logFlux(lowEnergy)
  const high = logFlux(movingSum(bands.high, width))
  const strength = new Float64Array(low.length)
  for (let index = 0; index < strength.length; index++) {
    strength[index] = low[index]! + highFluxWeight * high[index]!
  }
  return { strength, low, lowEnergy }
}

function parabolicOffset(before: number, at: number, after: number) {
  const curvature = before - 2 * at + after
  if (curvature >= 0) return 0
  return Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / curvature))
}

function tempoPrior(bpm: number) {
  const octaves = Math.log2(bpm / preferredBpm) / tempoPriorOctaves
  return Math.exp(-0.5 * octaves * octaves)
}

function coarsePeriods(onset: Float64Array, frameRate: number) {
  const minLag = Math.floor((frameRate * 60) / maxBpm)
  const maxLag = Math.ceil((frameRate * 60) / minBpm)
  const length = onset.length
  if (length <= maxLag * 4) return []
  const average = mean(onset)
  const centred = new Float64Array(length)
  for (let index = 0; index < length; index++) centred[index] = onset[index]! - average
  const weighted = new Float64Array(maxLag + 2)
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let sum = 0
    const end = length - lag
    for (let index = 0; index < end; index++) sum += centred[index]! * centred[index + lag]!
    weighted[lag] = (sum / end) * tempoPrior((60 * frameRate) / lag)
  }
  const peaks: number[] = []
  for (let lag = minLag; lag <= maxLag; lag++) {
    const value = weighted[lag]!
    if (value > 0 && value >= weighted[lag - 1]! && value > weighted[lag + 1]!) peaks.push(lag)
  }
  return peaks
    .toSorted((a, b) => weighted[b]! - weighted[a]!)
    .slice(0, tempoCandidates)
    .map((lag) => lag + parabolicOffset(weighted[lag - 1]!, weighted[lag]!, weighted[lag + 1]!))
}

// Perf: a fold reads every frame some hundred times per candidate tempo, and most frames hold no rise, so it reads only
// the frames above the mean, which hold almost all the onset mass.
function sparseOnsets(onset: Float64Array): SparseOnsets {
  const floor = mean(onset)
  let count = 0
  for (const value of onset) if (value > floor) count++
  const frames = new Float64Array(count)
  const values = new Float64Array(count)
  let at = 0
  for (let frame = 0; frame < onset.length; frame++) {
    if (onset[frame]! > floor) {
      frames[at] = frame
      values[at++] = onset[frame]!
    }
  }
  return { frames, values }
}

function foldOnsets(peaks: SparseOnsets, period: number, histogram: Float64Array) {
  const bins = Math.ceil(period)
  histogram.fill(0, 0, bins)
  for (let index = 0; index < peaks.frames.length; index++) {
    histogram[Math.floor(peaks.frames[index]! % period)]! += peaks.values[index]!
  }
  let bestScore = -1
  let bestBin = 0
  for (let bin = 0; bin < bins; bin++) {
    const score = histogram[(bin + bins - 1) % bins]! + histogram[bin]! + histogram[(bin + 1) % bins]!
    if (score > bestScore) {
      bestScore = score
      bestBin = bin
    }
  }
  const offset = parabolicOffset(
    histogram[(bestBin + bins - 1) % bins]!,
    histogram[bestBin]!,
    histogram[(bestBin + 1) % bins]!,
  )
  return { score: bestScore, phase: (bestBin + offset + period) % period }
}

function finePeriod(onset: Float64Array, frameRate: number, coarse: number) {
  const histogram = new Float64Array(Math.ceil((frameRate * 60) / minBpm) * 2 + 2)
  const coarseBpm = (60 * frameRate) / coarse
  let best = { bpm: coarseBpm, score: -1, phase: 0 }
  const peaks = sparseOnsets(onset)
  const search = (from: number, to: number, step: number) => {
    for (let bpm = from; bpm <= to; bpm += step) {
      if (bpm < minBpm || bpm > maxBpm) continue
      const folded = foldOnsets(peaks, (60 * frameRate) / bpm, histogram)
      if (folded.score > best.score) best = { bpm, ...folded }
    }
  }
  search(coarseBpm * 0.985, coarseBpm * 1.015, 0.05)
  const centre = best.bpm
  search(centre - 0.05, centre + 0.05, 0.005)
  return { period: (60 * frameRate) / best.bpm, phase: best.phase }
}

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)]! : 0
}

function fitLine(beats: GridBeat[]) {
  let sumIndex = 0
  let sumFrame = 0
  for (const beat of beats) {
    sumIndex += beat.index
    sumFrame += beat.frame
  }
  const meanIndex = sumIndex / beats.length
  const meanFrame = sumFrame / beats.length
  let covariance = 0
  let variance = 0
  for (const beat of beats) {
    covariance += (beat.index - meanIndex) * (beat.frame - meanFrame)
    variance += (beat.index - meanIndex) ** 2
  }
  const slope = covariance / variance
  return { slope, intercept: meanFrame - slope * meanIndex }
}

function fitGrid(onset: Float64Array, phase: number, period: number, windowFraction: number): GridFit | null {
  const radius = Math.max(1, period * windowFraction)
  const last = onset.length - 1
  const found: GridBeat[] = []
  for (let index = Math.ceil(-phase / period); phase + index * period <= last; index++) {
    const expected = phase + index * period
    const from = Math.max(0, Math.round(expected - radius))
    const to = Math.min(last, Math.round(expected + radius))
    let peak = from
    for (let frame = from + 1; frame <= to; frame++) if (onset[frame]! > onset[peak]!) peak = frame
    const strength = onset[peak]!
    if (strength <= 0) continue
    const offset = peak > 0 && peak < last ? parabolicOffset(onset[peak - 1]!, strength, onset[peak + 1]!) : 0
    found.push({ index, frame: peak + offset, strength })
  }
  const threshold = 0.3 * median(found.map((beat) => beat.strength))
  let beats = found.filter((beat) => beat.strength >= threshold)
  if (beats.length < 8) return null
  let line = fitLine(beats)
  for (let round = 0; round < 2; round++) {
    const residuals = beats.map((beat) => Math.abs(beat.frame - line.intercept - line.slope * beat.index))
    const limit = Math.max(1.5, 3 * 1.4826 * median(residuals))
    const kept = beats.filter((_, position) => residuals[position]! <= limit)
    if (kept.length < 8 || kept.length === beats.length) break
    beats = kept
    line = fitLine(beats)
  }
  return { ...line, beats }
}

function intercepts(times: { index: number; time: number }[], period: number) {
  let total = 0
  for (const beat of times) total += beat.time - beat.index * period
  const intercept = total / times.length
  let squares = 0
  for (const beat of times) squares += (beat.time - intercept - beat.index * period) ** 2
  return { intercept, rms: Math.sqrt(squares / times.length) }
}

function settleTempo(times: { index: number; time: number }[], fittedBpm: number) {
  const rounded = Math.round(fittedBpm * 100) / 100
  const roundedFit = intercepts(times, 60 / rounded)
  const integer = Math.round(fittedBpm)
  if (integer !== rounded && Math.abs(fittedBpm - integer) <= integerSnapBpm) {
    const integerFit = intercepts(times, 60 / integer)
    if (integerFit.rms <= roundedFit.rms + 0.0005) return { bpm: integer, ...integerFit }
  }
  return { bpm: rounded, ...roundedFit }
}

function downbeatPhase(fit: GridFit, low: Float64Array) {
  const sums = [0, 0, 0, 0]
  const counts = [0, 0, 0, 0]
  const last = low.length - 1
  for (const beat of fit.beats) {
    const expected = Math.round(fit.intercept + fit.slope * beat.index)
    let strongest = 0
    for (let frame = Math.max(0, expected - 2); frame <= Math.min(last, expected + 2); frame++) {
      strongest = Math.max(strongest, low[frame]!)
    }
    const phase = ((beat.index % 4) + 4) % 4
    sums[phase]! += strongest
    counts[phase]! += 1
  }
  const means = sums.map((sum, phase) => (counts[phase]! > 0 ? sum / counts[phase]! : 0))
  const ranked = means.toSorted((a, b) => b - a)
  const firstPhase = (((fit.beats[0]?.index ?? 0) % 4) + 4) % 4
  if (ranked[0]! < ranked[1]! * 1.05) return firstPhase
  return means.indexOf(ranked[0]!)
}

const clampUnit = (value: number) => Math.max(0, Math.min(1, value))

function gridConfidence(fit: GridFit, onset: Float64Array, frameSeconds: number) {
  let strength = 0
  let squares = 0
  for (const beat of fit.beats) {
    strength += beat.strength
    squares += (beat.frame - fit.intercept - fit.slope * beat.index) ** 2
  }
  const contrast = strength / fit.beats.length / (mean(onset) + Number.MIN_VALUE)
  const rmsSeconds = Math.sqrt(squares / fit.beats.length) * frameSeconds
  const span = fit.beats.at(-1)!.index - fit.beats[0]!.index + 1
  const coverage = fit.beats.length / span
  return clampUnit((contrast - 3) / 7) * clampUnit(1 - rmsSeconds / 0.02) * (0.5 + 0.5 * coverage)
}

function lockGrid(onset: Float64Array, frameRate: number, coarse: number) {
  const fine = finePeriod(onset, frameRate, coarse)
  const loose = fitGrid(onset, fine.phase, fine.period, 0.1)
  const fit = loose && fitGrid(onset, loose.intercept, loose.slope, 0.05)
  return fit ? { fit, confidence: gridConfidence(fit, onset, 1 / frameRate) } : null
}

// Spec: a machine-timed track also fits a tight grid at tempos related to its own by small ratios (4/5, 4/3), on its
// sixteenths, so the strongest periodicity is kept unless its grid doesn't hold, which a dense hard-techno pattern
// can cause, and only then the next.
function strongestGrid(onset: Float64Array, frameRate: number) {
  for (const coarse of coarsePeriods(onset, frameRate)) {
    const candidate = lockGrid(onset, frameRate, coarse)
    if (candidate && candidate.confidence >= minConfidence) return { ...candidate, loose: false }
  }
  const pulse = loosePulse(onset, frameRate)
  const locked = pulse && lockGrid(onset, frameRate, (60 * frameRate) / pulse.bpm)
  return locked ? { fit: locked.fit, confidence: looseConfidence * pulse.strength, loose: true } : null
}

function windowRise(values: Float64Array, at: number, reach: number) {
  let floor = Infinity
  for (let index = Math.max(0, at - reach); index <= Math.min(values.length - 1, at); index++) {
    floor = Math.min(floor, values[index]!)
  }
  let peak = 0
  for (let index = Math.max(0, at); index <= Math.min(values.length - 1, at + reach); index++) {
    peak = Math.max(peak, values[index]!)
  }
  return Math.max(0, peak - floor)
}

// Spec: a grid can lock to an offbeat hat or bass stab as tightly as to the kick, half a beat away. The kick is where
// the low band rises most: an offbeat bass rises less, and a rumbling kick's tail fills the offbeat without rising.
function onKick(fit: GridFit, onsets: Onsets): GridFit {
  const reach = Math.max(1, Math.round(fit.slope * kickReach))
  let on = 0
  let off = 0
  for (const beat of fit.beats) {
    const at = Math.round(fit.intercept + fit.slope * beat.index)
    const half = Math.round(fit.intercept + fit.slope * (beat.index + 0.5))
    on += windowRise(onsets.lowEnergy, at, reach)
    off += windowRise(onsets.lowEnergy, half, reach)
  }
  if (off <= offbeatKickRatio * on) return fit
  const shifted = fit.intercept + fit.slope / 2
  const beats = fit.beats.map((beat) => ({ ...beat, frame: beat.frame + fit.slope / 2 }))
  return fitGrid(onsets.strength, shifted, fit.slope, 0.05) ?? { ...fit, intercept: shifted, beats }
}

/**
 * Finds a track's tempo, first downbeat and how sure it is, for four-to-the-floor dance music: the tempo folds into
 * 70–180 BPM, leaning to 100–150 when a half or double fits as well. Returns `null` for silence, a track under 8
 * seconds or one with no clear pulse. Pure and synchronous, so it runs in a worker as well as on the page.
 */
function analyzeBeats(track: TrackShape): BeatGrid | null {
  const { sampleRate, length, numberOfChannels } = track
  if (!(sampleRate > 0) || numberOfChannels < 1 || length < sampleRate * minTrackSeconds) return null
  const hop = Math.max(1, Math.round((hopAt44k * sampleRate) / 44_100))
  const frameRate = sampleRate / hop
  const bands = frameBands(track, hop)
  if (bands.peak < silencePeak) return null
  const onsets = onsetStrength(bands, frameRate)
  const best = strongestGrid(onsets.strength, frameRate)
  if (!best) return null
  const fit = onKick(best.fit, onsets)
  const toSeconds = (frame: number) => (frame + frameOnsetOffset) / frameRate
  const times = fit.beats.map((beat) => ({ index: beat.index, time: toSeconds(beat.frame) }))
  const tempo = settleTempo(times, (60 * frameRate) / fit.slope)
  const period = 60 / tempo.bpm
  const bar = period * 4
  const downbeat = tempo.intercept + downbeatPhase(fit, onsets.low) * period
  const firstBeat = Math.max(0, downbeat - Math.floor(downbeat / bar) * bar)
  return {
    bpm: tempo.bpm,
    firstBeat: Math.round((firstBeat >= bar - 0.0005 ? 0 : firstBeat) * 10_000) / 10_000,
    confidence: Math.round(best.confidence * 1000) / 1000,
    loose: best.loose,
  }
}

export { analyzeBeats }
export type { BeatGrid, TrackShape }
