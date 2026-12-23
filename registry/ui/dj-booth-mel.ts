/** Work done a few milliseconds at a time: it stops at each `yield`, so its worker can answer what else it is asked. */
type Slices<T> = Generator<undefined, T, undefined>

/** The sample rate the voice model hears at. */
const melRate = 32000
/** Mel bands per column. */
const melBands = 128
/** Samples between mel columns: 10 ms at 32 kHz. */
const melHop = 320

const fftSize = 1024
const half = fftSize / 2
const windowSize = 800
const windowStart = (fftSize - windowSize) / 2
const preEmphasis = 0.97
const topHz = 15000
const resampleReach = 8
const kaiserBeta = 7
const passShare = 0.94
const sliceSamples = 65_536

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

function besselI0(value: number) {
  let sum = 1
  let term = 1
  for (let step = 1; step < 30; step++) {
    term *= (value / (2 * step)) ** 2
    sum += term
  }
  return sum
}

/**
 * Resamples a mono signal to 32 kHz with a polyphase Kaiser-windowed sinc, `resampleReach` input samples either side
 * of each output (stretched when it shrinks the rate), its cutoff just under the lower Nyquist.
 */
function* resampleToMel(samples: Float32Array, sampleRate: number): Slices<Float32Array> {
  if (sampleRate === melRate) return samples
  const common = gcd(melRate, Math.round(sampleRate))
  const up = melRate / common
  const down = Math.round(sampleRate) / common
  const ratio = up / down
  const cutoff = Math.min(1, ratio) * passShare
  const reach = Math.ceil(resampleReach / Math.min(1, ratio))
  const taps = reach * 2
  const table = new Float64Array(up * taps)
  const norm = besselI0(kaiserBeta)
  for (let phase = 0; phase < up; phase++) {
    const offset = phase / up
    let sum = 0
    for (let tap = 0; tap < taps; tap++) {
      const distance = tap - reach + 1 - offset
      const x = distance * cutoff
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
      const edge = distance / reach
      const window = Math.abs(edge) >= 1 ? 0 : besselI0(kaiserBeta * Math.sqrt(1 - edge * edge)) / norm
      table[phase * taps + tap] = sinc * window
      sum += sinc * window
    }
    for (let tap = 0; tap < taps; tap++) table[phase * taps + tap]! /= sum
  }
  const length = Math.floor((samples.length * up) / down)
  const out = new Float32Array(length)
  const last = samples.length - 1
  let base = 0
  let phase = 0
  for (let index = 0; index < length; index++) {
    const row = phase * taps
    const first = base - reach + 1
    phase += down
    while (phase >= up) {
      phase -= up
      base += 1
    }
    let sum = 0
    if (first >= 0 && first + taps - 1 <= last) {
      for (let tap = 0; tap < taps; tap++) sum += samples[first + tap]! * table[row + tap]!
    } else {
      for (let tap = 0; tap < taps; tap++) {
        const at = first + tap
        if (at >= 0 && at <= last) sum += samples[at]! * table[row + tap]!
      }
    }
    out[index] = sum
    if (index % sliceSamples === 0) yield
  }
  return out
}

const melOf = (hz: number) => 1127 * Math.log(1 + hz / 700)

// Spec: Kaldi's mel bank (torchaudio's `get_mel_banks(128, 1024, 32000, 0, 15000)`), as EfficientAT reads it: 128
// triangles evenly spaced in mel between 0 Hz and 15 kHz over the 512 FFT bins below Nyquist.
function melBank() {
  const low = melOf(0)
  const step = (melOf(topHz) - low) / (melBands + 1)
  const binHz = melRate / fftSize
  const binMels = Array.from({ length: half }, (_, bin) => melOf(bin * binHz))
  return Array.from({ length: melBands }, (_, band) => {
    const left = low + band * step
    const centre = left + step
    const right = centre + step
    const weights: number[] = []
    let first = -1
    binMels.forEach((mel, bin) => {
      const weight = Math.max(0, Math.min((mel - left) / (centre - left), (right - mel) / (right - centre)))
      if (weight <= 0) return
      if (first < 0) first = bin
      weights[bin - first] = weight
    })
    return { first: Math.max(0, first), weights }
  })
}

function flatBank() {
  const bands = melBank()
  const starts = new Int32Array(melBands + 1)
  bands.forEach((band, index) => {
    starts[index + 1] = starts[index]! + band.weights.length
  })
  const weights = new Float64Array(starts[melBands]!)
  bands.forEach((band, index) => {
    weights.set(band.weights, starts[index])
  })
  return { firsts: Int32Array.from(bands, (band) => band.first), starts, weights }
}

function createTables() {
  const window = new Float64Array(windowSize)
  for (let index = 0; index < windowSize; index++) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (windowSize - 1))
  }
  const cos = new Float64Array(half)
  const sin = new Float64Array(half)
  for (let index = 0; index < half; index++) {
    cos[index] = Math.cos((2 * Math.PI * index) / fftSize)
    sin[index] = -Math.sin((2 * Math.PI * index) / fftSize)
  }
  const reversed = new Uint32Array(half)
  for (let index = 0; index < half; index++) {
    let bits = 0
    for (let bit = 0; bit < 9; bit++) bits |= ((index >> bit) & 1) << (8 - bit)
    reversed[index] = bits
  }
  return { window, cos, sin, reversed, ...flatBank() }
}

let tables: ReturnType<typeof createTables> | null = null

/** How many log-mel columns a 32 kHz signal of `length` samples has. */
const melColumnsOf = (length: number) => 1 + Math.floor(length / melHop)

function emphasisedMirroredAt(signal: Float32Array, index: number) {
  const last = signal.length - 1
  const at = index < 0 ? -index : index > last ? 2 * last - index : index
  if (at < 0 || at > last) return 0
  return at === 0 ? signal[0]! : signal[at]! - preEmphasis * signal[at - 1]!
}

/**
 * EfficientAT's log-mel of a 32 kHz mono signal, columns `from` to `to`, one after another (column `t`, band `b` at
 * `(t - from) * melBands + b`): pre-emphasis, a reflect-padded 1024-point real FFT every 10 ms under an 800-sample
 * Hann window, 128 Kaldi mel bands, then `(ln(x + 1e-5) + 4.5) / 5`.
 */
function logMel(signal: Float32Array, from: number, to: number): Float32Array {
  tables ??= createTables()
  const { window, cos, sin, reversed, firsts, starts, weights } = tables
  const frame = new Float64Array(fftSize)
  const real = new Float64Array(half)
  const imag = new Float64Array(half)
  const power = new Float64Array(half + 1)
  const mel = new Float32Array(melBands * (to - from))
  for (let column = from; column < to; column++) {
    const start = column * melHop - half + windowStart
    // Perf: the 1024 real samples go in as 512 complex ones and the spectrum is split apart after, half the butterflies.
    if (start > 0 && start + windowSize <= signal.length) {
      for (let index = 0; index < windowSize; index++) {
        const at = start + index
        frame[windowStart + index] = (signal[at]! - preEmphasis * signal[at - 1]!) * window[index]!
      }
    } else {
      for (let index = 0; index < windowSize; index++) {
        frame[windowStart + index] = emphasisedMirroredAt(signal, start + index) * window[index]!
      }
    }
    for (let index = 0; index < half; index++) {
      const pair = reversed[index]! * 2
      real[index] = frame[pair]!
      imag[index] = frame[pair + 1]!
    }
    for (let size = 2; size <= half; size <<= 1) {
      const span = size >> 1
      const stride = fftSize / size
      for (let at = 0; at < half; at += size) {
        for (let k = 0; k < span; k++) {
          const c = cos[k * stride]!
          const s = sin[k * stride]!
          const p = at + k
          const q = p + span
          const tr = real[q]! * c - imag[q]! * s
          const ti = real[q]! * s + imag[q]! * c
          real[q] = real[p]! - tr
          imag[q] = imag[p]! - ti
          real[p] = real[p]! + tr
          imag[p] = imag[p]! + ti
        }
      }
    }
    for (let k = 0; k <= half; k++) {
      const k1 = k % half
      const k2 = (half - k) % half
      const evenR = (real[k1]! + real[k2]!) / 2
      const evenI = (imag[k1]! - imag[k2]!) / 2
      const oddR = (imag[k1]! + imag[k2]!) / 2
      const oddI = -(real[k1]! - real[k2]!) / 2
      const c = k < half ? cos[k]! : -1
      const s = k < half ? sin[k]! : 0
      const r = evenR + oddR * c - oddI * s
      const i = evenI + oddR * s + oddI * c
      power[k] = r * r + i * i
    }
    for (let band = 0; band < melBands; band++) {
      const first = firsts[band]!
      let sum = 0
      for (let at = starts[band]!; at < starts[band + 1]!; at++)
        sum += weights[at]! * power[first + at - starts[band]!]!
      mel[(column - from) * melBands + band] = (Math.log(sum + 1e-5) + 4.5) / 5
    }
  }
  return mel
}

export { logMel, melBands, melColumnsOf, melHop, melRate, resampleToMel }
export type { Slices }
