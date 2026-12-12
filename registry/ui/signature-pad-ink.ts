import type { TypedSignature } from "@/components/ui/signature-pad-strokes"

type Box = { width: number; height: number }

/** Handwriting faces that ship with macOS and iOS, Windows, and Office; `cursive` alone is Comic Sans on Windows. */
const SIGNATURE_FONT = '"Snell Roundhand", "Segoe Script", "Brush Script MT", cursive'

const WIDTH_SHARE = 0.82
// The mean advance of a script face, in em: an SVG has no canvas to measure the name with.
const MEAN_ADVANCE = 0.62

/** The share of the pad's height the writing line is drawn at, measured from the top. */
const BASELINE = 0.75

// Script faces dip below their baseline, so a name sits this share of its size above the line.
const LIFT = 0.14

const heightFor = (box: Box) => box.height * 0.42

const typedBaseline = (size: number, box: Box) => box.height * BASELINE - size * LIFT

/** The size a typed name is set at in an image nothing can measure it for. */
function estimatedSize(text: string, box: Box) {
  const width = Array.from(text).length * MEAN_ADVANCE
  return Math.min(heightFor(box), (box.width * WIDTH_SHARE) / Math.max(1, width))
}

/** Writes a typed name on the pad's line, as large as the pad allows; a long one is set smaller, never squeezed. */
function paintTyped(context: CanvasRenderingContext2D, { text }: TypedSignature, box: Box, family: string) {
  const largest = heightFor(box)
  context.textAlign = "center"
  context.textBaseline = "alphabetic"
  context.font = `${String(largest)}px ${family}`
  const { width } = context.measureText(text)
  const room = box.width * WIDTH_SHARE
  const size = width > room ? (largest * room) / width : largest
  if (size < largest) context.font = `${String(size)}px ${family}`
  context.fillText(text, box.width / 2, typedBaseline(size, box))
}

// Perf: `createAppearance` turns transitions off with this attribute around a switch, which changes no colour.
const changesInk = (record: MutationRecord) => record.attributeName !== "data-appearance-switching"

/**
 * Calls `repaint` when the ink a canvas holds may be out of date, since pixels don't follow the page: the theme or the
 * system's colour scheme changed, or a web font a typed name is set in finished loading. Returns the stop.
 */
function onInkChange(canvas: HTMLCanvasElement, repaint: () => void) {
  const doc = canvas.ownerDocument
  const view = doc.defaultView ?? window
  const observer = new MutationObserver((records) => {
    if (records.some(changesInk)) repaint()
  })
  observer.observe(doc.documentElement, { attributes: true })
  const scheme = typeof view.matchMedia === "function" ? view.matchMedia("(prefers-color-scheme: dark)") : undefined
  scheme?.addEventListener("change", repaint)
  const fonts = "fonts" in doc ? doc.fonts : undefined
  fonts?.addEventListener("loadingdone", repaint)
  return () => {
    observer.disconnect()
    scheme?.removeEventListener("change", repaint)
    fonts?.removeEventListener("loadingdone", repaint)
  }
}

export { SIGNATURE_FONT, estimatedSize, onInkChange, paintTyped, typedBaseline }
