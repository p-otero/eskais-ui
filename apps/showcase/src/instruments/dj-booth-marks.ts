import type { BoothWall, BoothWallPaint } from "@/components/ui/dj-booth-room-wall"

import symbol from "../../../site/src/brand/eskais-symbol.svg?raw"

type Point = readonly [number, number]
type Letter = { strokes: readonly (readonly Point[])[]; dots?: readonly Point[]; advance: number }

const letterS: Letter = {
  strokes: [
    [
      [0.72, -0.88],
      [0.45, -1.02],
      [0.12, -0.86],
      [0.22, -0.56],
      [0.56, -0.44],
      [0.72, -0.18],
      [0.42, 0.02],
      [0.02, -0.12],
    ],
  ],
  advance: 0.86,
}

const word: readonly Letter[] = [
  {
    strokes: [
      [
        [0.08, -0.5],
        [0.78, -0.52],
        [0.7, -0.9],
        [0.38, -1.02],
        [0.06, -0.72],
        [0.06, -0.28],
        [0.36, 0.02],
        [0.8, -0.12],
      ],
    ],
    advance: 0.92,
  },
  letterS,
  {
    strokes: [
      [
        [0.1, -1.75],
        [0.1, 0],
      ],
      [
        [0.7, -1],
        [0.14, -0.45],
        [0.72, 0],
      ],
    ],
    advance: 0.86,
  },
  {
    strokes: [
      [
        [0.72, -0.8],
        [0.42, -1.02],
        [0.06, -0.62],
        [0.16, -0.06],
        [0.48, 0],
        [0.72, -0.38],
      ],
      [
        [0.74, -1.02],
        [0.74, -0.18],
        [0.9, 0],
      ],
    ],
    advance: 1.02,
  },
  {
    strokes: [
      [
        [0.16, -1],
        [0.16, -0.12],
        [0.32, 0],
      ],
    ],
    dots: [[0.16, -1.42]],
    advance: 0.5,
  },
  letterS,
]

const symbolPath = / d="([^"]+)"/.exec(symbol)?.[1] ?? ""
const symbolStroke = Number(/stroke-width="([^"]+)"/.exec(symbol)?.[1] ?? 0)
const [symbolWidth = 1, symbolHeight = 1] = (/viewBox="0 0 ([^"]+)"/.exec(symbol)?.[1] ?? "").split(" ").map(Number)

const ink = "17 17 19"

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return ((state >>> 8) & 0xffff) / 0x10000
  }
}

function smooth(points: readonly Point[], steps = 10): Point[] {
  if (points.length < 3) return [...points]
  const at = (index: number) => points[Math.min(points.length - 1, Math.max(0, index))] ?? [0, 0]
  const out: Point[] = []
  for (let index = 0; index < points.length - 1; index++) {
    const [p0, p1, p2, p3] = [at(index - 1), at(index), at(index + 1), at(index + 2)]
    for (let step = 0; step < steps; step++) {
      const t = step / steps
      const t2 = t * t
      const t3 = t2 * t
      const along = (axis: 0 | 1) =>
        0.5 *
        (2 * p1[axis] +
          (p2[axis] - p0[axis]) * t +
          (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2 +
          (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t3)
      out.push([along(0), along(1)])
    }
  }
  out.push(at(points.length - 1))
  return out
}

function sprayWord(context: CanvasRenderingContext2D, wall: BoothWall) {
  const random = seeded(11)
  const unit = 10 * wall.scale
  const width = 0.2 * unit
  const origin = { x: wall.x(12), y: wall.y(-12) }
  const place = ([x, y]: Point, shift: number, lift: number): Point => [
    origin.x + (shift + x - y * 0.2) * unit,
    origin.y + (y + lift) * unit,
  ]
  const strokes: Point[][] = []
  const dots: Point[] = []
  let shift = 0
  for (const letter of word) {
    const lift = (random() - 0.5) * 0.08
    for (const stroke of letter.strokes) strokes.push(smooth(stroke).map((point) => place(point, shift, lift)))
    for (const dot of letter.dots ?? []) dots.push(place(dot, shift, lift))
    shift += letter.advance
  }
  const trace = (points: readonly Point[]) => {
    context.beginPath()
    for (const [index, [x, y]] of points.entries()) {
      if (index === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
  }
  context.save()
  context.lineCap = "round"
  context.lineJoin = "round"
  for (const [scale, alpha] of [
    [2.6, 0.035],
    [1.8, 0.06],
    [1.3, 0.12],
    [1, 0.9],
  ] as const) {
    context.strokeStyle = `rgb(${ink} / ${String(alpha)})`
    context.fillStyle = context.strokeStyle
    context.lineWidth = width * scale
    for (const stroke of strokes) {
      trace(stroke)
      context.stroke()
    }
    for (const [x, y] of dots) {
      context.beginPath()
      context.arc(x, y, width * scale * 0.62, 0, Math.PI * 2)
      context.fill()
    }
  }
  for (const stroke of strokes)
    for (const [x, y] of stroke) {
      if (random() > 0.5) continue
      const angle = random() * Math.PI * 2
      const reach = width * (0.6 + random() * random() * 1.2)
      context.fillStyle = `rgb(${ink} / ${String(0.15 + random() * 0.35)})`
      context.fillRect(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, 1, 1)
    }
  const lows = strokes
    .map((stroke) => stroke.reduce((low, point) => (point[1] > low[1] ? point : low)))
    .filter((_, index) => index % 3 === 1)
  for (const [x, y] of lows) {
    const length = (1.5 + random() * 5) * wall.scale
    const run = width * 0.32
    context.strokeStyle = `rgb(${ink} / 0.85)`
    context.fillStyle = context.strokeStyle
    context.lineWidth = run
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + run * 0.2, y + length)
    context.stroke()
    context.beginPath()
    context.ellipse(x + run * 0.2, y + length, run * 0.8, run * 1.1, 0, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

function symbolSticker(context: CanvasRenderingContext2D, wall: BoothWall) {
  const size = 12 * wall.scale
  const half = size / 2
  const radius = size * 0.12
  context.save()
  context.translate(wall.x(-60), wall.y(-5))
  context.rotate(-0.12)
  context.fillStyle = "rgb(0 0 0 / 0.18)"
  context.beginPath()
  context.roundRect(-half + 1.5, -half + 2.5, size, size, radius)
  context.fill()
  context.fillStyle = `rgb(${ink})`
  context.beginPath()
  context.roundRect(-half, -half, size, size, radius)
  context.fill()
  context.save()
  const inner = (size * 0.72) / symbolWidth
  context.scale(inner, inner)
  context.translate(-symbolWidth / 2, -symbolHeight / 2)
  const mark = new Path2D(symbolPath)
  context.fillStyle = "#fff"
  context.strokeStyle = "#fff"
  context.lineWidth = symbolStroke
  context.lineJoin = "round"
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- a canvas fills a Path2D, not an array
  context.fill(mark)
  if (symbolStroke > 0) context.stroke(mark)
  context.restore()
  const fold = size * 0.16
  context.fillStyle = "#fff"
  context.beginPath()
  context.moveTo(-half, half - fold)
  context.lineTo(-half, half)
  context.lineTo(-half + fold, half)
  context.closePath()
  context.fill()
  context.fillStyle = "rgb(160 160 158)"
  context.beginPath()
  context.moveTo(-half, half - fold)
  context.lineTo(-half + fold * 0.92, half - fold * 0.92)
  context.lineTo(-half + fold, half)
  context.closePath()
  context.fill()
  context.restore()
}

/** The showcase's marks on the booth's wall: "eskais" sprayed above the right deck, the symbol stuck by a tube. */
const paintEskais: BoothWallPaint = (context, wall) => {
  sprayWord(context, wall)
  symbolSticker(context, wall)
}

export { paintEskais }
