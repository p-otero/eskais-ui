import type { SectionKind, TrackMap } from "@/components/ui/dj-booth-map"
import { voiceLevel } from "@/components/ui/dj-booth-voice"
import type { TrackWave } from "@/components/ui/dj-booth-wave"
import { EventKind } from "@/components/ui/dj-booth-events"

type Context = CanvasRenderingContext2D

const bandColours = { low: [255, 77, 58], mid: [255, 194, 58], high: [74, 217, 255] } as const

const sectionShade = ["rgb(255 255 255 / 0.07)", "rgb(255 255 255 / 0.03)"] as const
const ink = "rgb(250 250 250)"
const quietInk = "rgb(212 212 216)"
const rule = "rgb(255 255 255 / 0.14)"
const planInk = "rgb(196 181 253)"
const voiceInk = (voice: number) => `rgb(249 168 212 / ${String(Math.round(voice * 100) / 100)})`
const voiceBand = 2
const labelBand = 13

function blend(low: number, mid: number, high: number, alpha = 1) {
  const sum = low + mid + high || 1
  const channel = (index: 0 | 1 | 2) =>
    Math.round((bandColours.low[index] * low + bandColours.mid[index] * mid + bandColours.high[index] * high) / sum)
  return `rgb(${String(channel(0))} ${String(channel(1))} ${String(channel(2))} / ${String(alpha)})`
}

type Size = { width: number; height: number }

/**
 * Sizes a canvas's backing store to `size` (its box, as a ResizeObserver measured it) at the device's pixel ratio, and
 * scales its context to CSS pixels.
 */
function fitCanvas(canvas: HTMLCanvasElement, { width, height }: Size) {
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1)
  const backing = { width: Math.round(width * ratio), height: Math.round(height * ratio) }
  if (canvas.width !== backing.width) canvas.width = backing.width
  if (canvas.height !== backing.height) canvas.height = backing.height
  const context = canvas.getContext("2d")
  context?.setTransform(ratio, 0, 0, ratio, 0, 0)
  return context ? { context, width, height } : null
}

function eventMark(context: Context, kind: EventKind, x: number, y: number) {
  context.beginPath()
  if (kind === EventKind.riser) {
    context.moveTo(x - 3, y)
    context.lineTo(x + 3, y)
    context.lineTo(x, y - 5)
  } else if (kind === EventKind.impact) {
    context.moveTo(x, y - 6)
    context.lineTo(x + 3, y - 3)
    context.lineTo(x, y)
    context.lineTo(x - 3, y - 3)
  } else if (kind === EventKind.gap) {
    context.rect(x - 1.5, y - 5, 3, 5)
  } else {
    context.arc(x, y - 2.5, 2, 0, Math.PI * 2)
  }
  context.fill()
}

type OverviewSetup = {
  map: TrackMap
  /** Bars of the record where the agent's plan sets a move. */
  planBars: readonly number[]
  sectionNames: Record<SectionKind, string>
  font: string
}

/**
 * Draws a whole record from its map: section blocks named along the top, each bar coloured by its lows, mids and
 * highs and as tall as it's loud, a thin band over the bars where a voice sings or speaks, the map's events along the
 * bottom and the plan's moves as diamonds. The playhead is
 * drawn apart from it, so this runs only when the record, the plan or the size changes.
 */
function drawOverview(canvas: HTMLCanvasElement, size: Size, { map, planBars, sectionNames, font }: OverviewSetup) {
  const fitted = fitCanvas(canvas, size)
  if (!fitted) return
  const { context, width, height } = fitted
  context.clearRect(0, 0, width, height)
  const count = map.bars.length
  if (count === 0) return
  const barWidth = width / count
  const top = labelBand
  const span = height - top - 7
  const middle = top + span / 2
  context.font = `600 9px ${font}`
  context.textBaseline = "alphabetic"
  map.sections.forEach((section, index) => {
    const from = (section.from - 1) * barWidth
    const to = section.to * barWidth
    context.fillStyle = sectionShade[index % 2]!
    context.fillRect(from, top, to - from, span)
    context.fillStyle = rule
    context.fillRect(from, 0, 1, height)
    const name = sectionNames[section.kind]
    if (to - from > context.measureText(name).width + 6) {
      context.fillStyle = quietInk
      context.fillText(name, from + 3, 9)
    }
  })
  map.bars.forEach((bar, index) => {
    const half = Math.max(0.5, (bar.loudness * span) / 2)
    context.fillStyle = blend(bar.low, bar.mid, bar.high)
    context.fillRect(index * barWidth, middle - half, Math.max(1, barWidth - 0.4), half * 2)
    if (bar.voice !== null && bar.voice >= voiceLevel) {
      context.fillStyle = voiceInk(bar.voice)
      context.fillRect(index * barWidth, top, barWidth, voiceBand)
    }
  })
  context.fillStyle = ink
  for (const event of map.events) eventMark(context, event.kind, (event.bar - 0.5) * barWidth, height)
  context.fillStyle = planInk
  for (const bar of planBars) {
    const x = (bar - 1) * barWidth
    context.beginPath()
    context.moveTo(x, top - 4)
    context.lineTo(x + 3.5, top - 0.5)
    context.lineTo(x, top + 3)
    context.lineTo(x - 3.5, top - 0.5)
    context.fill()
  }
}

/** One record in the zoomed view: its waveform, where it plays now (seconds into it) and its own tempo and first beat. */
type ZoomLane = { wave: TrackWave; position: number; bpm: number; firstBeat: number } | null

/**
 * Draws both records a few beats either side of now, each in its own lane on its own beat grid, so their kicks line
 * up on screen when they line up in the room: `beats` beats either side of the centre line.
 */
function drawZoom(context: Context, { width, height }: Size, lanes: readonly [ZoomLane, ZoomLane], beats: number) {
  context.clearRect(0, 0, width, height)
  const laneHeight = height / 2
  const beatWidth = width / (beats * 2)
  lanes.forEach((lane, index) => {
    const centre = laneHeight * index + laneHeight / 2
    const reach = laneHeight / 2 - 3
    if (!lane) {
      context.fillStyle = rule
      context.fillRect(0, centre, width, 1)
      return
    }
    const beatSeconds = 60 / lane.bpm
    const xOf = (seconds: number) => width / 2 + ((seconds - lane.position) / beatSeconds) * beatWidth
    const firstShown = Math.floor((lane.position - lane.firstBeat) / beatSeconds - beats - 1)
    for (let beat = firstShown; beat <= firstShown + beats * 2 + 2; beat++) {
      const x = xOf(lane.firstBeat + beat * beatSeconds)
      context.fillStyle = beat % 4 === 0 ? "rgb(255 255 255 / 0.22)" : "rgb(255 255 255 / 0.07)"
      context.fillRect(Math.round(x), laneHeight * index, 1, laneHeight)
    }
    const { wave } = lane
    const slotWidth = (wave.slotSeconds / beatSeconds) * beatWidth
    const from = Math.max(0, Math.floor((lane.position - beats * beatSeconds - wave.start) / wave.slotSeconds))
    const to = Math.min(
      wave.low.length,
      Math.ceil((lane.position + beats * beatSeconds - wave.start) / wave.slotSeconds),
    )
    const layers = [
      { levels: wave.low, colour: bandColours.low, scale: 1, alpha: 0.95 },
      { levels: wave.mid, colour: bandColours.mid, scale: 0.78, alpha: 0.85 },
      { levels: wave.high, colour: bandColours.high, scale: 0.55, alpha: 0.85 },
    ]
    for (const layer of layers) {
      const [red, green, blue] = layer.colour
      context.fillStyle = `rgb(${String(red)} ${String(green)} ${String(blue)} / ${String(layer.alpha)})`
      context.beginPath()
      for (let slot = from; slot < to; slot++) {
        const half = (layer.levels[slot]! / 255) * reach * layer.scale
        if (half < 0.5) continue
        context.rect(xOf(wave.start + slot * wave.slotSeconds), centre - half, slotWidth + 0.35, half * 2)
      }
      context.fill()
    }
  })
  context.fillStyle = ink
  context.fillRect(Math.round(width / 2) - 1, 0, 2, height)
}

export { drawOverview, drawZoom, fitCanvas }
export type { Size, ZoomLane }
