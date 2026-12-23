import {
  Group,
  Mesh,
  PlaneGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type MeshBasicMaterial,
} from "three"

import { stillLayer } from "@/components/ui/dj-booth-bake"
import type { Lit, Materials } from "@/components/ui/dj-booth-materials"
import {
  brick,
  createBatch,
  drawnOut,
  joined,
  ridged,
  rod,
  slab,
  slotHole,
  turned,
  type Batch,
} from "@/components/ui/dj-booth-shapes"
import {
  bandIds,
  centerZ,
  channelX,
  controlPoint,
  crossfaderSlot,
  cueZ,
  deckIds,
  faderSlot,
  killOffset,
  knobIds,
  knobZ,
  ledPitch,
  masterLeds,
  meterLeds,
  meterOffset,
  mixer,
  recordRadius,
  KnobId,
  MasterControl,
  type DeckId,
  type BoothControl,
} from "@/components/ui/dj-booth-view"

const { width, depth, top } = mixer
const plateThickness = 1.1
const face = { width: width - 1.2, depth: depth - 1.2 }

type KnobLook = { radius: number; metal: boolean }
type Meter = { leds: Mesh[]; lit: Lit[] }

/** The ring on a control an agent moves: its own material, so each fades on its own. */
type AgentRing = { mesh: Mesh; material: MeshBasicMaterial; opacity: number }

/** The master's two level meters. */
export const MasterMeter = { left: "left", right: "right" } as const
type MeterId = DeckId | (typeof MasterMeter)[keyof typeof MasterMeter]

type MixerParts = {
  group: Group
  knobs: Map<BoothControl, Group>
  kills: Map<BoothControl, Mesh>
  cues: Map<DeckId, Mesh>
  faders: Map<DeckId, Group>
  crossfader: Group
  meters: Map<MeterId, Meter>
  rings: Map<BoothControl, AgentRing>
}

function still(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.receiveShadow = true
  mesh.layers.enable(stillLayer)
  return mesh
}

function knobMaker(m: Materials) {
  const bodies = new Map<number, { body: BufferGeometry; cap: BufferGeometry; line: BufferGeometry }>()
  const shapesFor = (r: number) => {
    const found = bodies.get(r)
    if (found) return found
    const made = {
      body: ridged(
        [
          [0, 2.02],
          [r * 0.72, 2.02],
          [r * 0.8, 1.98],
          [r * 0.86, 1.86],
          [r * 0.97, 0.62],
          [r * 1.02, 0.5],
          [r * 1.24, 0.4],
          [r * 1.3, 0.3],
          [r * 1.32, 0.08],
          [r * 1.28, 0.02],
        ],
        18,
        r * 0.075,
        0.6,
        1.9,
      ),
      cap: turned(
        [
          [0, 0.1],
          [r * 0.6, 0.1],
          [r * 0.68, 0.06],
          [r * 0.7, 0],
        ],
        48,
      ),
      line: joined([
        slab({ width: 0.17, depth: r * 0.62, height: 0.05, corner: 0.06, bevel: 0.015 }).translate(0, 2.115, -r * 0.4),
        brick(0.17, 1.2, 0.05)
          .rotateX(0.09)
          .translate(0, 1.28, -r * 0.925),
        brick(0.17, 0.04, r * 0.24)
          .rotateX(-0.42)
          .translate(0, 0.46, -r * 1.14),
      ]),
    }
    bodies.set(r, made)
    return made
  }
  return ({ radius, metal }: KnobLook) => {
    const { body, cap, line } = shapesFor(radius)
    const group = new Group()
    group.add(still(body, m.rubber), still(cap, metal ? m.satin : m.steel, 0, 2.02, 0), still(line, m.white))
    return group
  }
}

const capOutline = [
  [-0.78, 0],
  [0.78, 0],
  [0.68, 1.15],
  [0.46, 1.16],
  [0.2, 0.98],
  [0, 0.94],
  [-0.2, 0.98],
  [-0.46, 1.16],
  [-0.68, 1.15],
] as const

function faderCap(m: Materials, across: boolean) {
  const group = new Group()
  const batch = createBatch()
  batch.add(m.steel, brick(0.3, 1.2, 0.5), 0, -0.3, 0)
  batch.add(m.body, drawnOut(capOutline, across ? 2.3 : 2.4, 0.09), 0, 0.16, 0)
  batch.add(m.white, brick(across ? 1.96 : 2.06, 0.03, 0.13), 0, 1.105, 0)
  batch.into(group, false)
  if (across) {
    for (const child of group.children) child.rotation.y = Math.PI / 2
  }
  return group
}

function meter(m: Materials, batch: Batch, x: number, frontZ: number, count: number, group: Group): Meter {
  const leds: Mesh[] = []
  const lit: Lit[] = []
  const middle = frontZ - ((count - 1) / 2) * ledPitch
  batch.add(
    m.window,
    slab({ width: 1.05, depth: count * ledPitch + 0.3, height: 0.1, corner: 0.14, bevel: 0.03 }),
    x,
    top - 0.02,
    middle,
  )
  const lens = slab({ width: 0.62, depth: 0.36, height: 0.08, corner: 0.07, bevel: 0.03 })
  for (let index = 0; index < count; index++) {
    const tone = index >= count - 2 ? m.led.peak : index >= count - 3 ? m.led.hot : m.led.signal
    const led = new Mesh(lens, tone.off)
    led.position.set(x, top + 0.06, frontZ - index * ledPitch)
    group.add(led)
    leds.push(led)
    lit.push(tone)
  }
  return { leds, lit }
}

function withHalo(mesh: Mesh, halo: Material | undefined, haloWidth: number, haloDepth: number) {
  if (!halo) return mesh
  const glow = new Mesh(new PlaneGeometry(haloWidth, haloDepth), halo)
  glow.rotation.x = -Math.PI / 2
  glow.position.y = 0.03
  glow.visible = false
  glow.renderOrder = 2
  mesh.add(glow)
  return mesh
}

function screws(m: Materials, batch: Batch) {
  const places = [-width / 2 + 1.25, width / 2 - 1.25].flatMap((x) =>
    [-depth / 2 + 1.25, 0, depth / 2 - 1.25].map((z) => ({ x, z })),
  )
  places.forEach(({ x, z }, index) => {
    batch.add(
      m.steel,
      turned(
        [
          [0, 0.07],
          [0.22, 0.07],
          [0.42, 0.02],
          [0.46, 0],
        ],
        28,
      ),
      x,
      top,
      z,
    )
    for (const turn of [0, Math.PI / 2])
      batch.add(m.dark, brick(0.42, 0.02, 0.085).rotateY(index * 1.7 + turn), x, top + 0.068, z)
  })
}

function facePlate() {
  const plate = slab({
    width,
    depth,
    height: plateThickness,
    corner: 0.7,
    bevel: 0.14,
    holes: [
      ...deckIds.map((id) => slotHole({ x: channelX[id], z: faderSlot.z }, 0.52, faderSlot.length + 1.4, 0.24)),
      slotHole({ x: 0, z: crossfaderSlot.z }, crossfaderSlot.length + 1.4, 0.52, 0.24),
    ],
  })
  const position = plate.getAttribute("position")
  const uv = plate.getAttribute("uv")
  for (let index = 0; index < uv.count; index++)
    uv.setXY(index, position.getX(index) / face.width + 0.5, 0.5 - position.getZ(index) / face.depth)
  return plate
}

function jack(m: Materials, batch: Batch, x: number, y: number) {
  const front = depth / 2
  batch.add(
    m.satin,
    turned(
      [
        [0.34, 0],
        [0.34, 0.24],
        [0.62, 0.24],
        [0.66, 0.18],
        [0.66, 0],
      ],
      32,
    ).rotateX(Math.PI / 2),
    x,
    y,
    front - 0.12,
  )
  batch.add(m.dark, rod(0.34, 0.1).rotateX(Math.PI / 2), x, y, front - 0.02)
}

/** Where the phones plug in on the mixer's front, for their cable to reach. */
const phonesJack = { x: 11.6, y: 6.6, z: depth / 2 }

/** The two-channel mixer, with every part the scene turns, slides or lights, by control. */
function mixerDesk(m: Materials): MixerParts {
  const group = new Group()
  const batch = createBatch()
  batch.add(
    m.body,
    slab({ width: width - 0.5, depth: depth - 0.5, height: top - plateThickness - 0.9, corner: 0.6, bevel: 0.2 }),
    0,
    0.95,
    0,
  )
  for (const x of [-width / 2 + 3, width / 2 - 3])
    for (const z of [-depth / 2 + 3, depth / 2 - 3])
      batch.add(
        m.rubber,
        turned(
          [
            [0, 0],
            [1.6, 0],
            [1.7, 0.15],
            [1.6, 1],
          ],
          32,
        ),
        x,
        0,
        z,
      )
  screws(m, batch)
  jack(m, batch, phonesJack.x, phonesJack.y)
  for (const id of deckIds)
    batch.add(m.dark, brick(2, 0.1, faderSlot.length + 2), channelX[id], top - plateThickness + 0.1, faderSlot.z)
  batch.add(m.dark, brick(crossfaderSlot.length + 2, 0.1, 2), 0, top - plateThickness + 0.1, crossfaderSlot.z)
  const plate = still(facePlate(), m.faceplate, 0, top - plateThickness, 0)
  group.add(plate)

  const knobs = new Map<BoothControl, Group>()
  const kills = new Map<BoothControl, Mesh>()
  const cues = new Map<DeckId, Mesh>()
  const faders = new Map<DeckId, Group>()
  const meters = new Map<MeterId, Meter>()
  const makeKnob = knobMaker(m)
  const placeKnob = (control: BoothControl, x: number, z: number, look: KnobLook) => {
    const made = makeKnob(look)
    made.position.set(x, top, z)
    group.add(made)
    knobs.set(control, made)
    batch.add(
      m.dark,
      turned(
        [
          [0, 0.03],
          [look.radius * 1.36, 0.03],
          [look.radius * 1.42, 0],
        ],
        48,
      ),
      x,
      top,
      z,
    )
  }
  const killShape = slab({ width: 1.35, depth: 1.05, height: 0.62, corner: 0.2, bevel: 0.12 })
  const cueShape = slab({ width: 2.5, depth: 1.4, height: 0.7, corner: 0.28, bevel: 0.14 })

  for (const id of deckIds) {
    const x = channelX[id]
    for (const knobId of knobIds)
      placeKnob(`${id}.${knobId}`, x, knobZ[knobId], {
        radius: knobId === KnobId.trim ? 0.95 : knobId === KnobId.filter ? 1.35 : 1.15,
        metal: knobId === KnobId.filter,
      })
    for (const band of bandIds) {
      const at = { x: x + Math.sign(x) * killOffset, z: knobZ[band] }
      batch.add(
        m.gunmetal,
        slab({ width: 1.75, depth: 1.45, height: 0.14, corner: 0.3, bevel: 0.05 }),
        at.x,
        top - 0.02,
        at.z,
      )
      const kill = still(killShape, m.kill.off, at.x, top + 0.04, at.z)
      group.add(kill)
      kills.set(`${id}.kill.${band}`, withHalo(kill, m.kill.halo, 5, 4.6))
    }
    batch.add(
      m.gunmetal,
      slab({ width: 2.95, depth: 1.85, height: 0.14, corner: 0.4, bevel: 0.05 }),
      x,
      top - 0.02,
      cueZ,
    )
    const cue = still(cueShape, m.cue.off, x, top + 0.04, cueZ)
    group.add(cue)
    cues.set(id, withHalo(cue, m.cue.halo, 7, 5.4))
    const fader = faderCap(m, false)
    fader.position.set(x, top, faderSlot.z)
    group.add(fader)
    faders.set(id, fader)
    meters.set(
      id,
      meter(m, batch, x - Math.sign(x) * meterOffset, faderSlot.z + faderSlot.length / 2, meterLeds, group),
    )
  }
  placeKnob("master", 0, centerZ.master, { radius: 1.1, metal: true })
  placeKnob("cueMix", 0, centerZ.cueMix, { radius: 0.95, metal: false })
  placeKnob("phones", 0, centerZ.phones, { radius: 0.95, metal: false })
  meters.set(MasterMeter.left, meter(m, batch, -0.62, centerZ.meter, masterLeds, group))
  meters.set(MasterMeter.right, meter(m, batch, 0.62, centerZ.meter, masterLeds, group))
  const crossfader = faderCap(m, true)
  crossfader.position.set(0, top, crossfaderSlot.z)
  group.add(crossfader)
  batch.into(group)
  return { group, knobs, kills, cues, faders, crossfader, meters, rings: new Map() }
}

/** The ring that marks a control an agent is moving, hidden until it is. */
function ringFor(m: Materials, control: BoothControl, deckGroups: Record<DeckId, Group>, desk: Group) {
  const point = controlPoint(control)
  const onDeck = control.endsWith(".pitch") || control.endsWith(".platter") || control.endsWith(".start")
  const radius = control.endsWith(".platter")
    ? recordRadius + 1.2
    : control.endsWith(".fader") || control.endsWith(".pitch")
      ? 4.6
      : control === MasterControl.crossfader
        ? 7
        : 2.2
  const material = m.ring.clone()
  const ring = new Mesh(new TorusGeometry(radius, radius > 8 ? 0.16 : 0.09, 10, 96), material)
  ring.rotation.x = Math.PI / 2
  if (control.endsWith(".fader") || control.endsWith(".pitch")) ring.scale.set(0.5, 1.15, 1)
  if (control === MasterControl.crossfader) ring.scale.set(1, 0.3, 1)
  const parent = onDeck ? deckGroups[control.startsWith("b") ? "b" : "a"] : desk
  ring.position.set(onDeck ? point.x - parent.position.x : point.x, point.y + 0.35, point.z)
  ring.visible = false
  parent.add(ring)
  return { mesh: ring, material, opacity: 0 } satisfies AgentRing
}

function setLit(mesh: Mesh | undefined, lit: Lit, on: boolean) {
  if (!mesh) return
  mesh.material = on ? lit.on : lit.off
  for (const child of mesh.children) child.visible = on
}

/** Lights a meter's LEDs up to `level`, 0 to 1. */
function lightMeter(found: Meter | undefined, level: number) {
  if (!found) return
  const count = Math.round(Math.min(1, Math.max(0, level)) * found.leds.length)
  found.leds.forEach((led, index) => {
    const tone = found.lit[index]
    if (tone) led.material = index < count ? tone.on : tone.off
  })
}

export { lightMeter, mixerDesk, phonesJack, ringFor, setLit }
export type { AgentRing, MixerParts }
