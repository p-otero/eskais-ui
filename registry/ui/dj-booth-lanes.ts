/**
 * A move of a control from one value to another between two times, in seconds of the audio clock; `stop` is when a
 * hand took over, and the control stays where the move had brought it.
 */
type Ramp = { start: number; end: number; from: number; to: number; stop?: number }

/** A control's value over time: where it rests and the moves scheduled from there. */
type Lane = { base: number; ramps: readonly Ramp[] }

const lane = (value: number): Lane => ({ base: value, ramps: [] })

const eased = (progress: number) => 0.5 - Math.cos(Math.min(1, Math.max(0, progress)) * Math.PI) / 2

const rampEnd = (ramp: Ramp) => Math.min(ramp.end, ramp.stop ?? ramp.end)

function rampValue(ramp: Ramp, at: number) {
  const time = Math.min(at, rampEnd(ramp))
  if (time >= ramp.end) return ramp.to
  if (time <= ramp.start) return ramp.from
  return ramp.from + (ramp.to - ramp.from) * eased((time - ramp.start) / (ramp.end - ramp.start))
}

/** The value at `time`: the last move that started by then, or the resting value before any. */
function valueAt({ base, ramps }: Lane, time: number) {
  let value = base
  for (const ramp of ramps) {
    if (ramp.start > time) break
    value = rampValue(ramp, time)
  }
  return value
}

/**
 * Moves the control to `value` from `at`, over `over` seconds (at once for 0), eased in and out. Moves scheduled from
 * `at` on are dropped, and one under way at `at` stops where it is, as a hand that takes over a moving fader.
 */
function moveLane(current: Lane, value: number, at: number, over = 0): Lane {
  const from = valueAt(current, at)
  const kept = current.ramps
    .filter((ramp) => ramp.start < at)
    .map((ramp) => (rampEnd(ramp) > at ? { ...ramp, stop: at } : ramp))
  return { base: current.base, ramps: [...kept, { start: at, end: at + Math.max(0, over), from, to: value }] }
}

/** Forgets the moves that ended before `time`, keeping the value. */
function settleLane(current: Lane, time: number): Lane {
  const ended = current.ramps.filter((ramp) => rampEnd(ramp) <= time)
  if (ended.length === 0) return current
  const last = ended.at(-1)
  return {
    base: last ? rampValue(last, rampEnd(last)) : current.base,
    ramps: current.ramps.filter((ramp) => rampEnd(ramp) > time),
  }
}

/** When the last scheduled move ends, or `-Infinity` with none. */
const laneEnd = ({ ramps }: Lane) => ramps.reduce((end, ramp) => Math.max(end, rampEnd(ramp)), Number.NEGATIVE_INFINITY)

/** The shortest move that is still to end after `time`, in seconds, or `Infinity` with none. */
const shortestMove = ({ ramps }: Lane, time: number) =>
  ramps.reduce(
    (shortest, ramp) =>
      rampEnd(ramp) > time && ramp.end > ramp.start ? Math.min(shortest, ramp.end - ramp.start) : shortest,
    Number.POSITIVE_INFINITY,
  )

/** Whether a move is under way or still to come after `time`. */
const laneMoving = (current: Lane, time: number) => laneEnd(current) > time

/** `count` values of `read` from `from` to `to`, both ends included, for an AudioParam's value curve. */
function sampled(read: (time: number) => number, from: number, to: number, count: number) {
  const values = new Float32Array(Math.max(2, count))
  const last = values.length - 1
  for (let index = 0; index < values.length; index++)
    values[index] = read(index === last ? to : from + ((to - from) * index) / last)
  return values
}

const rateStep = 0.005

/**
 * How far a record moves (in seconds of audio) between `from` and `to` when it plays at `rate(time)` times its speed:
 * the area under the rate, in steps of 5 ms, which is how the playback rate moves between its scheduled values.
 */
function travelled(rate: (time: number) => number, from: number, to: number) {
  if (to <= from) return 0
  let distance = 0
  let time = from
  let previous = rate(from)
  while (time < to) {
    const next = Math.min(to, time + rateStep)
    const current = rate(next)
    distance += ((previous + current) / 2) * (next - time)
    previous = current
    time = next
  }
  return distance
}

/** When a record playing at `rate(time)` from `position` at `from` reaches `target`, or `null` within `horizon` s. */
function arrival(rate: (time: number) => number, from: number, position: number, target: number, horizon = 600) {
  if (target <= position) return from
  let distance = position
  let time = from
  let previous = rate(from)
  while (time < from + horizon) {
    const next = time + rateStep
    const current = rate(next)
    const step = ((previous + current) / 2) * rateStep
    if (distance + step >= target) return time + (step > 0 ? ((target - distance) / step) * rateStep : 0)
    distance += step
    previous = current
    time = next
  }
  return null
}

export { arrival, eased, lane, laneEnd, laneMoving, moveLane, sampled, settleLane, shortestMove, travelled, valueAt }
export type { Lane, Ramp }
