import { travelled } from "@/components/ui/dj-booth-lanes"

/** A speed or a position over time, in seconds of the audio clock. */
type Over = (time: number) => number

/** How hard the felt pulls a record toward its platter's speed, in speeds a second: a held one is back in 0.2 s. */
const slipGrip = 5
const settleStep = 0.001
const longestSlip = 10
const speedWindow = 0.004
const longestCount = 5

type Slip = { from: number; speed: number; behind: boolean }

const slipLine = ({ from, speed, behind }: Slip, time: number) =>
  speed + (behind ? slipGrip : -slipGrip) * Math.max(0, time - from)

/**
 * A record on its platter, by the audio clock: with nothing on it, it turns with the platter at `rate`; under a hand it
 * goes where the hand puts it while the platter turns on below; let go, it slips on the felt back to the platter's
 * speed. Positions are seconds into the record, and the platter's are too, so both draw as turns.
 */
function createPlatter(rate: Over) {
  let anchor = { time: 0, position: 0 }
  let slip: Slip | null = null
  let hand: { from: number; read: Over } | null = null
  let sway: { from: number; until: number; offset: Over } | null = null
  let below: { time: number; position: number } | null = null
  let apart = 0

  const speed: Over = (time) => {
    if (!slip) return rate(time)
    return slip.behind ? Math.min(rate(time), slipLine(slip, time)) : Math.max(rate(time), slipLine(slip, time))
  }
  const at: Over = (time) =>
    hand && time >= hand.from
      ? hand.read(time)
      : anchor.position + travelled(speed, anchor.time, Math.max(anchor.time, time))
  const platterAt: Over = (time) =>
    below && time >= below.time ? below.position + travelled(rate, below.time, time) : at(time) + apart

  const shown: Over = (time) => at(time) + (sway && time >= sway.from && time < sway.until ? sway.offset(time) : 0)
  const settle = (time: number) => {
    if (below && time >= below.time) below = { time, position: platterAt(time) }
    if (hand) return
    const position = at(time)
    if (slip && speed(time) === rate(time)) {
      slip = null
      if (below) apart = below.position - position
      below = null
    }
    anchor = { time, position }
  }

  return {
    at,
    speed,
    /** Where the platter under the record is: with it, or ahead of one that a hand has held. */
    platterAt,
    held: () => hand !== null,
    /** Where the record is drawn: `at`, with the back and forth of a scratch that ends where it would have been. */
    shown,
    /** How fast the record is drawn turning, in times its own speed. */
    turning: (time: number) =>
      hand || sway ? (shown(time + speedWindow) - shown(time - speedWindow)) / (speedWindow * 2) : speed(time),
    /** Puts the record at `position` at `time`, turning with the platter. */
    place(position: number, time: number) {
      apart = platterAt(time) - position
      anchor = { time, position }
      slip = null
      hand = null
      sway = null
      below = null
    },
    /** Counts from `time` on, before the motor, the pitch or a push changes how fast it goes. */
    settle,
    // Perf: a position adds up every moment since the count started, so a long play starts it again now and then.
    trim(time: number) {
      if (sway && time > sway.until) sway = null
      if (time - anchor.time > longestCount) settle(time)
    },
    /** A hand on the record from `from`, which has it at `read(time)`. */
    hold(read: Over, from: number) {
      below ??= { time: from, position: platterAt(from) }
      hand = { from, read }
      sway = null
    },
    /** The hand let go at `time`, with the record at `position` moving at `speed` times its own. */
    free(time: number, position: number, moving: number) {
      hand = null
      anchor = { time, position }
      slip = { from: time, speed: moving, behind: moving < rate(time) }
    },
    /** When a record let go is back at the platter's speed. */
    caught(): number {
      if (!slip) return anchor.time
      let time = slip.from
      while (time < slip.from + longestSlip && speed(time) !== rate(time)) time += settleStep
      return time
    },
    /** A scratch from `from` to `until`, `offset` seconds from where the record would be, 0 at both ends. */
    scratch(from: number, until: number, offset: Over) {
      sway = { from, until, offset }
    },
    scratching: (time: number) => sway !== null && time >= sway.from && time < sway.until,
  }
}

type Platter = ReturnType<typeof createPlatter>

export { createPlatter, slipGrip }
export type { Over, Platter }
