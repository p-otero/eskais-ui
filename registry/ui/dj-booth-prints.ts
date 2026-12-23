import { drawGrooves, groovePixels, waveLevels } from "@/components/ui/dj-booth-grooves"
import {
  bandIds,
  centerZ,
  channelX,
  crossfaderSlot,
  cueZ,
  deckIds,
  faderSlot,
  killOffset,
  knobIds,
  knobZ,
  mixer,
  pitchSlot,
  speedButtons,
  turntable,
  DeckPart,
  KnobId,
  type DeckId,
  type MasterControl,
} from "@/components/ui/dj-booth-view"
import type { TrackWave } from "@/components/ui/dj-booth-wave"

/** The words printed on the mixer. */
type BoothLegends = Record<KnobId | typeof DeckPart.kill | typeof DeckPart.cue | MasterControl, string> & {
  decks: Record<DeckId, string>
}

/** What a record's label says. */
type RecordLabel = { title: string; subtitle: string }

const faceWidth = mixer.width - 1.2
const faceDepth = mixer.depth - 1.2
const facePixelsPerCm = 54
const deckPixelsPerCm = 30
const labelPixels = 768
const speedMark = "33⅓"

type Context = CanvasRenderingContext2D

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  return canvas
}

function drawUpsideDown(context: Context, height: number) {
  context.translate(0, height)
  context.scale(1, -1)
}

const placed = (width: number, depth: number, scale: number) => ({
  x: (at: number) => (at + width / 2) * scale,
  z: (at: number) => (at + depth / 2) * scale,
})

function spaced(context: Context, centimetres: number) {
  // Workaround: older browsers and DOM typings lack a canvas's letterSpacing; the print only loses its spacing.
  if ("letterSpacing" in context) context.letterSpacing = `${String(centimetres)}px`
}

/** The mixer's silk-screened faceplate, upside down, as its texture reads it. */
function drawFaceplate(legends: BoothLegends, family: string) {
  const s = facePixelsPerCm
  const canvas = canvasOf(faceWidth * s, faceDepth * s)
  const context = canvas.getContext("2d")
  if (!context) return canvas
  const { x: px, z: pz } = placed(faceWidth, faceDepth, s)
  drawUpsideDown(context, canvas.height)
  context.fillStyle = "#1b1c1f"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.lineCap = "round"
  context.lineJoin = "round"

  const panel = (x: number, z: number, width: number, depth: number, fill: string, line = "#575c64") => {
    context.beginPath()
    context.roundRect(px(x - width / 2), pz(z - depth / 2), width * s, depth * s, 0.5 * s)
    context.fillStyle = fill
    context.fill()
    context.strokeStyle = line
    context.lineWidth = 0.045 * s
    context.stroke()
  }
  const text = (value: string, x: number, z: number, size: number, weight = 600, color = "#dde1e6") => {
    context.font = `${String(weight)} ${String(size * s)}px ${family}`
    context.fillStyle = color
    context.textAlign = "center"
    context.textBaseline = "middle"
    spaced(context, size * s * 0.06)
    context.fillText(value.toUpperCase(), px(x), pz(z))
  }
  const line = (fromX: number, fromZ: number, toX: number, toZ: number, width: number, color: string) => {
    context.strokeStyle = color
    context.lineWidth = width * s
    context.beginPath()
    context.moveTo(px(fromX), pz(fromZ))
    context.lineTo(px(toX), pz(toZ))
    context.stroke()
  }
  const dial = (x: number, z: number, radius: number, centred: boolean) => {
    for (let index = 0; index <= 10; index++) {
      const angle = ((index / 10 - 0.5) * 300 - 90) * (Math.PI / 180)
      const main = index === 0 || index === 10 || (centred && index === 5)
      const [along, across] = [Math.cos(angle), Math.sin(angle)]
      const to = radius + (main ? 0.46 : 0.28)
      line(
        x + along * radius,
        z + across * radius,
        x + along * to,
        z + across * to,
        main ? 0.09 : 0.05,
        main ? "#eef1f4" : "#9aa0a8",
      )
    }
  }

  for (const id of deckIds) {
    const x = channelX[id]
    const outward = Math.sign(x)
    panel(x, -1.85, 13.3, 34.1, "#232528")
    text(legends.decks[id], x + outward * 5.3, -17.5, 1.15, 800, "#ffffff")
    for (const knob of knobIds) {
      dial(x, knobZ[knob], knob === KnobId.trim ? 1.5 : knob === KnobId.filter ? 2.02 : 1.76, knob !== KnobId.trim)
      text(legends[knob], x - outward * 4.15, knobZ[knob], 0.6)
    }
    text(legends.kill, x + outward * killOffset, knobZ.hi - 1.5, 0.46, 600, "#ff8d80")
    for (const band of bandIds)
      line(x + outward * (killOffset - 1.05), knobZ[band], x + outward * 2.45, knobZ[band], 0.045, "#6b7079")
    text(legends.cue, x + outward * 2.6, cueZ, 0.56)
    for (let index = 0; index <= 10; index++) {
      const z = faderSlot.z + faderSlot.length / 2 - (index / 10) * faderSlot.length
      const main = index % 5 === 0
      const from = x + outward * 1.55
      line(from, z, from + outward * (main ? 0.85 : 0.5), z, main ? 0.08 : 0.05, main ? "#eef1f4" : "#9aa0a8")
      if (main) text(String(index), from + outward * 1.5, z, 0.5, 600, "#c5cad1")
    }
  }
  dial(0, centerZ.master, 1.7, false)
  text(legends.master, 0, centerZ.master + 2.75, 0.56)
  dial(0, centerZ.cueMix, 1.5, true)
  text(legends.cueMix, 0, centerZ.cueMix + 2.45, 0.46)
  dial(0, centerZ.phones, 1.5, false)
  text(legends.phones, 0, centerZ.phones + 2.45, 0.5)

  text(legends.crossfader, -(crossfaderSlot.length / 2 + 5.4), crossfaderSlot.z, 0.42)
  for (const id of deckIds)
    text(legends.decks[id], (id === "a" ? -1 : 1) * (crossfaderSlot.length / 2 + 1.7), crossfaderSlot.z, 0.95, 800)
  for (let index = 0; index <= 10; index++) {
    const x = (index / 10 - 0.5) * crossfaderSlot.length
    const main = index % 5 === 0
    line(
      x,
      crossfaderSlot.z + 1.2,
      x,
      crossfaderSlot.z + (main ? 1.75 : 1.5),
      main ? 0.08 : 0.05,
      main ? "#eef1f4" : "#9aa0a8",
    )
  }
  return canvas
}

/** What's printed on a turntable: the pitch scale and its two speeds, on a clear sheet, upside down. */
function drawDeckPrint(family: string) {
  const s = deckPixelsPerCm
  const canvas = canvasOf(turntable.width * s, turntable.depth * s)
  const context = canvas.getContext("2d")
  if (!context) return canvas
  const { x: px, z: pz } = placed(turntable.width, turntable.depth, s)
  drawUpsideDown(context, canvas.height)
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillStyle = "#dfe3e8"
  for (let index = 0; index <= 16; index++) {
    const z = pitchSlot.z + (index / 16 - 0.5) * pitchSlot.length
    const main = index % 4 === 0
    context.fillRect(px(pitchSlot.x + 0.72), pz(z) - (main ? 1.4 : 0.8), (main ? 0.75 : 0.42) * s, main ? 2.8 : 1.6)
  }
  context.font = `700 ${String(0.78 * s)}px ${family}`
  const end = pitchSlot.length / 2 + 0.9
  context.fillText("−", px(pitchSlot.x + 1.1), pz(pitchSlot.z - end))
  context.fillText("+", px(pitchSlot.x + 1.1), pz(pitchSlot.z + end))
  context.fillStyle = "#26282b"
  context.font = `700 ${String(0.72 * s)}px ${family}`
  speedButtons.forEach((button, index) => {
    context.fillText(index === 0 ? "33" : "45", px(button.x), pz(button.z + 1.42))
  })
  return canvas
}

function fitFont(context: Context, text: string, weight: number, size: number, family: string) {
  let fitted = size
  context.font = `${String(weight)} ${String(fitted)}px ${family}`
  while (context.measureText(text).width > labelPixels * 0.78 && fitted > size / 3) {
    fitted -= 2
    context.font = `${String(weight)} ${String(fitted)}px ${family}`
  }
}

/** A record's paper label, upside down. */
function drawLabel(deck: DeckId, { title, subtitle }: RecordLabel, family: string) {
  const canvas = canvasOf(labelPixels, labelPixels)
  const context = canvas.getContext("2d")
  if (!context) return canvas
  const center = labelPixels / 2
  const unit = labelPixels / 512
  drawUpsideDown(context, labelPixels)
  context.fillStyle = deck === "a" ? "#ece7da" : "#e6e4df"
  context.fillRect(0, 0, labelPixels, labelPixels)
  context.strokeStyle = "rgb(20 20 20 / 0.7)"
  context.lineWidth = 2.4 * unit
  context.beginPath()
  context.arc(center, center, center * 0.88, 0, Math.PI * 2)
  context.stroke()
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillStyle = "#151515"
  if (title) {
    fitFont(context, title.toUpperCase(), 800, 58 * unit, family)
    context.fillText(title.toUpperCase(), center, center * 0.55)
  }
  if (subtitle) {
    context.fillStyle = "rgb(21 21 21 / 0.8)"
    fitFont(context, subtitle.toUpperCase(), 600, 28 * unit, family)
    context.fillText(subtitle.toUpperCase(), center, center * 1.42)
  }
  context.fillStyle = "rgb(21 21 21 / 0.65)"
  context.font = `600 ${String(18 * unit)}px ${family}`
  context.fillText(speedMark, center, center * 1.62)
  return canvas
}

/** A record's grooves as its music pressed them: a strip from the label to the edge. */
function drawRecordGrooves(wave: TrackWave) {
  const canvas = canvasOf(groovePixels, 1)
  const context = canvas.getContext("2d")
  if (context) drawGrooves(context, waveLevels(wave), wave.low.length)
  return canvas
}

const usedFonts = (family: string) => [`800 58px ${family}`, `700 28px ${family}`, `600 28px ${family}`]

/** Calls `ready` once the prints' weights of `family` load, or never when they're there already. */
function whenFontsLoad(family: string, ready: () => void) {
  const fonts = typeof document.fonts === "object" ? document.fonts : null
  if (!fonts || usedFonts(family).every((font) => fonts.check(font))) return
  void Promise.all(usedFonts(family).map((font) => fonts.load(font)))
    .catch(() => [])
    .then(ready)
}

export { drawDeckPrint, drawFaceplate, drawLabel, drawRecordGrooves, whenFontsLoad }
export type { BoothLegends, RecordLabel }
