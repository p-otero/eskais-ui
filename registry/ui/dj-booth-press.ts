import type { Sound } from "@/components/ui/dj-booth-voices"

/** A stereo bus being pressed: two channels of samples at `rate`. */
type Bus = { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; rate: number }

const createBus = (length: number, rate: number): Bus => ({
  left: new Float32Array(length),
  right: new Float32Array(length),
  rate,
})

const cutFadeSeconds = 0.004

/**
 * Adds a sound from the sheet to `bus` at `at` seconds, `gain` times as loud; `until` cuts it short with a 4 ms fade,
 * as a closed hat chokes an open one.
 */
function addSound(bus: Bus, sheet: Bus, sound: Sound, at: number, gain = 1, until = Number.POSITIVE_INFINITY) {
  const start = Math.round(at * bus.rate)
  const cut = Math.min(sound.length, Math.round((until - at) * bus.rate))
  const fade = Math.round(cutFadeSeconds * bus.rate)
  const end = Math.min(cut, bus.left.length - start)
  for (let index = 0; index < end; index++) {
    const level = cut < sound.length && index > cut - fade ? (gain * (cut - index)) / fade : gain
    bus.left[start + index]! += sheet.left[sound.from + index]! * level
    bus.right[start + index]! += sheet.right[sound.from + index]! * level
  }
}

/** Mixes `from` into `into`, `gain` times as loud. */
function mixInto(into: Bus, from: Bus, gain = 1) {
  for (let index = 0; index < into.left.length; index++) {
    into.left[index]! += from.left[index]! * gain
    into.right[index]! += from.right[index]! * gain
  }
}

/** Ducks `bus` by `depth` (0.5 is -6 dB) on every kick, recovering over `recovery` seconds, as a sidechain does. */
function duck(bus: Bus, kicks: readonly number[], depth: number, recovery: number) {
  const pull = Math.round(0.003 * bus.rate)
  for (const kick of kicks) {
    const start = Math.round(kick * bus.rate)
    const length = Math.min(bus.left.length - start, Math.round(recovery * 3 * bus.rate))
    for (let index = 0; index < length; index++) {
      const into = Math.min(1, index / pull)
      const gain = 1 - depth * into * Math.exp(-index / (recovery * bus.rate))
      bus.left[start + index]! *= gain
      bus.right[start + index]! *= gain
    }
  }
}

const onePole = (cutoff: number, rate: number) => 1 - Math.exp((-2 * Math.PI * cutoff) / rate)

/**
 * A ping-pong echo of `send` (summed to mono): repeats alternate left and right every `delay` seconds, each `feedback`
 * as loud, with the lows under 300 Hz and the highs over 5 kHz taken out inside the loop, as on a tape or analogue
 * echo, so it stays out of the kick and darkens as it fades.
 */
function pingPong(send: Bus, delay: number, feedback: number): Bus {
  const out = createBus(send.left.length, send.rate)
  const gap = Math.round(delay * send.rate)
  const low = onePole(300, send.rate)
  const high = onePole(5000, send.rate)
  const state = { leftLow: 0, leftHigh: 0, rightLow: 0, rightHigh: 0 }
  for (let index = gap; index < out.left.length; index++) {
    const back = index - gap
    const input = (send.left[back]! + send.right[back]!) / 2
    const left = feedback * (input + out.right[back]!)
    state.leftHigh += high * (left - state.leftHigh)
    state.leftLow += low * (state.leftHigh - state.leftLow)
    out.left[index] = state.leftHigh - state.leftLow
    const right = feedback * out.left[back]!
    state.rightHigh += high * (right - state.rightHigh)
    state.rightLow += low * (state.rightHigh - state.rightLow)
    out.right[index] = state.rightHigh - state.rightLow
  }
  return out
}

const roomCombs = [
  [0.0253, 0.0297, 0.0341],
  [0.0264, 0.0311, 0.0356],
] as const

/**
 * A small stereo room for `send` (summed to mono): three damped combs per side at different lengths, so the sides
 * decorrelate, with the lows under 400 Hz taken out.
 */
function room(send: Bus, feedback = 0.55): Bus {
  const out = createBus(send.left.length, send.rate)
  const damp = onePole(4500, send.rate)
  const low = onePole(400, send.rate)
  for (const [side, lengths] of roomCombs.entries()) {
    const channel = side === 0 ? out.left : out.right
    for (const seconds of lengths) {
      const gap = Math.round(seconds * send.rate)
      const line = new Float32Array(send.left.length)
      let damped = 0
      for (let index = gap; index < line.length; index++) {
        const back = index - gap
        damped += damp * (line[back]! - damped)
        line[index] = (send.left[back]! + send.right[back]!) / 2 + feedback * damped
        channel[index]! += line[index]! / lengths.length
      }
    }
    let lows = 0
    for (let index = 0; index < channel.length; index++) {
      lows += low * (channel[index]! - lows)
      channel[index]! -= lows
    }
  }
  return out
}

function peakOf(bus: Bus) {
  let peak = 0
  for (let index = 0; index < bus.left.length; index++)
    peak = Math.max(peak, Math.abs(bus.left[index]!), Math.abs(bus.right[index]!))
  return peak
}

/** Scales `bus` so its highest sample is at `peak` (0 to 1 full scale). */
function normalize(bus: Bus, peak: number) {
  const highest = peakOf(bus)
  if (highest === 0) return
  const gain = peak / highest
  for (const channel of [bus.left, bus.right])
    for (let index = 0; index < channel.length; index++) channel[index]! *= gain
}

/**
 * Bus compression: a stereo-linked RMS detector, `ratio` above `threshold` dBFS, `attack` and `release` in seconds.
 * Gently, as glue: one or two dB on the loudest hits.
 */
function compress(bus: Bus, { threshold = -16, ratio = 2, attack = 0.025, release = 0.15 } = {}) {
  const rise = Math.exp(-1 / (attack * bus.rate))
  const fall = Math.exp(-1 / (release * bus.rate))
  const window = Math.exp(-1 / (0.01 * bus.rate))
  let power = 0
  let reduction = 0
  for (let index = 0; index < bus.left.length; index++) {
    const left = bus.left[index]!
    const right = bus.right[index]!
    power = window * power + (1 - window) * ((left * left + right * right) / 2)
    const level = 10 * Math.log10(power + 1e-12)
    const target = level > threshold ? (level - threshold) * (1 - 1 / ratio) : 0
    reduction = target > reduction ? rise * reduction + (1 - rise) * target : fall * reduction + (1 - fall) * target
    const gain = 10 ** (-reduction / 20)
    bus.left[index] = left * gain
    bus.right[index] = right * gain
  }
}

const clipKnee = 0.6

const softClip = (sample: number) => {
  const size = Math.abs(sample)
  if (size <= clipKnee) return sample
  return Math.sign(sample) * (clipKnee + (1 - clipKnee) * Math.tanh((size - clipKnee) / (1 - clipKnee)))
}

/**
 * Soft-clips `bus` after `drive` dB of gain, at twice the sample rate (midpoints interpolated, then a half-band
 * average back down), so the clipped edges fold back less.
 */
function clip(bus: Bus, drive: number) {
  const gain = 10 ** (drive / 20)
  for (const channel of [bus.left, bus.right]) {
    let previous = 0
    let previousClipped = 0
    let previousMiddle = 0
    for (let index = 0; index < channel.length; index++) {
      const sample = channel[index]! * gain
      const middle = softClip((previous + sample) / 2)
      if (index > 0) channel[index - 1] = (previousMiddle + 2 * previousClipped + middle) / 4
      previous = sample
      previousClipped = softClip(sample)
      previousMiddle = middle
    }
    if (channel.length > 0) channel[channel.length - 1] = (previousMiddle + 3 * previousClipped) / 4
  }
}

export { addSound, clip, compress, createBus, duck, mixInto, normalize, peakOf, pingPong, room }
export type { Bus }
