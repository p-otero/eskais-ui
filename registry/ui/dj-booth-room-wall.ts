/** The set behind the booth: none (the dark studio) or a room of white tiles. */
export const BoothRoom = { none: "none", tiles: "tiles" } as const
export type BoothRoom = (typeof BoothRoom)[keyof typeof BoothRoom]

/** What the booth's scene is built from: the room, and whether marks for its back wall are on their way. */
type BoothSetup = { room: BoothRoom; marks: boolean }

/** The room's back wall as a picture: its size in pixels, and where a point on the wall lands on it. */
type BoothWall = {
  width: number
  height: number
  /** Pixels per centimetre. */
  scale: number
  /** The column of a point `x` centimetres right of the booth's middle (left is negative). */
  x: (centimetres: number) => number
  /** The row of a point `y` centimetres above the table's top. */
  y: (centimetres: number) => number
}

/**
 * Paints marks on the room's back wall (graffiti, a sign, a sticker) on a clear canvas the size of `wall`. The booth
 * wears them a little and lays them on the tiles under the room's light.
 */
type BoothWallPaint = (context: CanvasRenderingContext2D, wall: BoothWall) => void

/** The back wall in the scene, in centimetres: `z` behind the table's middle, `width` and `height` from the floor. */
const backWall = { z: -62, width: 300, height: 300 }
/** The band of the wall the cameras can show, in centimetres above the table, from the floor up: above it the top row is stretched. */
const shownWall = { bottom: -92, top: 70 }
const wallPixelWidth = 1536
const wallScale = wallPixelWidth / backWall.width

const boothWall: BoothWall = {
  width: wallPixelWidth,
  height: Math.round((shownWall.top - shownWall.bottom) * wallScale),
  scale: wallScale,
  x: (centimetres) => (centimetres + backWall.width / 2) * wallScale,
  y: (centimetres) => (shownWall.top - centimetres) * wallScale,
}

function hashed(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return ((state >>> 8) & 0xffff) / 0x10000
  }
}

function wear(context: CanvasRenderingContext2D, { width, height, scale }: BoothWall) {
  const random = hashed(7)
  context.save()
  context.globalCompositeOperation = "destination-out"
  context.fillStyle = "rgb(0 0 0 / 0.1)"
  context.fillRect(0, 0, width, height)
  for (let index = 0; index < (width * height) / 900; index++) {
    context.fillStyle = `rgb(0 0 0 / ${String(0.25 + random() * 0.6)})`
    const size = 0.6 + random() * random() * 3.2
    context.fillRect(random() * width, random() * height, size, size)
  }
  context.lineCap = "round"
  for (let index = 0; index < 40; index++) {
    context.strokeStyle = `rgb(0 0 0 / ${String(0.08 + random() * 0.18)})`
    context.lineWidth = (0.3 + random() * 1.4) * scale
    const x = random() * width
    const y = height * (0.35 + random() * 0.6)
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + (random() - 0.5) * 30 * scale, y + (random() - 0.5) * 3 * scale)
    context.stroke()
  }
  context.restore()
}

/** Paints the marks on a clear canvas the size of the wall and wears them, for the scene to lay on its tiles. */
function drawWallMarks(paint: BoothWallPaint) {
  const canvas = document.createElement("canvas")
  canvas.width = boothWall.width
  canvas.height = boothWall.height
  const context = canvas.getContext("2d")
  if (!context) return canvas
  context.save()
  try {
    paint(context, boothWall)
  } catch (error) {
    reportError(error)
  }
  context.restore()
  wear(context, boothWall)
  return canvas
}

export { backWall, boothWall, drawWallMarks, shownWall }
export type { BoothSetup, BoothWall, BoothWallPaint }
