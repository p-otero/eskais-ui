/** A key estimate: its name ("A minor"), its Camelot code ("8A") and how sure it is, from 0 to 1. */
type TrackKey = { name: string; camelot: string; confidence: number }

type KeySignal = { samples: Float32Array; sampleRate: number }

type Band = { minHz: number; maxHz: number; peaks: boolean }

const fftSize = 2048
const harmonyBand: Band = { minHz: 125, maxHz: 2000, peaks: true }
const bassBand: Band = { minHz: 30, maxHz: 150, peaks: false }
const bassWeight = 0.5
const overtones = [3, 5, 6]
const overtoneShare = 0.5
const peakNeighbourhood = 8
const peakContrast = 2
const minKeyConfidence = 0.35
const minTriadShare = 0.2
const majorSteps = [0, 2, 4, 5, 7, 9, 11]
const pitchNames = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
// Spec: Krumhansl–Kessler key profiles, from C.
const majorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const minorProfile = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

const clampUnit = (value: number) => Math.max(0, Math.min(1, value))
const round2 = (value: number) => Math.round(value * 100) / 100

/** The bit-reversal and twiddle tables of a radix-2 FFT of `size` points, a power of two. */
function fftTables(size: number) {
  const bits = Math.log2(size)
  const reverse = new Uint32Array(size)
  for (let index = 0; index < size; index++) {
    let reversed = 0
    for (let bit = 0; bit < bits; bit++) reversed |= ((index >> bit) & 1) << (bits - 1 - bit)
    reverse[index] = reversed
  }
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let index = 0; index < size / 2; index++) {
    cos[index] = Math.cos((2 * Math.PI * index) / size)
    sin[index] = -Math.sin((2 * Math.PI * index) / size)
  }
  return { reverse, cos, sin }
}

/** An in-place radix-2 FFT of `re` and `im`, with the tables of their length. */
function fft(re: Float64Array, im: Float64Array, tables: ReturnType<typeof fftTables>) {
  const size = re.length
  for (let index = 0; index < size; index++) {
    const target = tables.reverse[index]!
    if (target > index) {
      const r = re[index]!
      re[index] = re[target]!
      re[target] = r
      const i = im[index]!
      im[index] = im[target]!
      im[target] = i
    }
  }
  for (let span = 2; span <= size; span *= 2) {
    const half = span / 2
    const stride = size / span
    for (let start = 0; start < size; start += span) {
      for (let offset = 0; offset < half; offset++) {
        const wr = tables.cos[offset * stride]!
        const wi = tables.sin[offset * stride]!
        const a = start + offset
        const b = a + half
        const tr = wr * re[b]! - wi * im[b]!
        const ti = wr * im[b]! + wi * re[b]!
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a]! += tr
        im[a]! += ti
      }
    }
  }
}

function isOvertone(magnitudes: Float64Array, bin: number, value: number) {
  for (const harmonic of overtones) {
    const centre = Math.round(bin / harmonic)
    if (centre < 2) continue
    let peak = 0
    for (let near = centre - 1; near <= centre + 1; near++) peak = Math.max(peak, magnitudes[near]!)
    if (peak >= overtoneShare * value && peak >= magnitudes[centre - 2]! && peak >= magnitudes[centre + 2]!) return true
  }
  return false
}

function addPeaks(magnitudes: Float64Array, from: number, to: number, pitchOf: Int8Array, chroma: Float64Array) {
  for (let bin = from; bin <= to; bin++) {
    const value = magnitudes[bin]!
    if (value <= magnitudes[bin - 1]! || value < magnitudes[bin + 1]!) continue
    let sum = 0
    for (let near = bin - peakNeighbourhood; near <= bin + peakNeighbourhood; near++) sum += magnitudes[near]!
    if (value * (2 * peakNeighbourhood + 1) < peakContrast * sum) continue
    if (isOvertone(magnitudes, bin, value)) continue
    chroma[pitchOf[bin]!]! += value
  }
}

function readChroma({ samples, sampleRate }: KeySignal, { minHz, maxHz, peaks }: Band) {
  const chroma = new Float64Array(12)
  const half = fftSize / 2
  const binHz = sampleRate / fftSize
  const from = Math.max(peakNeighbourhood + 1, Math.ceil(minHz / binHz))
  const to = Math.min(half - peakNeighbourhood - 2, Math.floor(Math.min(maxHz, sampleRate * 0.45) / binHz))
  if (to <= from) return chroma
  const pitchOf = new Int8Array(half)
  for (let bin = 1; bin < half; bin++) {
    const midi = Math.round(69 + 12 * Math.log2((bin * binHz) / 440))
    pitchOf[bin] = ((midi % 12) + 12) % 12
  }
  const window = Float64Array.from(
    { length: fftSize },
    (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / fftSize),
  )
  const tables = fftTables(fftSize)
  const re = new Float64Array(fftSize)
  const im = new Float64Array(fftSize)
  const first = new Float64Array(half)
  const second = new Float64Array(half)
  for (let start = 0; start + 2 * fftSize <= samples.length; start += 2 * fftSize) {
    for (let index = 0; index < fftSize; index++) {
      re[index] = samples[start + index]! * window[index]!
      im[index] = samples[start + fftSize + index]! * window[index]!
    }
    fft(re, im, tables)
    for (let bin = 1; bin < half; bin++) {
      const mirror = fftSize - bin
      const ar = re[bin]! + re[mirror]!
      const ai = im[bin]! - im[mirror]!
      const br = im[bin]! + im[mirror]!
      const bi = re[mirror]! - re[bin]!
      first[bin] = Math.sqrt(ar * ar + ai * ai)
      second[bin] = Math.sqrt(br * br + bi * bi)
    }
    if (peaks) {
      addPeaks(first, from, to, pitchOf, chroma)
      addPeaks(second, from, to, pitchOf, chroma)
    } else {
      for (let bin = from; bin <= to; bin++) chroma[pitchOf[bin]!]! += first[bin]! ** 2 + second[bin]! ** 2
    }
  }
  return chroma
}

function correlation(chroma: Float64Array, profile: number[], tonic: number) {
  let chromaMean = 0
  let profileMean = 0
  for (let pitch = 0; pitch < 12; pitch++) {
    chromaMean += chroma[pitch]! / 12
    profileMean += profile[pitch]! / 12
  }
  let product = 0
  let chromaSquares = 0
  let profileSquares = 0
  for (let pitch = 0; pitch < 12; pitch++) {
    const x = chroma[(pitch + tonic) % 12]! - chromaMean
    const y = profile[pitch]! - profileMean
    product += x * y
    chromaSquares += x * x
    profileSquares += y * y
  }
  return chromaSquares > 0 ? product / Math.sqrt(chromaSquares * profileSquares) : 0
}

// Spec: a key's Camelot number is its set of seven notes, so the scale is chosen first, as the major scale whose notes
// hold the most energy; only then is it read as that major or its relative minor, which share every note.
function scaleOf(chroma: Float64Array) {
  let best = { inside: -1, tonic: 0 }
  for (let tonic = 0; tonic < 12; tonic++) {
    const inside = majorSteps.reduce((sum, step) => sum + chroma[(tonic + step) % 12]!, 0)
    if (inside > best.inside) best = { inside, tonic }
  }
  return best.tonic
}

function camelot(tonic: number, minor: boolean) {
  const major = minor ? (tonic + 3) % 12 : tonic
  return `${String(((((major * 7) % 12) + 7) % 12) + 1)}${minor ? "A" : "B"}`
}

/**
 * Estimates a track's key from its harmony (about 150 Hz–2.5 kHz) and bass (under 150 Hz): the seven-note scale holding
 * most of their chroma gives the Camelot number, the Krumhansl–Kessler profiles tell major from relative minor. Returns
 * `null` when no major or minor triad stands out in the harmony (drums, noise, a single drone).
 */
function estimateKey(harmony: KeySignal, bass?: KeySignal): TrackKey | null {
  const upper = readChroma(harmony, harmonyBand)
  const chroma = Float64Array.from(upper)
  const lower = bass ? readChroma(bass, bassBand) : new Float64Array(12)
  let total = 0
  let bassTotal = 0
  for (let pitch = 0; pitch < 12; pitch++) {
    total += upper[pitch]!
    bassTotal += lower[pitch]!
  }
  if (bassTotal > 0)
    for (let pitch = 0; pitch < 12; pitch++) chroma[pitch]! += (bassWeight * total * lower[pitch]!) / bassTotal
  if (total <= 0) return null
  const mean = total / 12
  let variance = 0
  for (const value of upper) variance += (value - mean) ** 2 / 12
  const spread = Math.sqrt(variance) / mean
  const scale = scaleOf(chroma)
  const major = { score: correlation(chroma, majorProfile, scale), tonic: scale, minor: false }
  const relative = (scale + 9) % 12
  const minor = { score: correlation(chroma, minorProfile, relative), tonic: relative, minor: true }
  const best = minor.score > major.score ? minor : major
  const peak = Math.max(...upper)
  const triad = [0, best.minor ? 3 : 4, 7].map((interval) => upper[(best.tonic + interval) % 12]!)
  if (Math.min(...triad) < minTriadShare * peak) return null
  const confidence = clampUnit((best.score - 0.4) / 0.4) * clampUnit(spread / 0.6)
  if (confidence < minKeyConfidence) return null
  return {
    name: `${pitchNames[best.tonic]!} ${best.minor ? "minor" : "major"}`,
    camelot: camelot(best.tonic, best.minor),
    confidence: round2(confidence),
  }
}

export { estimateKey, fft, fftTables }
export type { TrackKey }
