import { CircleGeometry, Group, Mesh, PlaneGeometry, SphereGeometry } from "three"

import type { Materials } from "@/components/ui/dj-booth-materials"
import { cables, pitchCap, record, spindle } from "@/components/ui/dj-booth-deck-parts"
import { brick, createBatch, flat, roundHole, slab, slotHole, turned } from "@/components/ui/dj-booth-shapes"
import { armBase, tonearm } from "@/components/ui/dj-booth-tonearm"
import {
  deckX,
  pitchSlot,
  platterCenter,
  platterRadius,
  platterTop,
  speedButtons,
  startButton,
  targetLight,
  turntable,
  type DeckId,
} from "@/components/ui/dj-booth-view"

/** The layer of what the records mirror: the arms, their bases and the spindles. */
const mirroredLayer = 2

const { width, depth, top } = turntable
const strobe = { x: -20.3, z: 9.2 }
/** Where the strobe stands around the platter, in turns, as its rim's shader measures them. */
const strobeAt = Math.atan2(strobe.z - platterCenter.z, strobe.x - platterCenter.x) / (Math.PI * 2)
const wellRadius = platterRadius + 1.05
const pitchCenter = { x: pitchSlot.x, z: pitchSlot.z }

type TurntableParts = { group: Group; record: Group; arm: Group; pitch: Group }

function body(m: Materials, id: DeckId, group: Group) {
  const batch = createBatch()
  const { x, z } = platterCenter
  for (const footX of [-width / 2 + 4.4, width / 2 - 4.4])
    for (const footZ of [-depth / 2 + 4.4, depth / 2 - 4.4]) {
      batch.add(
        m.rubber,
        turned(
          [
            [0, 0],
            [2.5, 0],
            [2.6, 0.12],
            [2.6, 0.7],
          ],
          48,
        ),
        footX,
        0,
        footZ,
      )
      batch.add(
        m.satin,
        turned(
          [
            [2.75, 0],
            [2.85, 0.1],
            [2.85, 0.9],
            [2.75, 1],
            [0, 1],
          ],
          48,
        ),
        footX,
        0.65,
        footZ,
      )
    }
  batch.add(m.body, slab({ width: width - 0.5, depth: depth - 0.5, height: 5, corner: 1.7, bevel: 0.3 }), 0, 1.5, 0)
  batch.add(
    m.silver,
    slab({
      width,
      depth,
      height: 5.6,
      corner: 1.9,
      bevel: 0.32,
      steps: 40,
      holes: [
        roundHole(platterCenter, wellRadius + 0.32),
        slotHole(pitchCenter, 4.3 + 0.64, pitchSlot.length + 4 + 0.64, 0.9),
      ],
    }),
    0,
    top - 5.6,
    0,
  )
  batch.add(m.gunmetal, flat(new CircleGeometry(wellRadius + 0.5, 96)), x, top - 0.9, z)

  batch.add(
    m.gunmetal,
    slab({
      width: 4.5,
      depth: pitchSlot.length + 4.2,
      height: 0.5,
      corner: 0.8,
      bevel: 0.05,
      holes: [slotHole({ x: 0, z: 0 }, 0.75, pitchSlot.length + 1.2, 0.3)],
    }),
    pitchSlot.x,
    top - 0.72,
    pitchSlot.z,
  )
  batch.add(m.dark, brick(1.2, 0.05, pitchSlot.length + 2), pitchSlot.x, top - 0.75, pitchSlot.z)

  for (const hinge of [-width / 2 + 8, width / 2 - 8]) {
    batch.add(
      m.body,
      slab({ width: 4.6, depth: 1.7, height: 1.5, corner: 0.3, bevel: 0.12 }),
      hinge,
      top - 0.2,
      -depth / 2 + 0.3,
    )
    batch.add(
      m.gunmetal,
      slab({ width: 3.2, depth: 0.7, height: 0.1, corner: 0.1, bevel: 0.02 }),
      hinge,
      top + 1.26,
      -depth / 2 + 0.3,
    )
  }

  batch.add(
    m.satin,
    turned(
      [
        [1.95, 0],
        [1.95, 0.2],
        [1.85, 0.28],
        [1.6, 0.28],
      ],
      64,
    ),
    strobe.x,
    top,
    strobe.z,
  )
  batch.add(
    m.gloss,
    turned(
      [
        [1.62, 0],
        [1.62, 2.1],
        [1.5, 2.24],
        [0, 2.24],
      ],
      64,
    ),
    strobe.x,
    top,
    strobe.z,
  )
  batch.add(
    m.satin,
    turned(
      [
        [0, 0.1],
        [1.05, 0.1],
        [1.12, 0.03],
        [1.12, 0],
      ],
      48,
    ),
    strobe.x,
    top + 2.24,
    strobe.z,
  )
  const toPlatter = Math.atan2(platterCenter.x - strobe.x, platterCenter.z - strobe.z)
  const eye = brick(1.15, 0.95, 0.3).translate(0, 0, 1.52).rotateY(toPlatter)
  batch.add(m.strobe, eye, strobe.x, top + 1.2, strobe.z)

  batch.add(
    m.satin,
    slab({ width: 6.3, depth: 3.9, height: 0.16, corner: 0.4, bevel: 0.05 }),
    startButton.x,
    top - 0.02,
    startButton.z,
  )
  batch.add(
    m.satin,
    slab({ width: 5.7, depth: 3.3, height: 0.72, corner: 0.28, bevel: 0.14 }),
    startButton.x,
    top + 0.02,
    startButton.z,
  )
  const face = top + 0.755
  batch.add(m.gunmetal, flat(new CircleGeometry(0.46, 3)), startButton.x - 0.75, face, startButton.z)
  for (const bar of [0.45, 0.85])
    batch.add(m.gunmetal, flat(new PlaneGeometry(0.2, 0.76)), startButton.x + bar, face, startButton.z)
  for (const button of speedButtons) {
    batch.add(
      m.gunmetal,
      slab({ width: 2.6, depth: 1.6, height: 0.12, corner: 0.25, bevel: 0.04 }),
      button.x,
      top - 0.02,
      button.z,
    )
    batch.add(m.satin, slab({ width: 2.2, depth: 1.2, height: 0.5, corner: 0.18, bevel: 0.1 }), button.x, top, button.z)
  }
  const [slow] = speedButtons
  if (slow) batch.add(m.strobe, brick(0.5, 0.1, 0.14), slow.x, top + 0.48, slow.z - 0.3)

  batch.add(
    m.satin,
    turned(
      [
        [0.98, 0],
        [0.98, 0.14],
        [0.88, 0.2],
        [0.78, 0.2],
      ],
      40,
    ),
    targetLight.x,
    top,
    targetLight.z,
  )
  batch.add(
    m.chrome,
    turned(
      [
        [0.72, 0],
        [0.72, 2.7],
        [0.6, 2.86],
        [0, 2.86],
      ],
      40,
    ),
    targetLight.x,
    top,
    targetLight.z,
  )
  const toRecord = Math.atan2(platterCenter.x - targetLight.x, platterCenter.z - targetLight.z)
  const bulb = new SphereGeometry(0.3, 20, 14).scale(1, 1, 0.6).translate(0, 0, 0.66).rotateY(toRecord)
  batch.add(m.lamp, bulb, targetLight.x, top + 2.1, targetLight.z)
  batch.add(m.lamp, new SphereGeometry(0.13, 16, 10).scale(1, 0.5, 1), pitchSlot.x - 1.72, top - 0.2, pitchSlot.z)
  batch.into(group)

  const rim = new Mesh(
    turned(
      [
        [platterRadius + 0.72, top - 0.6],
        [platterRadius + 0.7, top + 0.02],
        [platterRadius + 0.28, platterTop - 0.24],
        [platterRadius + 0.16, platterTop - 0.06],
        [platterRadius, platterTop],
        [platterRadius - 0.7, platterTop],
        [platterRadius - 0.8, platterTop - 0.1],
        [0, platterTop - 0.1],
      ],
      180,
    ),
    m.records[id].rim.material,
  )
  rim.position.set(x, 0, z)
  rim.layers.enable(1)
  group.add(rim)

  const print = new Mesh(flat(new PlaneGeometry(width, depth)), m.deckPrint)
  print.position.y = top + 0.012
  print.renderOrder = 1
  group.add(print)
}

/** A direct-drive turntable: what turns (the record), swings (the arm) and slides (the pitch cap) for the scene to move. */
function deck(m: Materials, id: DeckId): TurntableParts {
  const group = new Group()
  group.position.x = deckX[id]
  body(m, id, group)
  cables(m).into(group)

  const mirrored = new Group()
  const base = createBatch()
  armBase(m, base)
  base.into(mirrored)
  mirrored.add(spindle(m))
  const arm = tonearm(m)
  mirrored.add(arm)
  mirrored.traverse((object) => {
    object.layers.enable(mirroredLayer)
  })
  const played = record(m, id)
  const pitch = pitchCap(m)
  group.add(mirrored, played, pitch)
  return { group, record: played, arm, pitch }
}

export { deck, mirroredLayer, strobeAt }
export type { TurntableParts }
