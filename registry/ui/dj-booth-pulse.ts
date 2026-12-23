/** A steady pulse too loose for a tight grid: its tempo and how clearly it stands out, from 0 to 1. */
type LoosePulse = { bpm: number; strength: number }

type Spectrum = { at: (bpm: number) => number; floor: number }

const blockFrames = 8
const fromBpm = 70
const toBpm = 180
const scanStep = 0.1
const peakCount = 8
const harmonics = [2, 3, 4, 5, 6, 7, 8]
const harmonicReach = 0.004
const minProminence = 4
const minComb = 20
const fullProminence = 12

function centred(onset: Float64Array) {
  const count = Math.floor(onset.length / blockFrames)
  const envelope = new Float64Array(count)
  let total = 0
  for (let block = 0; block < count; block++) {
    let sum = 0
    for (let frame = block * blockFrames; frame < (block + 1) * blockFrames; frame++) sum += onset[frame]!
    envelope[block] = sum
    total += sum
  }
  const average = count > 0 ? total / count : 0
  for (let block = 0; block < count; block++) envelope[block]! -= average
  return envelope
}

// Perf: one rotating phasor per tempo instead of a cosine and sine per frame, on blocks of eight onset frames.
function magnitude(envelope: Float64Array, bpm: number, blockRate: number) {
  const step = (2 * Math.PI * bpm) / 60 / blockRate
  const stepCos = Math.cos(step)
  const stepSin = Math.sin(step)
  let cos = 1
  let sin = 0
  let real = 0
  let imaginary = 0
  for (const value of envelope) {
    real += value * cos
    imaginary += value * sin
    const next = cos * stepCos - sin * stepSin
    sin = sin * stepCos + cos * stepSin
    cos = next
  }
  return Math.hypot(real, imaginary)
}

function spectrumOf(onset: Float64Array, frameRate: number): Spectrum & { bpms: number[]; values: number[] } {
  const envelope = centred(onset)
  const blockRate = frameRate / blockFrames
  const bpms: number[] = []
  const values: number[] = []
  for (let bpm = fromBpm; bpm <= toBpm; bpm += scanStep) {
    bpms.push(bpm)
    values.push(magnitude(envelope, bpm, blockRate))
  }
  const sorted = values.toSorted((a, b) => a - b)
  const floor = sorted[sorted.length >> 1]! + Number.MIN_VALUE
  const at = (bpm: number) => {
    let best = 0
    for (let shift = -2; shift <= 2; shift++) {
      best = Math.max(best, magnitude(envelope, bpm * (1 + (shift * harmonicReach) / 2), blockRate))
    }
    return best / floor
  }
  return { at, floor, bpms, values }
}

// Spec: a band's pattern repeats every bar, so its onsets pulse at every multiple of a quarter of the beat that the bar
// holds, and the beat is the tempo whose bar harmonics (half the beat up to twice it) together stand out most. A
// four-on-the-floor kick pulses at the beat alone, which this also finds.
function combOf(spectrum: Spectrum, bpm: number) {
  let total = 0
  for (const harmonic of harmonics) total += spectrum.at((harmonic * bpm) / 4)
  return total
}

/**
 * Finds a steady pulse in an onset envelope (frames at `frameRate`) whose beats are too loose for a tight grid, like a
 * band's: the tempo (70–180 BPM) where the onsets' spectrum and its bar harmonics stand out over the rest, or `null`
 * when nothing stands out, as in noise or a drone.
 */
function loosePulse(onset: Float64Array, frameRate: number): LoosePulse | null {
  if (onset.length < blockFrames * 64) return null
  const spectrum = spectrumOf(onset, frameRate)
  const { bpms, values } = spectrum
  const peaks: number[] = []
  for (let index = 1; index < values.length - 1; index++) {
    if (values[index]! >= values[index - 1]! && values[index]! > values[index + 1]!) peaks.push(index)
  }
  let best: { bpm: number; prominence: number; comb: number } | null = null
  for (const index of peaks.toSorted((a, b) => values[b]! - values[a]!).slice(0, peakCount)) {
    const bpm = bpms[index]!
    const comb = combOf(spectrum, bpm)
    if (!best || comb > best.comb) best = { bpm, prominence: values[index]! / spectrum.floor, comb }
  }
  if (!best || best.prominence < minProminence || best.comb < minComb) return null
  const strength = Math.max(0, Math.min(1, (best.prominence - minProminence) / (fullProminence - minProminence)))
  return { bpm: best.bpm, strength }
}

export { loosePulse }
export type { LoosePulse }
