const pixelsPerCssPixel = 2
const margin = 6

/**
 * The focused element's computed outline, and the lowest contrast of its painted edge, over the part its scroller
 * shows, against the fill inside it and what is outside it. An edge something covers or clips reads as 1.
 */
export async function focusMark(page) {
  const { box, ...computed } = await page.evaluate(() => {
    const focused = document.activeElement
    const style = getComputedStyle(focused)
    const { left, top, right, bottom } = focused.getBoundingClientRect()
    const view = focused
      .closest("[data-slot=scroll-area-viewport], [data-slot=diff-view-viewport]")
      ?.getBoundingClientRect() ?? { left: 0, right: innerWidth }
    return {
      slot: focused.dataset.slot ?? focused.tagName.toLowerCase(),
      selected: focused.matches("[data-selected], [data-selected] *, [aria-selected=true]"),
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      offset: Number.parseFloat(style.outlineOffset),
      box: {
        left,
        top,
        right,
        bottom,
        startShown: left >= view.left - 1,
        endShown: right <= view.right + 1,
        viewLeft: Math.max(left, view.left),
        viewRight: Math.min(right, view.right),
      },
    }
  })
  const clip = {
    x: Math.floor(box.viewLeft) - margin,
    y: Math.floor(box.top) - margin,
    width: Math.ceil(box.viewRight - box.viewLeft) + 2 * margin,
    height: Math.ceil(box.bottom - box.top) + 2 * margin,
  }
  const png = await page.screenshot({ clip, animations: "disabled" })
  const edges = edgesOf(box, clip)
  const middle = -computed.offset - computed.width / 2
  const points = edges.flatMap(({ from, to, inwards }) =>
    sharesAwayFromCorners.flatMap((share) =>
      [middle, ...besideTheMark.flatMap((away) => [middle + away, middle - away])].map((depth) => ({
        x: from.x + (to.x - from.x) * share + inwards.x * depth,
        y: from.y + (to.y - from.y) * share + inwards.y * depth,
      })),
    ),
  )
  const luminances = await luminancesAt(page, png, points)
  const perShare = 1 + 2 * besideTheMark.length
  const contrast = Object.fromEntries(
    edges.map(({ name }, edge) => [
      name,
      Math.min(
        ...sharesAwayFromCorners.map((_, share) => {
          const start = (edge * sharesAwayFromCorners.length + share) * perShare
          const [mark, ...beside] = luminances.slice(start, start + perShare)
          const inside = beside.filter((_value, index) => index % 2 === 0)
          const outside = beside.filter((_value, index) => index % 2 === 1)
          return Math.min(...[inside, outside].map((side) => Math.max(...side.map((value) => ratio(mark, value)))))
        }),
      ),
    ]),
  )
  return { ...computed, contrast }
}

const sharesAwayFromCorners = Array.from({ length: 21 }, (_, index) => 0.2 + index * 0.03)

// Workaround: an edge on a fraction of a pixel may paint up to one device pixel away from where it's measured, so each
// side of the mark is read at two depths, in CSS pixels.
const besideTheMark = [1.5, 2]

function ratio(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function luminancesAt(page, png, points) {
  return page.evaluate(
    async ({ base64, at, scale }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
      context.drawImage(bitmap, 0, 0)
      return at.map(({ x, y }) => {
        const pixel = context.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data
        const [r, g, b] = [...pixel].map((channel) => {
          const value = channel / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      })
    },
    { base64: png.toString("base64"), at: points, scale: pixelsPerCssPixel },
  )
}

function toDevicePixel(position) {
  return Math.round(position * pixelsPerCssPixel) / pixelsPerCssPixel
}

function edgesOf(box, clip) {
  const left = toDevicePixel(box.viewLeft) - clip.x
  const right = toDevicePixel(box.viewRight) - clip.x
  const top = toDevicePixel(box.top) - clip.y
  const bottom = toDevicePixel(box.bottom) - clip.y
  return [
    { name: "top", shown: true, from: { x: left, y: top }, to: { x: right, y: top }, inwards: { x: 0, y: 1 } },
    {
      name: "bottom",
      shown: true,
      from: { x: left, y: bottom },
      to: { x: right, y: bottom },
      inwards: { x: 0, y: -1 },
    },
    {
      name: "left",
      shown: box.startShown,
      from: { x: left, y: top },
      to: { x: left, y: bottom },
      inwards: { x: 1, y: 0 },
    },
    {
      name: "right",
      shown: box.endShown,
      from: { x: right, y: top },
      to: { x: right, y: bottom },
      inwards: { x: -1, y: 0 },
    },
  ].filter((edge) => edge.shown)
}

/** Whether the mark is a 2px outline that reaches 3:1 along every edge shown, and what was measured. */
export function focusMarkResult(mark) {
  const lowest = Math.min(...Object.values(mark.contrast))
  const ok = mark.style === "solid" && mark.width >= 2 && lowest >= 3
  const edges = Object.entries(mark.contrast).map(([edge, contrast]) => `${edge} ${contrast.toFixed(2)}`)
  return { ok, detail: `${mark.slot}: ${mark.style} ${String(mark.width)}px, ${edges.join(", ")}` }
}
