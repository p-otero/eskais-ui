import type { BoothView, Shot } from "@/components/ui/dj-booth-view"

type Point = { x: number; y: number }
type Glide = { from: number; speed: number; to: number }
/**
 * How far the camera leans with the mouse, from -1 to 1 each way, set off `at` (ms since the epoch). It says where the
 * camera is at any time, so the page finds the control under a finger where the scene, in its worker, draws it.
 */
type Lean = { x: Glide; y: Glide; at: number }

const still: Glide = { from: 0, speed: 0, to: 0 }
const upright: Lean = { x: still, y: still, at: 0 }

const easePerSecond = 6.5
const reach = { x: 0.045, y: 0.026 }
const swayReach = 0.0024
const gazeShare = 0.55
const settledSeconds = 1.4

const secondsSince = (lean: Lean, now: number) => Math.max(0, (now - lean.at) / 1000)

function glideAt({ from, speed, to }: Glide, seconds: number) {
  const apart = from - to
  const pull = speed + easePerSecond * apart
  const decay = Math.exp(-easePerSecond * seconds)
  return {
    value: to + (apart + pull * seconds) * decay,
    speed: (pull - easePerSecond * (apart + pull * seconds)) * decay,
  }
}

function leanToward(lean: Lean, to: Point, now: number): Lean {
  const seconds = secondsSince(lean, now)
  const next = (glide: Glide, target: number): Glide => {
    const { value, speed } = glideAt(glide, seconds)
    return { from: value, speed, to: target }
  }
  return { x: next(lean.x, to.x), y: next(lean.y, to.y), at: now }
}

const leanSettled = (lean: Lean, now: number) => secondsSince(lean, now) > settledSeconds

const isPlaying = ({ decks }: BoothView) => decks.a.speed !== 0 || decks.b.speed !== 0

/** Whether a record or a platter turns, so the booth looks different every frame. */
const isTurning = (view: BoothView) =>
  isPlaying(view) || view.decks.a.platter.speed !== 0 || view.decks.b.platter.speed !== 0

/**
 * `shot` as a person standing there sees it at `now`: leaning with the mouse, and breathing while a record plays, so
 * near things slide over far ones and every reflection moves.
 */
function leanedShot(shot: Shot, lean: Lean, now: number, playing: boolean): Shot {
  const { position, target } = shot
  const seconds = secondsSince(lean, now)
  const away = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)
  const sway = playing ? swayReach : 0
  const time = now / 1000
  const across = glideAt(lean.x, seconds).value * reach.x + sway * (Math.sin(time * 0.61) + 0.5 * Math.sin(time * 1.13))
  const above = sway * (Math.sin(time * 0.83) + 0.4 * Math.sin(time * 1.47)) - glideAt(lean.y, seconds).value * reach.y
  return {
    ...shot,
    position: { ...position, x: position.x + away * across, y: position.y + away * above },
    target: { ...target, x: target.x + away * across * gazeShare },
  }
}

export { isPlaying, isTurning, leanedShot, leanSettled, leanToward, upright }
export type { Lean }
