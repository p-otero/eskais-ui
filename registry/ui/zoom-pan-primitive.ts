import { createChange, definePrimitive, live, type CanvasRect, type ChangeDetails, type Viewport } from "@ui-sdk/core"

import { WheelMode, ZoomPanReason, createZoomPan } from "@/components/ui/zoom-pan-behavior"

type ZoomPanOptions = {
  viewport?: Viewport
  defaultViewport?: Viewport
  onViewportChange?: (viewport: Viewport, details: ChangeDetails<ZoomPanReason>) => void
  /** @defaultValue 0.1 */
  minZoom?: number
  /** @defaultValue 8 */
  maxZoom?: number
  /** @defaultValue "zoom" */
  wheel?: WheelMode
  /** Keeps a flung view gliding for a moment; never under reduced motion. @defaultValue true */
  inertia?: boolean
  /** The area Fit shows, in the content's own pixels; measured from the content when left out. */
  content?: CanvasRect
  /** What screen readers hear after a zoom key, like "Zoom 150%". */
  zoomMessage?: (zoom: number) => string
}

const ignored = "[data-zoom-pan-ignore], button, a[href], input, textarea, select, [contenteditable]"
const isIgnored = (target: EventTarget | null) => target instanceof Element && target.closest(ignored) !== null

const layerStyle = ({ x, y, zoom }: Viewport) =>
  `transform:translate(${String(x)}px,${String(y)}px) scale(${String(zoom)});transform-origin:0 0`

/** Composites the layer only while it moves: a wheel, a drag that pans or a glide. */
const movingLayerClassName = "data-view-moving:will-change-transform"

const origin: Viewport = { x: 0, y: 0, zoom: 1 }

/** The layer's place in server HTML and the first render, before the live transform takes over. */
const firstLayerStyle = ({ x, y, zoom }: Viewport = origin) => ({
  transform: `translate(${String(x)}px,${String(y)}px) scale(${String(zoom)})`,
  transformOrigin: "0 0",
})

function contentOf(world: HTMLElement | undefined, rectOf: (el: Element) => CanvasRect): CanvasRect | undefined {
  if (!world || world.children.length === 0) return undefined
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const child of world.children) {
    const rect = rectOf(child)
    box.left = Math.min(box.left, rect.left)
    box.top = Math.min(box.top, rect.top)
    box.right = Math.max(box.right, rect.right)
    box.bottom = Math.max(box.bottom, rect.bottom)
  }
  return box
}

/**
 * A view that pans and zooms one layer of content: a drag pans, the wheel or a pinch zooms toward the pointer, and
 * `+`, `-`, `0`, the arrows and Shift+1 (fit) work from the keyboard. Everything moves through one transform, so the
 * content never lays out again. Agents zoom, pan and fit.
 */
const zoomPan = definePrimitive({
  name: "zoom-pan",
  options: {
    viewport: "value",
    defaultViewport: "value",
    onViewportChange: "callback",
    minZoom: "number",
    maxZoom: "number",
    wheel: "string",
    inertia: "boolean",
    content: "value",
    zoomMessage: "callback",
  },
  controlled: ["viewport"],
  live: ["viewport"],
  state: (options: ZoomPanOptions) => ({ viewport: options.viewport ?? options.defaultViewport ?? origin }),
  sync: (options) => (options.viewport === undefined ? {} : { viewport: options.viewport }),
  api: (context) => {
    const change = createChange(context)
    const gestures = createZoomPan(context, {
      key: "viewport",
      surface: () => context.element("root"),
      layer: () => context.element("content"),
      set: (value, details) => change("viewport", value, details),
      minZoom: () => context.options().minZoom ?? 0.1,
      maxZoom: () => context.options().maxZoom ?? 8,
      wheel: () => context.options().wheel ?? WheelMode.zoom,
      inertia: () => context.options().inertia ?? true,
      content: (): CanvasRect | undefined =>
        context.options().content ??
        contentOf(context.element("content"), (el): CanvasRect => gestures.viewport.rectOf(el)),
      message: (zoom) => context.options().zoomMessage?.(zoom) ?? `${String(Math.round(zoom * 100))}%`,
    })
    return gestures
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: () => ({ tabindex: "0" }),
      on: {
        wheel: (event, { api }) => {
          api.wheel(event)
        },
        pointerdown: (event, { el, api }) => {
          if (event.target === el || !isIgnored(event.target)) api.pointerdown(event)
        },
        pointerup: (event, { api }) => {
          api.pointerup(event)
        },
        pointercancel: (_event, { api }) => {
          api.pointercancel()
        },
        keydown: (event, { api }) => {
          api.keydown(event)
        },
      },
      bind: (el, { api }) => api.viewport.bindPan(el),
    }),
    content: slot({
      // Perf: the transform alone; UI SDK's style also sets `--canvas-zoom`, which restyles every element inside on zoom.
      live: live((state) => ({ style: layerStyle(state.viewport) })),
    }),
  }),
  agent: { actions: ["zoomTo", "zoomIn", "zoomOut", "panTo", "panBy", "fit", "reset"] },
})

export { WheelMode, ZoomPanReason, firstLayerStyle, layerStyle, movingLayerClassName, zoomPan }
export type { ZoomPanOptions }
