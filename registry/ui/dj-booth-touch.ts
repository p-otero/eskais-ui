import type { Over, Platter } from "@/components/ui/dj-booth-platter"
import type { Freed, PathPoint, Stylus } from "@/components/ui/dj-booth-stylus"

/** A finger's step on a record: how far it turned it, in seconds of its audio, and when, in the page's milliseconds. */
type TouchStep = { by: number; stamp: number }

const takeLeadSeconds = 0.012
const stopSeconds = 0.03
const shortestStep = 0.002
const longestStep = 0.024
const restingMs = 50
const returnLeadSeconds = 0.03
const armSeconds = 0.5
const lateSeconds = 0.05
const joinSeconds = armSeconds + 0.1
const touchingSeconds = 0.005
const pathStep = 0.003
const throwSeconds = 0.1
const throwSpeed = 5
const pathMargin = 0.1
const slipSamples = 16

type TouchSetup = {
  now: () => number
  platter: Platter
  record: () => AudioBuffer | null
  stylus: () => Stylus | null
  /** Plays the record on its own from `position`, at `at`. */
  play: (position: number, at: number) => void
  /** Fades the record's own playback out at `at`, for good or until `until`. */
  hush: (at: number, until?: number) => void
}

type Gesture = {
  at: number
  seconds: number
  /** How far a scratch holds the record behind; null throws it backwards. */
  offset: Over | null
}

const endOf = ({ at, seconds }: Gesture) => at + seconds

function startOfRun(queue: readonly Gesture[]) {
  const apart = queue.findIndex((next, index) => index > 0 && next.at - endOf(queue[index - 1]!) > joinSeconds)
  return apart === -1 ? queue : queue.slice(0, apart)
}

function thrownFrom(start: number, speed: number, from: number): Over {
  const pull = -throwSpeed - speed
  return (time) => {
    const pulling = Math.min(throwSeconds, Math.max(0, time - from))
    const after = Math.max(0, time - from - throwSeconds)
    return start + speed * pulling + (pull * pulling ** 2) / (2 * throwSeconds) - throwSpeed * after
  }
}

/**
 * Hands on one deck's record. `grab` stops it under a finger, `move` drags it and `letGo` leaves it to the felt; a
 * `scratch` and a `throwBack` are the same moves drawn ahead for an agent. Each returns false where there's no record,
 * or a browser that can't play one by hand.
 */
function createTouch({ now, platter, record, stylus, play, hush }: TouchSetup) {
  let hand: { position: number; stamp: number; speed: number } | null = null
  let backAt = Number.NEGATIVE_INFINITY
  let gestures: Gesture[] = []
  let running: Gesture | null = null
  let arming: ReturnType<typeof setTimeout> | undefined

  const within = (position: number) => Math.min(record()?.duration ?? 0, Math.max(0, position))

  const playOnceCaught = () => {
    const needle = stylus()
    if (!needle) return
    const from = now()
    backAt = Math.max(platter.caught(), from + returnLeadSeconds)
    const passed = Array.from({ length: slipSamples + 1 }, (_, step) =>
      platter.at(from + ((backAt - from) * step) / slipSamples),
    )
    needle.bring(Math.min(...passed) - pathMargin, Math.max(...passed) + pathMargin)
    play(platter.at(backAt), backAt)
    needle.end(backAt)
  }

  const drawRun = (run: readonly Gesture[]) => {
    const needle = stylus()
    const buffer = record()
    const [first] = run
    if (!needle || !buffer || !first || hand) return
    const from = Math.max(first.at, now() + takeLeadSeconds)
    const start = platter.at(from)
    const speed = platter.speed(from)
    const last = run.at(-1)!
    const throwAt = last.offset ? null : Math.max(last.at, from)
    const until = throwAt ?? endOf(last)
    if (throwAt === null && until <= from + pathStep) return
    const sway: Over = (time) => {
      const scratch = run.find((gesture) => gesture.offset && time >= gesture.at && time < endOf(gesture))
      // Spec: on a busy page a gesture can be drawn after it should have started, and the hand can't jump to it.
      const eased = first.at < from ? Math.min(1, Math.max(0, time - from) / lateSeconds) : 1
      return scratch?.offset ? scratch.offset(time - scratch.at) * eased : 0
    }
    const path: PathPoint[] = [[from, start]]
    let position = start
    for (let time = from + pathStep; time < until; time += pathStep) {
      position += platter.speed(time) * pathStep
      path.push([time, position + sway(time)])
    }
    const throwPosition = platter.at(until)
    if (throwAt === null) path.push([until, throwPosition])
    const thrown = thrownFrom(throwPosition, platter.speed(until), until)
    if (throwAt !== null)
      for (let time = until; time <= until + throwSeconds; time += pathStep) path.push([time, thrown(time)])
    needle.take({ buffer, at: from, position: start, speed, lead: 1, path })
    needle.bring(start, throwPosition)
    if (throwAt === null) {
      needle.end(until)
      hush(from, until)
    } else {
      needle.letGo()
      hush(from)
      platter.hold(thrown, until)
    }
    platter.scratch(from, until, sway)
  }

  // Spec: a gesture is drawn just before it starts, so it follows a pitch or a push that changed after it was asked for.
  const arm = () => {
    clearTimeout(arming)
    const [first] = gestures
    if (!first) return
    const free = Math.max(first.at - armSeconds, running ? endOf(running) + joinSeconds - armSeconds : 0)
    arming = setTimeout(
      () => {
        const run = startOfRun(gestures)
        gestures = gestures.slice(run.length)
        running = run.at(-1) ?? null
        drawRun(run)
        arm()
      },
      Math.max(0, (free - now()) * 1000),
    )
  }

  const forget = () => {
    clearTimeout(arming)
    gestures = []
    running = null
  }

  const schedule = (gesture: Gesture) => {
    if (!stylus() || !record()) return false
    gestures = [...gestures, gesture].toSorted((one, other) => one.at - other.at)
    arm()
    return true
  }

  return {
    grab(stamp: number) {
      const needle = stylus()
      const buffer = record()
      if (!needle || !buffer) return false
      forget()
      const at = now() + takeLeadSeconds
      const position = platter.shown(at)
      const speed = platter.speed(at)
      const held = { position: within(position + (speed * stopSeconds) / 2), stamp, speed: 0 }
      hand = held
      backAt = Number.NEGATIVE_INFINITY
      needle.take({
        buffer,
        at,
        position,
        speed,
        lead: 0,
        path: [
          [at, position],
          [at + stopSeconds, held.position],
        ],
      })
      hush(at)
      platter.hold(() => held.position, at)
      return true
    },
    move(steps: readonly TouchStep[]) {
      const last = steps.at(-1)
      if (!hand || !last) return
      const since = hand.stamp
      const before = hand.position
      const elapsed = Math.max(1, last.stamp - since)
      const span = Math.min(longestStep, Math.max(shortestStep, elapsed / 1000))
      const path = steps.map(({ by, stamp }): PathPoint => {
        hand!.position = within(hand!.position + by)
        return [(Math.max(0, stamp - since) / elapsed) * span, hand!.position]
      })
      hand.stamp = last.stamp
      hand.speed = ((hand.position - before) / elapsed) * 1000
      stylus()?.move(path)
    },
    letGo(stamp: number) {
      if (!hand) return
      const { position, speed } = hand
      const resting = stamp - hand.stamp > restingMs
      hand = null
      stylus()?.letGo()
      platter.free(now(), position, resting ? 0 : speed)
    },
    /** The needle says where the record was let go, to the sample. */
    freed({ time, position, speed }: Freed) {
      platter.free(time, position, speed)
      playOnceCaught()
    },
    /** The motor, the pitch or a push changed: a record still on its way back meets them. */
    settle() {
      if (backAt > now()) playOnceCaught()
    },
    /** Moves the record `offset(seconds)` from where it would be, for `seconds` from `at`, and leaves it in time. */
    scratch: (at: number, seconds: number, offset: Over) => schedule({ at, seconds, offset }),
    /** Throws the record backwards at `at`: it spins back and slips to a stop, or back up to speed. */
    throwBack: (at: number) => schedule({ at, seconds: 0, offset: null }),
    /** Whether a gesture asked for has the record at any time from `at` to `until`. */
    busy: (at: number, until: number) =>
      [...(running ? [running] : []), ...gestures].some(
        (gesture) => gesture.at < until - touchingSeconds && endOf(gesture) > at + touchingSeconds,
      ),
    /** Takes every hand off, as another record or a new start does. */
    clear(at: number) {
      forget()
      hand = null
      backAt = Number.NEGATIVE_INFINITY
      stylus()?.end(at)
    },
  }
}

type Touch = ReturnType<typeof createTouch>

export { createTouch }
export type { Touch, TouchStep }
