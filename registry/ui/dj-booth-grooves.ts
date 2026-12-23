import type { TrackWave } from "@/components/ui/dj-booth-wave"

/** Where a record's music starts and ends, as shares of its radius: the arm's needle travels between them. */
const grooveSpan = { from: 0.96, to: 0.36 }
const groovePixels = 1024

/** How loud a record is from its first groove (0) to its last one (1), from 0 to 1. */
type GrooveLevels = (at: number) => number

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return ((state >>> 8) & 0xffff) / 0x10000
  }
}

/** Grooves for a record whose music isn't read yet: loud parts and breaks of a made-up track. */
function pressedLevels(seed: number): GrooveLevels {
  const random = seeded(seed)
  const parts: { until: number; level: number }[] = []
  let until = 0
  while (until < 1) {
    until += 0.03 + random() * 0.11
    parts.push({ until, level: random() > 0.72 ? 0.15 + random() * 0.2 : 0.6 + random() * 0.4 })
  }
  return (at) => parts.find((part) => at <= part.until)?.level ?? 0.5
}

/** A record's own grooves: its waveform, so a break shows as a darker band where the needle will reach it. */
function waveLevels({ low, mid, high }: TrackWave): GrooveLevels {
  const count = low.length
  const totals = new Float64Array(count + 1)
  for (let slot = 0; slot < count; slot++)
    totals[slot + 1] = totals[slot]! + low[slot]! * 0.62 + mid[slot]! * 0.26 + high[slot]! * 0.12
  const window = Math.max(16, Math.round(count / 300))
  const meanFrom = (slot: number) => {
    const from = Math.max(0, Math.min(count - 1, slot - window))
    const to = Math.min(count, from + window * 2)
    return (totals[to]! - totals[from]!) / Math.max(1, to - from)
  }
  let loudest = 1
  for (let slot = 0; slot < count; slot += window) loudest = Math.max(loudest, meanFrom(slot))
  return (at) => (count === 0 ? 0.5 : Math.min(1, meanFrom(Math.floor(at * count)) / loudest) ** 1.4)
}

/**
 * Draws a record's grooves as a strip one pixel high, from its middle to its edge: red is how loud each groove is,
 * green where there is one, blue how each differs from the next.
 */
function drawGrooves(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  levels: GrooveLevels,
  seed: number,
) {
  const random = seeded(seed + 71)
  const image = context.createImageData(groovePixels, 1)
  for (let index = 0; index < groovePixels; index++) {
    const radius = (index + 0.5) / groovePixels
    const played = (grooveSpan.from - radius) / (grooveSpan.from - grooveSpan.to)
    const grooved = played >= 0 && played <= 1
    image.data[index * 4] = grooved ? Math.min(255, levels(played) * 225 + random() * 30) : 0
    image.data[index * 4 + 1] = grooved ? 255 : 0
    image.data[index * 4 + 2] = random() * 255
    image.data[index * 4 + 3] = 255
  }
  context.putImageData(image, 0, 0)
}

export { drawGrooves, groovePixels, grooveSpan, pressedLevels, waveLevels }
export type { GrooveLevels }
