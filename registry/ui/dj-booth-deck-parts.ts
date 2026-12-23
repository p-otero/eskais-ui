import { CatmullRomCurve3, CircleGeometry, Group, Mesh, TubeGeometry, Vector3 } from "three"

import type { Materials } from "@/components/ui/dj-booth-materials"
import { brick, createBatch, drawnOut, flat, turned } from "@/components/ui/dj-booth-shapes"
import {
  labelRadius,
  pitchSlot,
  platterCenter,
  platterTop,
  recordRadius,
  recordTop,
  slipmatTop,
  turntable,
  type DeckId,
} from "@/components/ui/dj-booth-view"

const { depth, top } = turntable

function record(m: Materials, id: DeckId) {
  const group = new Group()
  group.position.set(platterCenter.x, slipmatTop, platterCenter.z)
  const thick = recordTop - slipmatTop
  const edge = new Mesh(
    turned(
      [
        [recordRadius - 0.6, 0],
        [recordRadius - 0.08, 0.02],
        [recordRadius, 0.06],
        [recordRadius, thick - 0.05],
        [recordRadius - 0.06, thick],
      ],
      180,
    ),
    m.gloss,
  )
  const face = new Mesh(flat(new CircleGeometry(recordRadius - 0.06, 180)), m.records[id].vinyl.material)
  face.position.y = thick
  const label = new Mesh(flat(new CircleGeometry(labelRadius, 96)), m.records[id].label.material)
  label.position.y = thick + 0.012
  label.receiveShadow = true
  face.receiveShadow = true
  group.add(edge, face, label)
  return group
}

function spindle(m: Materials) {
  const batch = createBatch()
  batch.add(
    m.felt,
    turned(
      [
        [recordRadius - 0.4, 0],
        [recordRadius - 0.4, slipmatTop - platterTop],
        [0, slipmatTop - platterTop],
      ],
      128,
    ),
    0,
    platterTop,
    0,
  )
  batch.add(
    m.chrome,
    turned(
      [
        [0.36, 0],
        [0.36, 1.1],
        [0.3, 1.42],
        [0.16, 1.6],
        [0, 1.64],
      ],
      32,
    ),
    0,
    recordTop - 0.1,
    0,
  )
  const group = new Group()
  group.position.set(platterCenter.x, 0, platterCenter.z)
  batch.into(group)
  return group
}

function pitchCap(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  batch.add(m.steel, brick(0.4, 1.1, 0.9), 0, -0.3, 0)
  batch.add(
    m.body,
    drawnOut(
      [
        [-1.05, 0],
        [1.05, 0],
        [0.92, 0.86],
        [0.42, 0.72],
        [0, 0.68],
        [-0.42, 0.72],
        [-0.92, 0.86],
      ],
      3.5,
      0.1,
    ),
    0,
    0.12,
    0,
  )
  batch.add(m.white, brick(3.1, 0.03, 0.12), 0, 0.8, 0)
  batch.into(group, false)
  group.position.set(pitchSlot.x, top, pitchSlot.z)
  return group
}

function cables(m: Materials) {
  const batch = createBatch()
  const leads = [
    { from: -9, to: -22, z: -36, radius: 0.34 },
    { from: 6, to: 14, z: -37, radius: 0.24 },
    { from: 7, to: 16.5, z: -38, radius: 0.24 },
  ]
  for (const { from, to, z, radius } of leads) {
    const path = new CatmullRomCurve3([
      new Vector3(from, 3.4, -depth / 2 + 0.5),
      new Vector3(from, 3.2, -depth / 2 - 1.6),
      new Vector3(from + (to - from) * 0.1, radius, -depth / 2 - 5),
      new Vector3(from + (to - from) * 0.55, radius, (z - depth / 2) / 2 - 2),
      new Vector3(to, radius, z),
      new Vector3(to + 1, -4, -42.5),
    ])
    batch.add(m.rubber, new TubeGeometry(path, 60, radius, 10))
    batch.add(
      m.steel,
      turned(
        [
          [radius * 1.3, 0],
          [radius * 1.9, 0.2],
          [radius * 1.9, 1.8],
          [0, 1.9],
        ],
        20,
      ).rotateX(-Math.PI / 2),
      from,
      3.4,
      -depth / 2 + 0.2,
    )
  }
  return batch
}

export { cables, pitchCap, record, spindle }
