/** What a bone stands for: a line of text, or the box of a medium, chip or control. */
export const BoneKind = { line: "line", shape: "shape" } as const
export type BoneKind = (typeof BoneKind)[keyof typeof BoneKind]

/** One placeholder, relative to the bones' layer, in CSS pixels. */
export type Bone = { kind: BoneKind; x: number; y: number; width: number; height: number; radius: string }

type Box = { left: number; top: number; right: number; bottom: number }

const Css = { transparent: "transparent", none: "none", visible: "visible" } as const

const shapeSelector =
  "img,svg,video,canvas,picture,iframe,input,select,textarea,button,meter,progress,hr,[role=img],[role=progressbar],[data-skeleton=shape]"
const skipSelector = "[data-skeleton=skip],script,style,template,noscript"
const lineShare = 0.72
const minSide = 2
const sameLine = 1.5
const chipChildren = 3

function painted(style: CSSStyleDeclaration) {
  const fill = style.backgroundColor
  const hasFill = fill !== Css.transparent && !fill.endsWith(", 0)") && !fill.endsWith(" / 0)")
  return hasFill || style.backgroundImage !== Css.none || Number.parseFloat(style.borderTopWidth) > 0
}

function inlineLevel(style: CSSStyleDeclaration) {
  return style.display.startsWith("inline")
}

function holdsBlocks(element: Element) {
  for (const child of element.children) {
    if (!getComputedStyle(child).display.startsWith("inline")) return true
  }
  return false
}

function clip(rect: DOMRectReadOnly | Box, within: Box): Box | null {
  const left = Math.max(rect.left, within.left)
  const top = Math.max(rect.top, within.top)
  const right = Math.min(rect.right, within.right)
  const bottom = Math.min(rect.bottom, within.bottom)
  return right - left >= minSide && bottom - top >= minSide ? { left, top, right, bottom } : null
}

function clipsOverflow(style: CSSStyleDeclaration) {
  return style.overflowX !== Css.visible || style.overflowY !== Css.visible || style.clipPath !== Css.none
}

function mergeLines(lines: Bone[]) {
  lines.sort((a, b) => a.y - b.y || a.x - b.x)
  const merged: Bone[] = []
  for (const line of lines) {
    const last = merged.at(-1)
    const gap = last ? line.x - (last.x + last.width) : Number.POSITIVE_INFINITY
    if (last && Math.abs(last.y - line.y) < sameLine && gap < line.height && gap > -line.height) {
      last.width = Math.max(last.x + last.width, line.x + line.width) - last.x
      last.height = Math.max(last.height, line.height)
    } else {
      merged.push({ ...line })
    }
  }
  return merged
}

/**
 * Reads the outline of the elements under `outline`, relative to `layer`: one bone per line of text, and one per medium,
 * control or painted box that holds no blocks (a chip, an avatar) with its own corner radius. Only reads layout, so many
 * outlines measure in one pass.
 */
export function measureOutline(outline: Element, layer: Element): Bone[] {
  const origin = layer.getBoundingClientRect()
  const range = document.createRange()
  const lines: Bone[] = []
  const shapes: Bone[] = []

  const bone = (kind: BoneKind, box: Box, radius: string): Bone => ({
    kind,
    x: box.left - origin.left,
    y: box.top - origin.top,
    width: box.right - box.left,
    height: box.bottom - box.top,
    radius,
  })

  const visitText = (node: Text, within: Box) => {
    if (!node.data.trim()) return
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      const inset = (rect.height * (1 - lineShare)) / 2
      const box = clip(
        { left: rect.left, right: rect.right, top: rect.top + inset, bottom: rect.bottom - inset },
        within,
      )
      if (box) lines.push(bone(BoneKind.line, box, ""))
    }
  }

  const visit = (element: Element, within: Box, top: boolean) => {
    if (element.matches(skipSelector)) return
    const style = getComputedStyle(element)
    if (style.display === Css.none) return
    const rect = element.getBoundingClientRect()
    const shape =
      element.matches(shapeSelector) ||
      (!top &&
        painted(style) &&
        (inlineLevel(style) || !holdsBlocks(element)) &&
        element.childElementCount <= chipChildren)
    if (shape) {
      const box = clip(rect, within)
      if (box) shapes.push(bone(BoneKind.shape, box, style.borderRadius))
      return
    }
    const inner = clipsOverflow(style) ? clip(rect, within) : within
    if (!inner) return
    for (const child of element.childNodes) {
      if (child instanceof Text) visitText(child, inner)
      else if (child instanceof Element) visit(child, inner, false)
    }
  }

  const page: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  for (const child of outline.childNodes) {
    if (child instanceof Text) visitText(child, page)
    else if (child instanceof Element) visit(child, page, true)
  }
  return [...shapes, ...mergeLines(lines)]
}

/** Draws `bones` into `layer`, replacing what it held: one write, after every outline was read. */
export function paintBones(layer: HTMLElement, bones: Bone[]) {
  const fragment = document.createDocumentFragment()
  for (const { kind, x, y, width, height, radius } of bones) {
    const element = document.createElement("div")
    element.dataset.kind = kind
    element.style.cssText = `left:${String(x)}px;top:${String(y)}px;width:${String(width)}px;height:${String(height)}px${radius ? `;border-radius:${radius}` : ""}`
    fragment.append(element)
  }
  layer.replaceChildren(fragment)
}

const sampleState = [
  "id",
  "name",
  "form",
  "for",
  "autofocus",
  "autoplay",
  "list",
  "headers",
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-owns",
  "aria-activedescendant",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
]

// Spec: serialized HTML quotes every attribute value with `"` and escapes any `"` inside, so a value ends at the next one.
const sampleStateInMarkup = new RegExp(`\\s(?:${sampleState.join("|")})(?:="[^"]*")?(?=[\\s/>])`, "g")

/** The sample's HTML without the ids React gives each render, so equal samples give equal strings. */
export function sampleKey(sample: Element) {
  return sample.innerHTML.replace(sampleStateInMarkup, "")
}

/**
 * A copy of the sample's nodes for the outline: no ids or references to them, no form names, no autoplay, and no frame
 * sources, so nothing in it collides with the page, submits, plays or loads a page.
 */
export function copySample(sample: Element) {
  // Security: clones nodes rather than parsing the serialized HTML again, which can change what it means.
  const copy = document.createDocumentFragment()
  for (const child of sample.childNodes) copy.append(child.cloneNode(true))
  for (const element of copy.querySelectorAll("*")) {
    for (const name of sampleState) element.removeAttribute(name)
    if (element.localName === "iframe") element.removeAttribute("src")
  }
  return copy
}
