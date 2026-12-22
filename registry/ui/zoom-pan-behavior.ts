import {
  createViewport,
  type CanvasRect,
  type PrimitiveContext,
  type Viewport,
  type ViewportPadding,
} from "@ui-sdk/core"
import { createVelocityTracker } from "@ui-sdk/core/gesture"

import { settled, unavailable } from "@/lib/action-refusal"
import { stringOf } from "@/lib/narrow"
import { ChangeReason } from "@/lib/change-reason"

/** What the plain wheel does: zoom toward the pointer (Shift pans), or pan (Control or Command zooms). */
const WheelMode = { zoom: "zoom", pan: "pan" } as const
type WheelMode = (typeof WheelMode)[keyof typeof WheelMode]

/** Why the view moved: UI SDK's viewport reasons, an arrow key, the glide after a fling, or a control's press. */
const ZoomPanReason = {
  wheel: "wheel",
  drag: "drag",
  pinch: "pinch",
  zoomKey: "zoom-key",
  focusIn: "focus-in",
  findInPage: "find-in-page",
  panKey: "pan-key",
  inertia: "inertia",
  itemPress: "item-press",
  imperative: "imperative",
} as const
type ZoomPanReason = (typeof ZoomPanReason)[keyof typeof ZoomPanReason]
type ZoomPanDetails = { reason: ZoomPanReason; event?: Event | undefined }
type Call = { reason: ZoomPanReason; event?: Event | undefined }

type ZoomPanBehaviorOptions<State extends object> = {
  key: keyof State & string
  surface: () => HTMLElement | null | undefined
  /** The element that moves, which takes `data-view-moving` while a gesture moves it. */
  layer?: () => HTMLElement | null | undefined
  set: (value: Viewport, details: ZoomPanDetails) => boolean
  minZoom: () => number
  maxZoom: () => number
  wheel: () => WheelMode
  inertia: () => boolean
  /** The area `fit` shows, in the surface's units. */
  content: () => CanvasRect | undefined
  padding?: () => ViewportPadding
  message?: (zoom: number) => string
}

const ZOOM_STEP = 1.25
const WHEEL_ZOOM_PER_PIXEL = 0.0022
const WHEEL_ZOOM_PER_LINE = 0.05
const PAN_KEY_SHARE = 0.125
const LARGE_PAN_KEY_SHARE = 0.5
const GLIDE_MIN_SPEED = 0.05
const GLIDE_DECAY_PER_MS = 0.995
const GLIDE_STALE_MS = 80
const WHEEL_IDLE_MS = 150

const panKeys: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

function numberArg(action: string, value: unknown, what: string) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value
  if (typeof number !== "number" || !Number.isFinite(number)) {
    throw new RangeError(`\`${action}\` takes ${what} as a number, not "${stringOf(value)}".`)
  }
  return number
}

function paddingOf(padding: ViewportPadding) {
  if (typeof padding === "number") return { top: padding, right: padding, bottom: padding, left: padding }
  return { top: padding.top ?? 0, right: padding.right ?? 0, bottom: padding.bottom ?? 0, left: padding.left ?? 0 }
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName))

const same = (a: Viewport, b: Viewport) => a.x === b.x && a.y === b.y && a.zoom === b.zoom
const callOf = (event?: Event): Call => (event ? { reason: ZoomPanReason.itemPress, event } : { reason: "imperative" })

/**
 * Pan and zoom on UI SDK's `createViewport`, with what it leaves to the component: a wheel that zooms toward the
 * pointer, arrow keys that pan, a glide after a fling that stops under reduced motion, fitting the content, and the
 * actions people and agents share, each refusing with why when it can't run.
 */
function createZoomPan<State extends object>(
  context: Pick<PrimitiveContext<object, State, string>, "store" | "onDestroy">,
  options: ZoomPanBehaviorOptions<State>,
) {
  const tracked = { x: createVelocityTracker(), y: createVelocityTracker() }
  let pressed = false
  let dragging = false
  let glide = 0
  let wheeling: ReturnType<typeof setTimeout> | undefined

  // Perf: `data-view-moving` composites the layer while a wheel, a drag or a glide moves it, so no step paints its
  // content again, and it drops when the view rests, which draws the content sharp at its zoom once. It goes on the
  // layer itself: an attribute on an ancestor that any selector reads restyles every element inside when it changes.
  const markMoving = () => {
    options.layer?.()?.toggleAttribute("data-view-moving", dragging || glide !== 0 || wheeling !== undefined)
  }
  const stopGlide = () => {
    if (glide === 0) return
    cancelAnimationFrame(glide)
    glide = 0
    markMoving()
  }
  const release = () => {
    pressed = false
    dragging = false
    markMoving()
  }
  const wheelMoved = () => {
    clearTimeout(wheeling)
    wheeling = setTimeout(() => {
      wheeling = undefined
      markMoving()
    }, WHEEL_IDLE_MS)
    markMoving()
  }
  context.onDestroy(() => {
    stopGlide()
    clearTimeout(wheeling)
  })

  const viewport = createViewport(context, {
    key: options.key,
    surface: options.surface,
    minZoom: options.minZoom,
    maxZoom: options.maxZoom,
    message: options.message,
    set: (value, details) => {
      if ((details.reason === ChangeReason.drag || details.reason === ChangeReason.pinch) && pressed && !dragging) {
        dragging = true
        markMoving()
      }
      if (details.reason === ChangeReason.drag && pressed) {
        const now = performance.now()
        tracked.x.add(now, value.x)
        tracked.y.add(now, value.y)
      }
      return options.set(value, { reason: details.reason, event: details.event })
    },
  })

  // Perf: the frame's size comes from a ResizeObserver, so the view in reach reads no layout right after a write,
  // which would restyle the page before the frame does.
  let frame: { el: HTMLElement; width: number; height: number } | undefined
  let resized: ResizeObserver | undefined
  context.onDestroy(() => {
    resized?.disconnect()
  })
  const frameSize = () => {
    const surface = options.surface()
    if (surface && frame?.el !== surface) {
      const next = { el: surface, width: surface.clientWidth, height: surface.clientHeight }
      resized?.disconnect()
      resized = new ResizeObserver(() => {
        next.width = surface.clientWidth
        next.height = surface.clientHeight
      })
      resized.observe(surface)
      frame = next
    }
    return frame ?? { width: 0, height: 0 }
  }
  const visible = (): CanvasRect => {
    const { x, y, zoom } = viewport.get()
    const { width, height } = frameSize()
    return { left: -x / zoom, top: -y / zoom, right: (width - x) / zoom, bottom: (height - y) / zoom }
  }
  const zoom = () => viewport.get().zoom
  const clampZoom = (level: number) => Math.min(options.maxZoom(), Math.max(options.minZoom(), level))
  const apply = (next: Viewport, action: string, call: Call) =>
    same(next, viewport.get()) || settled(options.set(next, call), action, call)

  const startGlide = (event: Event) => {
    const now = performance.now()
    let speed = { x: tracked.x.velocity(now), y: tracked.y.velocity(now) }
    tracked.x.reset()
    tracked.y.reset()
    if (!options.inertia() || prefersReducedMotion()) return
    if (Math.hypot(speed.x, speed.y) < GLIDE_MIN_SPEED) return
    let last = now
    const step = (time: number) => {
      const elapsed = Math.min(time - last, GLIDE_STALE_MS)
      last = time
      const decay = GLIDE_DECAY_PER_MS ** elapsed
      speed = { x: speed.x * decay, y: speed.y * decay }
      const current = viewport.get()
      const moved = options.set(
        { x: current.x + speed.x * elapsed, y: current.y + speed.y * elapsed, zoom: current.zoom },
        { reason: ZoomPanReason.inertia, event },
      )
      glide = moved && Math.hypot(speed.x, speed.y) >= GLIDE_MIN_SPEED ? requestAnimationFrame(step) : 0
      if (glide === 0) markMoving()
    }
    glide = requestAnimationFrame(step)
    markMoving()
  }

  const zoomAround = (level: number, action: string, call: Call) => {
    const current = viewport.get()
    const { width, height } = frameSize()
    const next = clampZoom(level)
    const ratio = next / current.zoom
    const center = { x: width / 2, y: height / 2 }
    return apply(
      { x: center.x - (center.x - current.x) * ratio, y: center.y - (center.y - current.y) * ratio, zoom: next },
      action,
      call,
    )
  }

  const fit = (call: Call) => {
    const rect = options.content()
    if (!rect) return unavailable("fit", "has nothing to fit", call)
    const { width, height } = frameSize()
    const padding = paddingOf(options.padding?.() ?? 32)
    const room = { width: width - padding.left - padding.right, height: height - padding.top - padding.bottom }
    const size = { width: Math.max(1, rect.right - rect.left), height: Math.max(1, rect.bottom - rect.top) }
    const level = clampZoom(Math.min(1, room.width / size.width, room.height / size.height))
    const x = padding.left + (room.width - size.width * level) / 2 - rect.left * level
    const y = padding.top + (room.height - size.height * level) / 2 - rect.top * level
    return apply({ x, y, zoom: level }, "fit", call)
  }

  const panBy = (dx: number, dy: number, action: string, call: Call) => {
    const current = viewport.get()
    return apply({ ...current, x: current.x + dx, y: current.y + dy }, action, call)
  }

  const step = (factor: number, action: string, call: Call) => {
    const limit = factor > 1 ? options.maxZoom() : options.minZoom()
    if (factor > 1 ? zoom() >= limit : zoom() <= limit) {
      const why = factor > 1 ? "isn't available at the largest zoom" : "isn't available at the smallest zoom"
      return unavailable(action, why, call)
    }
    return zoomAround(zoom() * factor, action, call)
  }

  return {
    viewport,
    stopGlide,
    wheel: (event: WheelEvent) => {
      stopGlide()
      wheelMoved()
      const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey && event.deltaX === 0
      if (options.wheel() !== WheelMode.zoom || !plain) {
        viewport.wheel(event)
        return
      }
      event.preventDefault()
      const rate = event.deltaMode === 1 ? WHEEL_ZOOM_PER_LINE : WHEEL_ZOOM_PER_PIXEL
      viewport.zoomBy(
        Math.exp(-event.deltaY * rate),
        { x: event.clientX, y: event.clientY },
        { reason: "wheel", event },
      )
    },
    pointerdown: (event: PointerEvent) => {
      stopGlide()
      tracked.x.reset()
      tracked.y.reset()
      pressed = event.button === 0
      viewport.pointerdown(event)
    },
    pointerup: (event: PointerEvent) => {
      if (!pressed) return
      release()
      startGlide(event)
    },
    pointercancel: release,
    /** `+`, `-` and `0` zoom, arrows pan (Shift for half the view), Shift with 1 fits. Returns whether it used the key. */
    keydown(event: KeyboardEvent): boolean {
      if (event.defaultPrevented || isEditable(event.target)) return false
      stopGlide()
      if (event.shiftKey && event.code === "Digit1" && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        fit({ reason: ZoomPanReason.zoomKey, event })
        return true
      }
      if (viewport.keydown(event)) return true
      const direction = panKeys[event.key]
      if (!direction || event.altKey || event.ctrlKey || event.metaKey) return false
      event.preventDefault()
      const { width, height } = frameSize()
      const share = event.shiftKey ? LARGE_PAN_KEY_SHARE : PAN_KEY_SHARE
      panBy(direction[0] * width * share, direction[1] * height * share, "panBy", {
        reason: ZoomPanReason.panKey,
        event,
      })
      return true
    },
    /** Zooms to a level, like 1.5 for 150%, keeping the middle of the view still. */
    zoomTo: (level: unknown, event?: Event) => {
      const value = numberArg("zoomTo", level, "a zoom level like 1.5 for 150%")
      const [min, max] = [options.minZoom(), options.maxZoom()]
      if (value < min || value > max) {
        throw new RangeError(`\`zoomTo\` takes a zoom from ${String(min)} to ${String(max)}, not ${String(value)}.`)
      }
      return zoomAround(value, "zoomTo", callOf(event))
    },
    zoomIn: (event?: Event) => {
      return step(ZOOM_STEP, "zoomIn", callOf(event))
    },
    zoomOut: (event?: Event) => {
      return step(1 / ZOOM_STEP, "zoomOut", callOf(event))
    },
    /** Centers a point of the content, in its own units, in view. */
    panTo: (x: unknown, y: unknown, event?: Event) => {
      const point = { x: numberArg("panTo", x, "x"), y: numberArg("panTo", y, "y") }
      const { width, height } = frameSize()
      const current = viewport.get()
      const target = { x: width / 2 - point.x * current.zoom, y: height / 2 - point.y * current.zoom }
      return panBy(target.x - current.x, target.y - current.y, "panTo", callOf(event))
    },
    /** The part of the content in view, in its own units. */
    visible,
    /** Moves the view by screen pixels: positive `dx` shows what's further left. */
    panBy: (dx: unknown, dy: unknown) => {
      return panBy(numberArg("panBy", dx, "dx"), numberArg("panBy", dy, "dy"), "panBy", { reason: "imperative" })
    },
    /** Shows all the content, centered. */
    fit: (event?: Event) => {
      return fit(callOf(event))
    },
    /** Back to 100%, keeping the middle of the view still. */
    reset: (event?: Event) => {
      return zoomAround(1, "reset", callOf(event))
    },
  }
}

type ZoomPan = ReturnType<typeof createZoomPan>

export { WheelMode, ZoomPanReason, createZoomPan }
export type { ZoomPan, ZoomPanBehaviorOptions, ZoomPanDetails }
