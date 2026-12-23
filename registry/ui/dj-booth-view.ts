type Point = { x: number; z: number }
type Vector = { x: number; y: number; z: number }

/** The booth's two decks, left and right, and the letter each goes by. */
export const DeckLetter = { a: "A", b: "B" } as const
type DeckId = keyof typeof DeckLetter
const deckIds: readonly DeckId[] = ["a", "b"]

/** A channel's EQ bands, from the top of its strip down. */
export const BandId = { hi: "hi", mid: "mid", low: "low" } as const
export type BandId = (typeof BandId)[keyof typeof BandId]
const bandIds = [BandId.hi, BandId.mid, BandId.low] as const

/** A channel's knobs, from the top of its strip down. */
export const KnobId = { trim: "trim", ...BandId, filter: "filter" } as const
export type KnobId = (typeof KnobId)[keyof typeof KnobId]
const knobIds = [KnobId.trim, ...bandIds, KnobId.filter] as const

/** What else a deck or its channel has, as a control names it: `a.fader`, `b.kill.low`. */
export const DeckPart = {
  kill: "kill",
  cue: "cue",
  fader: "fader",
  pitch: "pitch",
  platter: "platter",
  start: "start",
} as const
export type DeckPart = (typeof DeckPart)[keyof typeof DeckPart]

/** The controls both decks share. */
export const MasterControl = { crossfader: "crossfader", master: "master", cueMix: "cueMix", phones: "phones" } as const
export type MasterControl = (typeof MasterControl)[keyof typeof MasterControl]

/** A control of the booth the camera can frame and an agent's ring can mark. */
type BoothControl =
  | `${DeckId}.${KnobId | Exclude<DeckPart, typeof DeckPart.kill>}`
  | `${DeckId}.${typeof DeckPart.kill}.${BandId}`
  | MasterControl

/** What a turntable shows: the record's turn (radians clockwise) at `at` (ms since the epoch) and its speed. */
type DeckView = {
  turn: number
  /** Radians per second, clockwise; 0 when stopped. */
  speed: number
  /** The platter under the record, which turns on while a hand holds the record. */
  platter: { turn: number; speed: number }
  at: number
  /** The pitch fader, -1 (slowest, toward the person) to 1. */
  pitch: number
  /** Where the stylus sits: 0 on the outer groove, 1 on the inner one, or `null` with the arm on its rest. */
  groove: number | null
}

/** A channel strip: knobs 0 to 1 (0.5 centred), kills and cue lit or not, the fader 0 (down) to 1, its level 0 to 1. */
type ChannelView = Record<KnobId, number> & {
  kill: Record<BandId, boolean>
  cue: boolean
  fader: number
  level: number
}

/** How the camera frames the booth: as the DJ sees it, from above, or close up. */
export const ShotKind = { dj: "dj", top: "top", closeUp: "close-up" } as const
export type ShotKind = (typeof ShotKind)[keyof typeof ShotKind]

/** The DJ's view, the view from above, or a close-up framing every control in `controls`. */
type CameraShot =
  | { kind: typeof ShotKind.dj }
  | { kind: typeof ShotKind.top }
  | { kind: typeof ShotKind.closeUp; controls: readonly BoothControl[] }

type BoothView = {
  decks: Record<DeckId, DeckView>
  channels: Record<DeckId, ChannelView>
  /** 0 is all deck A, 1 all deck B. */
  crossfader: number
  master: number
  cueMix: number
  phones: number
  /** The master meter, left and right, 0 to 1. */
  masterLevel: readonly [number, number]
  camera: CameraShot
  /** The controls an agent is moving now: each gets a ring. */
  touched: readonly BoothControl[]
}

/** A booth at rest: both records still, the arms on their rests, every fader down and every knob centred. */
const restingBooth: BoothView = {
  decks: {
    a: { turn: 0, speed: 0, platter: { turn: 0, speed: 0 }, at: 0, pitch: 0, groove: null },
    b: { turn: 0, speed: 0, platter: { turn: 0, speed: 0 }, at: 0, pitch: 0, groove: null },
  },
  channels: {
    a: {
      trim: 0.5,
      hi: 0.5,
      mid: 0.5,
      low: 0.5,
      filter: 0.5,
      kill: { hi: false, mid: false, low: false },
      cue: false,
      fader: 0,
      level: 0,
    },
    b: {
      trim: 0.5,
      hi: 0.5,
      mid: 0.5,
      low: 0.5,
      filter: 0.5,
      kill: { hi: false, mid: false, low: false },
      cue: false,
      fader: 0,
      level: 0,
    },
  },
  crossfader: 0.5,
  master: 0.7,
  cueMix: 0.5,
  phones: 0.6,
  masterLevel: [0, 0],
  camera: { kind: "dj" },
  touched: [],
}

/** One turn of a record at 33⅓ rpm, in seconds. */
const secondsPerTurn = 1.8
/** The record's speed at 33⅓ rpm, in radians per second. */
const recordSpeed = (Math.PI * 2) / secondsPerTurn

/** The table: `z` is its middle, as it reaches further toward the person than behind the decks. */
const table = { width: 150, depth: 88, top: 0, z: 4 }

const turntable = { width: 45, depth: 35, top: 12 }
const platterCenter: Point = { x: -5, z: -0.5 }
const platterRadius = 15.6
const recordRadius = 15.2
const labelRadius = 5
const platterTop = turntable.top + 1.6
const slipmatTop = platterTop + 0.15
const recordTop = slipmatTop + 0.18
const armPivot: Point = { x: 14.5, z: -10 }
const armHeight = recordTop + 2.4
const armLength = 23
const armRest: Point = { x: 14.5, z: -4.6 }
const pitchSlot = { x: 19.5, z: 6.5, length: 11 }
const startButton: Point = { x: -17.5, z: 13.8 }
const speedButtons: readonly Point[] = [
  { x: -11.6, z: 14.6 },
  { x: -8.6, z: 14.6 },
]
const targetLight: Point = { x: -20, z: -15 }

const mixer = { width: 32, depth: 40, top: 12 }
const channelX: Record<DeckId, number> = { a: -8, b: 8 }
const knobZ: Record<KnobId, number> = {
  trim: -16,
  hi: -11.5,
  mid: -7.5,
  low: -3.5,
  filter: 1,
}
const killOffset = 3.9
const cueZ = 5
const faderSlot = { z: 11.25, length: 6.5 }
const crossfaderSlot = { z: 17.5, length: 11 }
const meterOffset = 3.1
const meterLeds = 12
const masterLeds = 14
const ledPitch = 0.6
const centerZ = { master: -16, meter: -2.5, cueMix: 1.8, phones: 7.6 }
const knobSweepRadians = (300 * Math.PI) / 180

const deckX: Record<DeckId, number> = {
  a: -(mixer.width / 2 + 2 + turntable.width / 2),
  b: mixer.width / 2 + 2 + turntable.width / 2,
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

/** A knob's turn for a value 0 to 1, in radians clockwise from straight up, over 300°. */
const knobTurn = (value: number) => (clamp(value) - 0.5) * knobSweepRadians

/** Where a channel fader's cap sits along its slot (z), up (away from the person) as it rises. */
const faderZ = (value: number) => faderSlot.z + faderSlot.length / 2 - clamp(value) * faderSlot.length

const crossfaderX = (value: number) => (clamp(value) - 0.5) * crossfaderSlot.length

/** The pitch cap along its slot: -1 toward the person (slower), as on a turntable, where minus is at the top. */
const pitchZ = (value: number) => pitchSlot.z + (clamp(value, -1, 1) * pitchSlot.length) / 2

const recordPoint = (deck: DeckId): Point => ({
  x: deckX[deck] + platterCenter.x,
  z: platterCenter.z,
})

/** The arm's turn around its pivot (radians, as three's `rotation.y`) for a stylus on a groove, or on its rest. */
function armYaw(groove: number | null) {
  if (groove === null) return Math.atan2(armRest.x - armPivot.x, armRest.z - armPivot.z)
  const radius = recordRadius * (0.96 - clamp(groove) * 0.6)
  const dx = platterCenter.x - armPivot.x
  const dz = platterCenter.z - armPivot.z
  const distance = Math.hypot(dx, dz)
  const toCenter = Math.atan2(dx, dz)
  const spread = Math.acos(clamp((armLength ** 2 + distance ** 2 - radius ** 2) / (2 * armLength * distance), -1, 1))
  return toCenter + spread
}

/** Where a control sits in the booth, for the camera to frame and a ring to circle. */
function controlPoint(control: BoothControl): Vector {
  const [first, second, third] = control.split(".")
  if (control === MasterControl.crossfader) return { x: 0, y: mixer.top, z: crossfaderSlot.z }
  if (control === MasterControl.master || control === MasterControl.cueMix || control === MasterControl.phones)
    return { x: 0, y: mixer.top, z: centerZ[control] }
  const deck = first === "b" ? "b" : "a"
  const x = channelX[deck]
  if (second === DeckPart.kill) {
    const band = third === BandId.hi || third === BandId.mid ? third : BandId.low
    return { x: x + Math.sign(x) * killOffset, y: mixer.top, z: knobZ[band] }
  }
  if (second === DeckPart.cue) return { x, y: mixer.top, z: cueZ }
  if (second === DeckPart.fader) return { x, y: mixer.top, z: faderSlot.z }
  if (second === DeckPart.pitch) return { x: deckX[deck] + pitchSlot.x, y: turntable.top, z: pitchSlot.z }
  if (second === DeckPart.platter)
    return {
      x: deckX[deck] + platterCenter.x,
      y: recordTop,
      z: platterCenter.z,
    }
  if (second === DeckPart.start)
    return {
      x: deckX[deck] + startButton.x,
      y: turntable.top,
      z: startButton.z,
    }
  const knob = knobIds.find((id) => id === second) ?? KnobId.trim
  return { x, y: mixer.top, z: knobZ[knob] }
}

/** A camera: where it stands, what it looks at and its vertical field of view in degrees. */
type Shot = { position: Vector; target: Vector; fov: number }

const boothSpan = {
  width: deckX.b + turntable.width / 2 + 6,
  depth: turntable.depth + 10,
}

const fitDistance = (halfWidth: number, halfHeight: number, fov: number, aspect: number) => {
  const vertical = Math.tan((fov * Math.PI) / 360)
  return Math.max(halfHeight / vertical, halfWidth / (vertical * aspect))
}

function along(target: Vector, elevationDegrees: number, azimuthDegrees: number, distance: number): Vector {
  const elevation = (elevationDegrees * Math.PI) / 180
  const azimuth = (azimuthDegrees * Math.PI) / 180
  return {
    x: target.x + Math.cos(elevation) * Math.sin(azimuth) * distance,
    y: target.y + Math.sin(elevation) * distance,
    z: target.z + Math.cos(elevation) * Math.cos(azimuth) * distance,
  }
}

/** The camera for a shot on a stage of this width-to-height ratio. */
function shotFor(camera: CameraShot, aspect: number): Shot {
  if (camera.kind === ShotKind.top) {
    const target = { x: 0, y: turntable.top, z: 0 }
    const distance = fitDistance(boothSpan.width, boothSpan.depth * 0.62, 30, aspect)
    return { position: along(target, 78, 0, distance), target, fov: 30 }
  }
  if (camera.kind === ShotKind.closeUp && camera.controls.length > 0) {
    const points = camera.controls.map(controlPoint)
    const xs = points.map((point) => point.x)
    const zs = points.map((point) => point.z)
    const target = {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: Math.max(...points.map((point) => point.y)),
      z: (Math.min(...zs) + Math.max(...zs)) / 2,
    }
    const halfWidth = Math.max(16, (Math.max(...xs) - Math.min(...xs)) / 2 + 9)
    const halfDepth = Math.max(10, (Math.max(...zs) - Math.min(...zs)) / 2 + 7)
    const side = Math.abs(target.x) < 4 ? 20 : Math.sign(target.x) * 28
    const distance = fitDistance(halfWidth, halfDepth, 30, aspect) + 26
    return { position: along(target, 40, side, distance), target, fov: 30 }
  }
  const target = { x: 0, y: turntable.top - 2, z: 5 }
  const distance = fitDistance(boothSpan.width * 0.94, boothSpan.depth * 0.6, 34, aspect)
  return { position: along(target, 50, 0, distance), target, fov: 34 }
}

export {
  armHeight,
  armLength,
  armPivot,
  armRest,
  armYaw,
  bandIds,
  centerZ,
  channelX,
  clamp,
  controlPoint,
  crossfaderSlot,
  crossfaderX,
  cueZ,
  deckIds,
  deckX,
  faderSlot,
  faderZ,
  killOffset,
  knobIds,
  knobTurn,
  knobZ,
  labelRadius,
  ledPitch,
  masterLeds,
  meterLeds,
  meterOffset,
  mixer,
  pitchSlot,
  pitchZ,
  platterCenter,
  platterRadius,
  platterTop,
  recordPoint,
  recordRadius,
  recordSpeed,
  recordTop,
  restingBooth,
  secondsPerTurn,
  shotFor,
  slipmatTop,
  speedButtons,
  startButton,
  table,
  targetLight,
  turntable,
}
export type { DeckId, BoothControl, BoothView, CameraShot, ChannelView, DeckView, Point, Shot, Vector }
