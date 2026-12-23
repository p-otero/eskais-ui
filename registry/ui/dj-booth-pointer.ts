import type { DjEngine, MovingControl } from "@/components/ui/dj-booth-engine"
import {
  bandIds,
  channelX,
  clamp,
  controlPoint,
  crossfaderSlot,
  crossfaderX,
  deckIds,
  deckX,
  faderZ,
  knobIds,
  mixer,
  pitchSlot,
  pitchZ,
  platterRadius,
  recordRadius,
  recordSpeed,
  turntable,
  MasterControl,
  type DeckId,
  type BoothControl,
  type Point,
  type Shot,
  type Vector,
} from "@/components/ui/dj-booth-view"

type Screen = { x: number; y: number }
type StageBox = { width: number; height: number }

/** How a finger holds a control. */
export const Grip = { knob: "knob", fader: "fader", press: "press", platter: "platter" } as const
export type Grip = (typeof Grip)[keyof typeof Grip]

/** A control under a finger, how it's held, and how far it is from the finger in its own radii. */
type Reach = { control: BoothControl; grip: Grip; distance: number }

const up: Vector = { x: 0, y: 1, z: 0 }
const sub = (a: Vector, b: Vector): Vector => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vector, b: Vector): Vector => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
const unit = (a: Vector) => {
  const length = Math.hypot(a.x, a.y, a.z) || 1
  return { x: a.x / length, y: a.y / length, z: a.z / length }
}

/** Where a point of the booth lands on a stage of `box`'s size, in CSS pixels from its top left; null behind the camera. */
function projector(shot: Shot, box: StageBox) {
  const forward = unit(sub(shot.target, shot.position))
  const right = unit(cross(forward, up))
  const above = cross(right, forward)
  const tan = Math.tan((shot.fov * Math.PI) / 360)
  const aspect = box.width / Math.max(1, box.height)
  return (point: Vector): Screen | null => {
    const offset = sub(point, shot.position)
    const depth = dot(offset, forward)
    if (depth <= 0) return null
    return {
      x: ((1 + dot(offset, right) / (depth * tan * aspect)) * box.width) / 2,
      y: ((1 - dot(offset, above) / (depth * tan)) * box.height) / 2,
    }
  }
}

/** Where a fader's cap is for a value: 0 to 1, or -1 to 1 for a pitch fader. */
function capPoint(control: MovingControl, value: number): Vector {
  if (control === MasterControl.crossfader) return { x: crossfaderX(value), y: mixer.top, z: crossfaderSlot.z }
  const deck = control.startsWith("b") ? "b" : "a"
  if (control.endsWith(".pitch")) return { x: deckX[deck] + pitchSlot.x, y: turntable.top, z: pitchZ(value) }
  return { x: channelX[deck], y: mixer.top, z: faderZ(value) }
}

const faders = [
  ...deckIds.flatMap((deck) => [`${deck}.fader`, `${deck}.pitch`] as const),
  MasterControl.crossfader,
] as const
const knobs = [
  ...deckIds.flatMap((deck) => knobIds.map((knob) => `${deck}.${knob}` as const)),
  MasterControl.master,
  MasterControl.cueMix,
  MasterControl.phones,
] as const
const presses = deckIds.flatMap((deck) => [
  ...bandIds.map((band) => `${deck}.kill.${band}` as const),
  `${deck}.cue` as const,
  `${deck}.start` as const,
])
const knobRadius = 1.7
const pressRadius = 1.3
const capRadius = 1.5
const touchRadiusPixels = 22

function grips(engine: DjEngine) {
  return [
    ...faders.map((control) => ({
      control,
      grip: Grip.fader,
      point: capPoint(control, engine.read(control)),
      radius: capRadius,
    })),
    ...knobs.map((control) => ({ control, grip: Grip.knob, point: controlPoint(control), radius: knobRadius })),
    ...presses.map((control) => ({
      control,
      grip: Grip.press,
      point: controlPoint(control),
      radius: pressRadius,
    })),
  ]
}

/** The control under `at`: the nearest within its own size (or a fingertip's, if that's bigger), else a platter. */
function reach(engine: DjEngine, shot: Shot, box: StageBox, at: Screen): Reach | null {
  const project = projector(shot, box)
  let found: Reach | null = null
  for (const { control, grip, point, radius } of grips(engine)) {
    const center = project(point)
    const edge = project({ ...point, x: point.x + radius })
    if (!center || !edge) continue
    const size = Math.max(touchRadiusPixels, Math.hypot(edge.x - center.x, edge.y - center.y))
    const distance = Math.hypot(at.x - center.x, at.y - center.y) / size
    if (distance <= 1 && (!found || distance < found.distance)) found = { control, grip, distance }
  }
  if (found) return found
  for (const deck of deckIds) {
    const point = onRecord(shot, box, deck, at)
    const distance = point ? Math.hypot(point.x, point.z) / platterRadius : Number.POSITIVE_INFINITY
    if (distance <= 1) return { control: `${deck}.platter`, grip: Grip.platter, distance }
  }
  return null
}

/** How a fader's value changes for a finger's move on screen: along its slot as the camera sees it. */
function faderDrag(control: MovingControl, from: number, project: (point: Vector) => Screen | null) {
  const step = 0.1
  const start = project(capPoint(control, from))
  const next = project(capPoint(control, from + step))
  if (!start || !next) return () => from
  const axis = { x: (next.x - start.x) / step, y: (next.y - start.y) / step }
  const squared = axis.x ** 2 + axis.y ** 2 || 1
  const low = control.endsWith(".pitch") ? -1 : 0
  return (moved: Screen) => clamp(from + (moved.x * axis.x + moved.y * axis.y) / squared, low, 1)
}

const knobSweepUpPixels = 220

const knobDrag = (from: number) => (moved: Screen) => clamp(from - moved.y / knobSweepUpPixels)

/**
 * Where a point of the stage lands on a deck's record, in the booth's centimetres from its spindle; null where the
 * camera doesn't see its plane.
 */
function onRecord(shot: Shot, box: StageBox, deck: DeckId, at: Screen): Point | null {
  const forward = unit(sub(shot.target, shot.position))
  const right = unit(cross(forward, up))
  const above = cross(right, forward)
  const tan = Math.tan((shot.fov * Math.PI) / 360)
  const across = ((at.x / Math.max(1, box.width)) * 2 - 1) * tan * (box.width / Math.max(1, box.height))
  const aloft = (1 - (at.y / Math.max(1, box.height)) * 2) * tan
  const fall = forward.y + right.y * across + above.y * aloft
  const middle = controlPoint(`${deck}.platter`)
  const distance = (middle.y - shot.position.y) / fall
  if (!(distance > 0)) return null
  return {
    x: shot.position.x + (forward.x + right.x * across + above.x * aloft) * distance - middle.x,
    z: shot.position.z + (forward.z + right.z * across + above.z * aloft) * distance - middle.z,
  }
}

const shortestArm = 2.5

/** How far a finger going from one point of a record to another turns it, in radians, clockwise above 0. */
function turned(from: Point, to: Point) {
  const swept = from.x * to.z - from.z * to.x
  const along = from.x * to.x + from.z * to.z
  const arm = Math.hypot(from.x, from.z)
  // Spec: by the spindle the smallest step would be a whole turn, so a finger there turns the record as if further out.
  return Math.atan2(swept, along) * Math.min(1, (arm / shortestArm) ** 2)
}

const rimWidth = 1.2

/** Whether a point of a record is its rim, where a finger pushes it instead of holding it. */
const onRim = ({ x, z }: Point) => Math.hypot(x, z) > recordRadius - rimWidth

const pushPerTurn = 0.25
const largestPush = 0.3

/** How much a finger that turned a record's rim by `radians` in `seconds` pushes it ahead (above 0) or holds it back. */
const rimPush = (radians: number, seconds: number) =>
  clamp((radians / Math.max(seconds, 1 / 120) / recordSpeed) * pushPerTurn, -largestPush, largestPush)

export { capPoint, faderDrag, knobDrag, onRecord, onRim, projector, reach, rimPush, turned }
export type { Reach, Screen, StageBox }
