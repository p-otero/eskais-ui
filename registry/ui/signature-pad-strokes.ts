import { SIGNATURE_FONT, estimatedSize, paintTyped, typedBaseline } from "@/components/ui/signature-pad-ink"
import { PointerType } from "@/lib/change-reason"

/** A point of a stroke: `x` and `y` as fractions of the pad's width and height, `pressure` from 0 to 1. */
type SignaturePoint = { x: number; y: number; pressure: number }

type SignatureStroke = readonly SignaturePoint[]

const SignatureKind = { drawn: "drawn", typed: "typed" } as const
type SignatureKind = (typeof SignatureKind)[keyof typeof SignatureKind]

/** Strokes drawn on a pad `aspect` times as wide as it is tall. */
type DrawnSignature = { kind: typeof SignatureKind.drawn; strokes: readonly SignatureStroke[]; aspect: number }

/** A name typed in place of drawing it. */
type TypedSignature = { kind: typeof SignatureKind.typed; text: string }

type SignatureValue = DrawnSignature | TypedSignature

type SignatureImageOptions = {
  /** The image's width in px; its height follows the pad's shape, or `height`. @defaultValue 600 */
  width?: number
  height?: number
  /** Any CSS colour. @defaultValue "#000" */
  color?: string
  /** A stroke's width at middle pressure, in px of a 600 px wide image. @defaultValue 2.5 */
  lineWidth?: number
  /** The family a typed name is set in. @defaultValue the system's handwriting face */
  fontFamily?: string
}

const MOUSE_PRESSURE = 0.5
const REFERENCE_WIDTH = 600
const TYPED_ASPECT = 4

/** A pen draws thinner at a light touch and thicker pressed; a mouse or a finger keeps the middle width. */
function strokeWidth(pressure: number, lineWidth: number) {
  return lineWidth * (0.4 + Math.min(1, Math.max(0, pressure)) * 1.2)
}

function pressureOf(event: PointerEvent) {
  if (event.pointerType !== PointerType.pen || event.pressure <= 0) return MOUSE_PRESSURE
  return event.pressure
}

function isEmptySignature(value: SignatureValue | null | undefined): boolean {
  if (!value) return true
  return value.kind === SignatureKind.typed ? value.text.trim() === "" : value.strokes.length === 0
}

type Segment = { from: SignaturePoint; control: SignaturePoint; to: SignaturePoint; pressure: number }

const midpoint = (a: SignaturePoint, b: SignaturePoint): SignaturePoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  pressure: (a.pressure + b.pressure) / 2,
})

function segmentsOf(stroke: SignatureStroke): Segment[] {
  const [first] = stroke
  if (!first) return []
  if (stroke.length === 1) return [{ from: first, control: first, to: first, pressure: first.pressure }]
  const segments: Segment[] = []
  let from = first
  for (let index = 1; index < stroke.length; index++) {
    const point = stroke[index]!
    const next = stroke[index + 1]
    const to = next ? midpoint(point, next) : point
    segments.push({ from, control: point, to, pressure: point.pressure })
    from = to
  }
  return segments
}

type Box = { width: number; height: number }

function paintStroke(context: CanvasRenderingContext2D, stroke: SignatureStroke, box: Box, lineWidth: number) {
  const [only] = stroke
  if (only && stroke.length === 1) {
    context.beginPath()
    context.arc(only.x * box.width, only.y * box.height, strokeWidth(only.pressure, lineWidth) / 2, 0, Math.PI * 2)
    context.fill()
    return
  }
  for (const segment of segmentsOf(stroke)) {
    context.lineWidth = strokeWidth(segment.pressure, lineWidth)
    context.beginPath()
    context.moveTo(segment.from.x * box.width, segment.from.y * box.height)
    context.quadraticCurveTo(
      segment.control.x * box.width,
      segment.control.y * box.height,
      segment.to.x * box.width,
      segment.to.y * box.height,
    )
    context.stroke()
  }
}

function prepare(context: CanvasRenderingContext2D, color: string) {
  context.strokeStyle = color
  context.fillStyle = color
  context.lineCap = "round"
  context.lineJoin = "round"
}

/** Paints strokes on a 2D context sized `box` (CSS px, already scaled for the device). */
function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: readonly SignatureStroke[],
  box: Box,
  { color, lineWidth }: { color: string; lineWidth: number },
) {
  prepare(context, color)
  for (const stroke of strokes) paintStroke(context, stroke, box, lineWidth)
}

function imageBox(value: SignatureValue, options: SignatureImageOptions): Box {
  const width = options.width ?? REFERENCE_WIDTH
  const aspect = value.kind === SignatureKind.drawn ? value.aspect : TYPED_ASPECT
  return { width, height: options.height ?? Math.round(width / (aspect > 0 ? aspect : TYPED_ASPECT)) }
}

const round = (value: number) => Math.round(value * 100) / 100

const escapeXml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${String(character.codePointAt(0) ?? 0)};`)

/** The signature as an SVG document's text: one path per curve, with its own width. */
function signatureToSvg(value: SignatureValue, options: SignatureImageOptions = {}): string {
  const box = imageBox(value, options)
  const color = escapeXml(options.color ?? "#000")
  const scale = box.width / REFERENCE_WIDTH
  const lineWidth = (options.lineWidth ?? 2.5) * scale
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(box.width)}" height="${String(box.height)}" viewBox="0 0 ${String(box.width)} ${String(box.height)}">`
  if (value.kind === SignatureKind.typed) {
    const family = escapeXml(options.fontFamily ?? SIGNATURE_FONT)
    const size = round(estimatedSize(value.text, box))
    return `${open}<text x="50%" y="${String(round(typedBaseline(size, box)))}" text-anchor="middle" font-family="${family}" font-size="${String(size)}" fill="${color}">${escapeXml(value.text)}</text></svg>`
  }
  const paths = value.strokes.flatMap((stroke) =>
    segmentsOf(stroke).map((segment) => {
      const point = (at: SignaturePoint) => `${String(round(at.x * box.width))} ${String(round(at.y * box.height))}`
      const width = round(strokeWidth(segment.pressure, lineWidth))
      return `<path d="M${point(segment.from)}Q${point(segment.control)} ${point(segment.to)}" stroke-width="${String(width)}"/>`
    }),
  )
  return `${open}<g fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</g></svg>`
}

function signatureToSvgDataUrl(value: SignatureValue, options?: SignatureImageOptions) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(signatureToSvg(value, options))}`
}

/** The signature as a PNG data URL, drawn on a canvas of its own: browsers only. */
function signatureToPng(value: SignatureValue, options: SignatureImageOptions = {}): string {
  const box = imageBox(value, options)
  const canvas = document.createElement("canvas")
  canvas.width = box.width
  canvas.height = box.height
  const context = canvas.getContext("2d")
  if (!context) return canvas.toDataURL("image/png")
  const color = options.color ?? "#000"
  const scale = box.width / REFERENCE_WIDTH
  if (value.kind === SignatureKind.typed) {
    prepare(context, color)
    paintTyped(context, value, box, options.fontFamily ?? SIGNATURE_FONT)
  } else {
    paintStrokes(context, value.strokes, box, { color, lineWidth: (options.lineWidth ?? 2.5) * scale })
  }
  return canvas.toDataURL("image/png")
}

export {
  SignatureKind,
  isEmptySignature,
  paintStroke,
  paintStrokes,
  pressureOf,
  signatureToPng,
  signatureToSvg,
  signatureToSvgDataUrl,
  strokeWidth,
}
export type { DrawnSignature, SignatureImageOptions, SignaturePoint, SignatureStroke, SignatureValue, TypedSignature }
