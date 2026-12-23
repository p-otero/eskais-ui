import {
  CatmullRomCurve3,
  CircleGeometry,
  Curve,
  Group,
  RingGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from "three"

import { phonesJack } from "@/components/ui/dj-booth-desk"
import type { Materials } from "@/components/ui/dj-booth-materials"
import { brick, createBatch, roundHole, slab, turned } from "@/components/ui/dj-booth-shapes"
import { table } from "@/components/ui/dj-booth-view"

class CoiledCable extends Curve<Vector3> {
  private readonly path: CatmullRomCurve3
  private readonly turns: number
  private readonly radius: number

  constructor(path: CatmullRomCurve3, turns: number, radius: number) {
    super()
    this.path = path
    this.turns = turns
    this.radius = radius
  }

  override getPoint(at: number, target = new Vector3()) {
    this.path.getPointAt(at, target)
    const along = this.path.getTangentAt(at)
    const side = new Vector3(0, 1, 0).cross(along).normalize()
    const over = along.clone().cross(side)
    const wound = Math.min(1, Math.max(0, Math.min(at - 0.12, 0.9 - at) * 14))
    const angle = at * this.turns * Math.PI * 2
    return target
      .addScaledVector(side, Math.cos(angle) * this.radius * wound)
      .addScaledVector(over, (Math.sin(angle) + 1) * this.radius * wound)
  }
}

const phonesAt = { x: 29, z: 30.5, turn: -0.42 }

function phones(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  const reach = 8.4
  for (const side of [-1, 1]) {
    const x = side * reach
    batch.add(
      m.gloss,
      turned(
        [
          [0, 0.3],
          [2.6, 0.3],
          [3.5, 0.55],
          [4, 1.1],
          [4.1, 1.8],
          [3.9, 2.3],
          [0, 2.3],
        ],
        64,
      ),
      x,
      0,
      5.4,
    )
    batch.add(
      m.satin,
      turned(
        [
          [4.06, 1.36],
          [4.16, 1.42],
          [4.16, 1.62],
          [4.06, 1.68],
        ],
        64,
      ),
      x,
      0,
      5.4,
    )
    batch.add(m.leather, new TorusGeometry(3, 1.08, 20, 56).rotateX(Math.PI / 2).scale(1, 0.86, 1), x, 2.9, 5.4)
    batch.add(
      m.felt,
      turned(
        [
          [0, 0],
          [2.4, 0],
          [2.4, 0.1],
        ],
        40,
      ),
      x,
      2.5,
      5.4,
    )
    batch.add(
      m.satin,
      slab({ width: 0.5, depth: 4.4, height: 1.15, corner: 0.2, bevel: 0.1 }),
      x + side * 0.1,
      1.1,
      -0.2,
    )
    batch.add(
      m.gloss,
      turned(
        [
          [0, 0],
          [0.75, 0],
          [0.8, 0.1],
          [0.8, 1.9],
          [0.7, 2],
          [0, 2],
        ],
        32,
      ),
      x,
      0.6,
      1.6,
    )
  }
  const arc: Vector3[] = []
  for (let step = 0; step <= 16; step++) {
    const angle = Math.PI * (1 + step / 16)
    arc.push(new Vector3(Math.cos(angle) * reach, 1.7, -2.4 + Math.sin(angle) * 8.8))
  }
  const band = new CatmullRomCurve3(arc)
  batch.add(m.gloss, new TubeGeometry(band, 64, 0.62, 12).translate(0, -1.7, 0).scale(1, 2, 1), 0, 1.7, 0)
  const cushion = new CatmullRomCurve3(arc.slice(3, -3))
  batch.add(
    m.leather,
    new TubeGeometry(cushion, 48, 0.95, 14).translate(0, -1.7, 0.5).scale(0.95, 1.35, 0.95),
    0,
    1.7,
    0,
  )
  batch.into(group)
  group.position.set(phonesAt.x, table.top, phonesAt.z)
  group.rotation.y = phonesAt.turn
  return group
}

function phonesCable(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  const cup = new Vector3(-8.4, 0.5, 9.4).applyAxisAngle(new Vector3(0, 1, 0), phonesAt.turn)
  const path = new CatmullRomCurve3([
    new Vector3(phonesJack.x, phonesJack.y, phonesJack.z + 2),
    new Vector3(phonesJack.x + 0.2, phonesJack.y - 1.4, phonesJack.z + 4.2),
    new Vector3(phonesJack.x + 0.2, 0.4, phonesJack.z + 5),
    new Vector3(phonesJack.x - 2.6, 0.4, phonesJack.z + 8.4),
    new Vector3(phonesJack.x - 5, 0.4, phonesJack.z + 12.6),
    new Vector3(phonesJack.x - 0.4, 0.4, phonesJack.z + 16.4),
    new Vector3(phonesAt.x + cup.x - 1.6, 0.4, phonesAt.z + cup.z + 1.4),
    new Vector3(phonesAt.x + cup.x, 0.8, phonesAt.z + cup.z),
  ])
  batch.add(m.rubber, new TubeGeometry(new CoiledCable(path, 62, 0.42), 1500, 0.15, 7))
  const plug = turned(
    [
      [0, 0],
      [0.3, 0],
      [0.34, 0.1],
      [0.42, 0.5],
      [0.42, 2],
      [0.3, 2.3],
      [0.18, 2.9],
      [0, 2.9],
    ],
    28,
  )
  batch.add(m.satin, plug.rotateX(Math.PI / 2), phonesJack.x, phonesJack.y, phonesJack.z - 0.1)
  batch.into(group)
  return group
}

function sleeve(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  batch.add(
    m.card,
    slab({
      width: 31.4,
      depth: 31.4,
      height: 0.34,
      corner: 0.12,
      bevel: 0.08,
      steps: 24,
      holes: [roundHole({ x: 0, z: 0 }, 5.1)],
    }),
    0,
    0,
    0,
  )
  batch.add(m.gunmetal, new CircleGeometry(4.9, 64).rotateX(-Math.PI / 2), 0, 0.2, 0)
  batch.add(m.red, new RingGeometry(0.42, 4.6, 64).rotateX(-Math.PI / 2), 0, 0.27, 0)
  batch.into(group)
  group.position.set(-47, table.top, 35.5)
  group.rotation.y = 0.13
  return group
}

/** The table the booth stands on, and what a DJ leaves on it: the phones on their coiled cable and a sleeve. */
function tableTop(m: Materials) {
  const group = new Group()
  const batch = createBatch()
  batch.add(
    m.table,
    slab({ width: table.width, depth: table.depth, height: 4, corner: 0.8, bevel: 0.25 }),
    0,
    table.top - 4,
    table.z,
  )
  batch.add(m.gunmetal, brick(table.width - 1, 3.2, 0.3), 0, table.top - 2.1, table.z + table.depth / 2 + 0.1)
  batch.into(group)
  group.add(phones(m), phonesCable(m), sleeve(m))
  return group
}

export { tableTop }
