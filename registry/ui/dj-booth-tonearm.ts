import { CubicBezierCurve3, CurvePath, Group, LineCurve3, TubeGeometry, Vector3 } from "three"

import type { Materials } from "@/components/ui/dj-booth-materials"
import { brick, createBatch, drawnOut, ridged, rod, slab, turned, type Batch } from "@/components/ui/dj-booth-shapes"
import { armHeight, armLength, armPivot, armRest, recordTop, turntable } from "@/components/ui/dj-booth-view"

const { top } = turntable
const headAngle = 0.384
const tip = armLength
const drop = armHeight - recordTop

const alongHead = (back: number, y: number) =>
  new Vector3(Math.sin(headAngle) * back, y, tip - Math.cos(headAngle) * back)

function armPath() {
  const joint = alongHead(5.1, 0)
  const bend = alongHead(8, 0)
  const lead = alongHead(12.4, 0)
  const path = new CurvePath<Vector3>()
  path.add(new LineCurve3(new Vector3(0, 0, -1), new Vector3(0, 0, 6.2)))
  path.add(new CubicBezierCurve3(new Vector3(0, 0, 6.2), new Vector3(0, 0, 9.6), lead, bend))
  path.add(new LineCurve3(bend, joint))
  return path
}

function head(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  batch.add(
    m.satin,
    turned(
      [
        [0, 0],
        [0.42, 0],
        [0.46, 0.08],
        [0.46, 1],
        [0.4, 1.1],
        [0, 1.1],
      ],
      32,
    ).rotateX(-Math.PI / 2),
    0,
    0,
    -4,
  )
  batch.add(m.gloss, slab({ width: 1.75, depth: 3.5, height: 0.28, corner: 0.35, bevel: 0.07 }), 0, 0.02, -1.6)
  batch.add(m.gloss, slab({ width: 1.1, depth: 1.4, height: 0.42, corner: 0.2, bevel: 0.08 }), 0, -0.06, -3)
  for (const x of [-0.5, 0.5])
    batch.add(
      m.chrome,
      turned(
        [
          [0, 0.12],
          [0.13, 0.12],
          [0.16, 0.08],
          [0.16, 0],
        ],
        16,
      ),
      x,
      0.3,
      -1.1,
    )
  const lift = new CubicBezierCurve3(
    new Vector3(0.8, 0.12, -1.5),
    new Vector3(1.6, 0.1, -1.5),
    new Vector3(1.9, 0.1, -1.1),
    new Vector3(2.15, 0.62, -0.7),
  )
  batch.add(m.chrome, new TubeGeometry(lift, 16, 0.075, 8))
  batch.add(
    m.gloss,
    drawnOut(
      [
        [-2.3, 0],
        [0.12, 0],
        [0.12, -0.5],
        [-0.5, -1.05],
        [-1.9, -1.05],
        [-2.3, -0.8],
      ],
      1.5,
      0.06,
    ),
  )
  batch.add(
    m.red,
    drawnOut(
      [
        [-0.7, -1],
        [0.16, -0.62],
        [0.24, -1.1],
        [-0.05, -1.5],
        [-0.75, -1.42],
      ],
      0.92,
      0.05,
    ),
  )
  batch.add(m.white, brick(0.05, 0.42, 0.04), 0, -1.2, 0.262)
  const needle = turned(
    [
      [0, 0],
      [0.05, 0.26],
      [0.05, 0.5],
      [0, 0.5],
    ],
    8,
  )
  batch.add(m.chrome, needle, 0, -drop, 0)
  batch.add(m.satin, rod(0.035, 0.9, 8).rotateX(Math.PI / 2 - 0.42), 0, -drop + 0.62, -0.42)
  for (const [index, material] of [m.red, m.white, m.chrome, m.dark].entries()) {
    const x = (index - 1.5) * 0.22
    const wire = new CubicBezierCurve3(
      new Vector3(x * 0.8, 0.02, -3.4),
      new Vector3(x * 1.6, -0.5, -3.1),
      new Vector3(x * 1.4, -0.55, -2.8),
      new Vector3(x, -0.42, -2.28),
    )
    batch.add(material, new TubeGeometry(wire, 10, 0.045, 6))
  }
  batch.into(group, false)
  group.position.set(0, 0, tip)
  group.rotation.y = -headAngle
  return group
}

/** The part that swings: weight, bearing, tube, head and needle, whose tip rests on the record at `armLength`. */
function tonearm(m: Materials) {
  const arm = new Group()
  arm.rotation.order = "YXZ"
  arm.position.set(armPivot.x, armHeight, armPivot.z)
  const batch = createBatch()
  batch.add(m.chrome, new TubeGeometry(armPath(), 96, 0.46, 20))
  batch.add(m.satin, rod(0.4, 4.4, 24).rotateX(Math.PI / 2), 0, 0, -3)
  batch.add(
    m.satin,
    ridged(
      [
        [0, 0],
        [1.36, 0],
        [1.5, 0.12],
        [1.5, 1.95],
        [1.36, 2.1],
        [0, 2.1],
      ],
      60,
      0.05,
      0.3,
      1.8,
    ).rotateX(-Math.PI / 2),
    0,
    0,
    -3.4,
  )
  batch.add(
    m.body,
    turned(
      [
        [0, 0],
        [1.32, 0],
        [1.42, 0.08],
        [1.42, 0.62],
        [1.32, 0.7],
        [0, 0.7],
      ],
      64,
    ).rotateX(-Math.PI / 2),
    0,
    0,
    -2.6,
  )
  for (let mark = 0; mark < 20; mark++) {
    const tick = brick(0.04, 0.02, mark % 5 === 0 ? 0.42 : 0.24)
    tick.translate(0, 1.43, 0).rotateZ((mark / 20) * Math.PI * 2)
    batch.add(m.white, tick, 0, 0, -2.95)
  }
  batch.add(m.satin, slab({ width: 1.5, depth: 1.9, height: 1.5, corner: 0.2, bevel: 0.1 }), 0, -0.75, 0)
  batch.add(m.chrome, rod(0.34, 2.8, 24).rotateZ(Math.PI / 2))
  batch.into(arm, false)
  arm.add(head(m))
  return arm
}

/** What holds the arm: a round base with its height ring, the yoke, the anti-skate dial, the cue lever and the rest. */
function armBase(m: Materials, batch: Batch) {
  const { x, z } = armPivot
  batch.add(
    m.satin,
    turned(
      [
        [0, 0.5],
        [4.5, 0.5],
        [4.62, 0.38],
        [4.62, 0],
      ],
      96,
    ),
    x,
    top,
    z,
  )
  batch.add(
    m.gunmetal,
    turned(
      [
        [0, 0.1],
        [4.1, 0.1],
        [4.1, 0],
      ],
      96,
    ),
    x,
    top + 0.45,
    z,
  )
  batch.add(
    m.satin,
    ridged(
      [
        [0, 0.95],
        [3.2, 0.95],
        [3.35, 0.8],
        [3.35, 0.1],
        [3.3, 0],
      ],
      90,
      0.05,
      0.12,
      0.78,
    ),
    x,
    top + 0.55,
    z,
  )
  batch.add(
    m.gloss,
    turned(
      [
        [0, 0.5],
        [2.5, 0.5],
        [2.62, 0.38],
        [2.62, 0],
      ],
      64,
    ),
    x,
    top + 1.45,
    z,
  )
  const post = armHeight - top - 1.9
  for (const side of [-1, 1])
    batch.add(
      m.satin,
      slab({ width: 0.62, depth: 1.7, height: post + 0.7, corner: 0.28, bevel: 0.09 }),
      x + side * 1.32,
      top + 1.9,
      z,
    )
  batch.add(m.satin, slab({ width: 3.2, depth: 1.7, height: 0.6, corner: 0.28, bevel: 0.09 }), x, top + 1.9, z)
  for (const side of [-1, 1])
    batch.add(
      m.chrome,
      turned(
        [
          [0, 0.16],
          [0.3, 0.16],
          [0.36, 0.1],
          [0.36, 0],
        ],
        24,
      ).rotateZ(-side * (Math.PI / 2)),
      x + side * 1.63,
      armHeight,
      z,
    )

  const dial = { x: x + 4.7, z: z + 3.4 }
  batch.add(
    m.body,
    ridged(
      [
        [0, 1.1],
        [0.95, 1.1],
        [1.1, 0.95],
        [1.1, 0.1],
        [1.2, 0],
      ],
      30,
      0.07,
      0.15,
      0.9,
    ),
    dial.x,
    top,
    dial.z,
  )
  batch.add(
    m.satin,
    turned(
      [
        [0, 0.05],
        [0.8, 0.05],
        [0.86, 0],
      ],
      40,
    ),
    dial.x,
    top + 1.1,
    dial.z,
  )
  batch.add(m.white, brick(0.09, 0.03, 0.5), dial.x, top + 1.17, dial.z - 0.45)

  const lever = { x: x + 3.1, z: z - 0.8 }
  batch.add(m.satin, rod(0.42, 2.4), lever.x, top + 1.6, lever.z)
  const handle = new CubicBezierCurve3(
    new Vector3(lever.x, top + 2.6, lever.z),
    new Vector3(lever.x + 0.6, top + 3.1, lever.z + 1),
    new Vector3(lever.x + 0.7, top + 3.1, lever.z + 2.2),
    new Vector3(lever.x + 0.7, top + 2.5, lever.z + 3.6),
  )
  batch.add(m.chrome, new TubeGeometry(handle, 20, 0.14, 10))
  batch.add(
    m.body,
    turned(
      [
        [0, 0],
        [0.24, 0.06],
        [0.28, 0.3],
        [0.24, 1.1],
        [0, 1.2],
      ],
      20,
    ).rotateX(1.9),
    lever.x + 0.7,
    top + 2.6,
    lever.z + 3.3,
  )
  batch.add(
    m.satin,
    slab({ width: 0.5, depth: 4.6, height: 0.22, corner: 0.1, bevel: 0.05 }).rotateY(0.9),
    x + 1.2,
    armHeight - 0.86,
    z + 3,
  )

  const rest = armHeight - top - 0.5
  batch.add(
    m.body,
    turned(
      [
        [0, 0.35],
        [0.8, 0.35],
        [0.95, 0.2],
        [0.95, 0],
      ],
      32,
    ),
    armRest.x,
    top,
    armRest.z,
  )
  batch.add(m.satin, rod(0.26, rest), armRest.x, top + rest / 2, armRest.z)
  batch.add(
    m.body,
    slab({ width: 1.7, depth: 0.7, height: 0.26, corner: 0.2, bevel: 0.06 }),
    armRest.x,
    armHeight - 0.74,
    armRest.z,
  )
  batch.add(
    m.body,
    slab({ width: 0.22, depth: 0.7, height: 1, corner: 0.08, bevel: 0.05 }),
    armRest.x - 0.72,
    armHeight - 0.62,
    armRest.z,
  )
  batch.add(
    m.body,
    slab({ width: 0.22, depth: 0.7, height: 0.7, corner: 0.08, bevel: 0.05 }),
    armRest.x + 0.72,
    armHeight - 0.62,
    armRest.z,
  )
}

export { armBase, tonearm }
