/** A second-order filter's coefficients: b0, b1, b2, a1, a2. */
type Biquad = readonly [number, number, number, number, number]

const bassShelf = 3180e-6
const midTurnover = 318e-6
const trebleRolloff = 75e-6
// Spec: a cutting lathe stops its treble boost near 50 kHz, which also keeps the curve's inverse stable.
const latheLimit = 3.18e-6

type Pair = readonly [number, number, number]

function factors(sampleRate: number, first: number, second: number): Pair {
  const one = 2 * sampleRate * first
  const two = 2 * sampleRate * second
  return [(1 + one) * (1 + two), (1 + one) * (1 - two) + (1 - one) * (1 + two), (1 - one) * (1 - two)]
}

const ratio = (top: Pair, bottom: Pair): Biquad => [
  top[0] / bottom[0],
  top[1] / bottom[0],
  top[2] / bottom[0],
  bottom[1] / bottom[0],
  bottom[2] / bottom[0],
]

/** The RIAA curves at `sampleRate`: `playback`, a phono stage's, and `cutting`, its exact inverse, a lathe's. */
function riaa(sampleRate: number): { playback: Biquad; cutting: Biquad } {
  const zeros = factors(sampleRate, midTurnover, latheLimit)
  const poles = factors(sampleRate, bassShelf, trebleRolloff)
  return { playback: ratio(zeros, poles), cutting: ratio(poles, zeros) }
}

const settleFrames = 1024

/**
 * `length` frames of a groove from `from`, as a lathe cuts them from `samples`; past the ends of the recording the
 * groove is silent.
 */
function cutGroove(samples: Float32Array, from: number, length: number, [b0, b1, b2, a1, a2]: Biquad) {
  const groove = new Float32Array(length)
  let one = 0
  let two = 0
  for (let index = -settleFrames; index < length; index += 1) {
    const sample = samples[from + index] ?? 0
    const cut = b0 * sample + one
    one = b1 * sample - a1 * cut + two
    two = b2 * sample - a2 * cut
    if (index >= 0) groove[index] = cut
  }
  return groove
}

export { cutGroove, riaa }
export type { Biquad }
