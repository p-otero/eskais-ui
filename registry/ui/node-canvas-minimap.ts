import type { NodeCanvasApi } from "@/components/ui/node-canvas-api"
import { boxOf, sizeOf, unionOf, type CanvasBox } from "@/components/ui/node-canvas-model"
import type { NodeCanvasState } from "@/components/ui/node-canvas-state"

type Store = {
  get: () => NodeCanvasState
  subscribe: (listener: (liveOnly: boolean, delivered: boolean, changed: readonly string[]) => void) => () => void
}

const PAD = 0.08
const NODE_RADIUS = 12
const IDLE_TIMEOUT_MS = 250
const redrawKeys = new Set(["value", "sizes", "selected", "viewport"])

function whenIdle(run: () => void) {
  if ("requestIdleCallback" in globalThis) {
    const id = requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS })
    return () => {
      cancelIdleCallback(id)
    }
  }
  const id = setTimeout(run, 0)
  return () => {
    clearTimeout(id)
  }
}

/**
 * Draws every node on a canvas element, scaled to fit, and the view as a frame over them. Nodes redraw when the page
 * is idle and only when the graph, the sizes, the selection or the theme change; panning moves the frame alone.
 * A press or a drag on it centers the view there.
 */
function bindMinimap(el: HTMLElement, api: NodeCanvasApi, store: Store) {
  const canvas = el.querySelector("canvas")
  const view = el.querySelector<HTMLElement>("[data-minimap-view]")
  if (!canvas || !view) return undefined
  let bounds: CanvasBox | undefined
  let scale = 1
  let shift = { x: 0, y: 0 }
  let pending: (() => void) | undefined
  let drawn: unknown[] = []

  const place = () => {
    const visible = api.zoomPan.visible()
    if (!bounds) {
      view.hidden = true
      return
    }
    view.hidden = false
    const left = shift.x + (visible.left - bounds.left) * scale
    const top = shift.y + (visible.top - bounds.top) * scale
    view.style.transform = `translate(${String(left)}px, ${String(top)}px)`
    view.style.width = `${String((visible.right - visible.left) * scale)}px`
    view.style.height = `${String((visible.bottom - visible.top) * scale)}px`
  }

  const draw = () => {
    pending = undefined
    const state = store.get()
    const key = [state.value, state.sizes, state.selected]
    if (key.every((part, at) => drawn[at] === part) && drawn.length > 0) {
      place()
      return
    }
    drawn = key
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const ratio = globalThis.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")
    const content = unionOf(state.value.nodes.map((node) => boxOf(node, sizeOf(state.sizes, node.id))))
    if (!context || !content) {
      bounds = undefined
      place()
      return
    }
    const padX = (content.right - content.left) * PAD
    const padY = (content.bottom - content.top) * PAD
    bounds = {
      left: content.left - padX,
      top: content.top - padY,
      right: content.right + padX,
      bottom: content.bottom + padY,
    }
    scale = Math.min(width / (bounds.right - bounds.left), height / (bounds.bottom - bounds.top))
    shift = {
      x: (width - (bounds.right - bounds.left) * scale) / 2,
      y: (height - (bounds.bottom - bounds.top) * scale) / 2,
    }
    const style = getComputedStyle(el)
    const selected = new Set(state.selected)
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.setTransform(
      ratio * scale,
      0,
      0,
      ratio * scale,
      ratio * (shift.x - bounds.left * scale),
      ratio * (shift.y - bounds.top * scale),
    )
    // Perf: a corner under a pixel looks square, and plain rectangles draw many times faster on a large graph.
    const rounded = NODE_RADIUS * scale * ratio >= 1
    for (const pass of [false, true]) {
      context.fillStyle = style.getPropertyValue(pass ? "--minimap-selected" : "--minimap-node")
      if (!rounded) context.beginPath()
      for (const node of state.value.nodes) {
        if (selected.has(node.id) !== pass) continue
        const size = sizeOf(state.sizes, node.id)
        if (rounded) {
          context.beginPath()
          context.roundRect(node.position.x, node.position.y, size.width, size.height, NODE_RADIUS)
          context.fill()
        } else {
          context.rect(node.position.x, node.position.y, size.width, size.height)
        }
      }
      if (!rounded) context.fill()
    }
    place()
  }
  // Perf: a press, a drop or a new edge shows on the canvas first; the miniature of every node redraws after it.
  const schedule = () => {
    pending ??= whenIdle(draw)
  }

  const unsubscribe = store.subscribe((_liveOnly, _delivered, changed) => {
    if (changed.includes("viewport") && changed.length === 1 && drawn.length > 0) place()
    else if (changed.some((key) => redrawKeys.has(key))) {
      schedule()
    }
  })
  const theme = new MutationObserver((records) => {
    if (records.some((record) => record.attributeName !== "data-appearance-switching")) {
      drawn = []
      schedule()
    }
  })
  theme.observe(document.documentElement, { attributes: true })

  const centerAt = (event: PointerEvent) => {
    if (!bounds) return
    const rect = canvas.getBoundingClientRect()
    const x = bounds.left + (event.clientX - rect.left - shift.x) / scale
    api.zoomPan.panTo(x, bounds.top + (event.clientY - rect.top - shift.y) / scale, event)
  }
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    el.setPointerCapture(event.pointerId)
    centerAt(event)
  }
  const move = (event: PointerEvent) => {
    if (el.hasPointerCapture(event.pointerId)) centerAt(event)
  }
  el.addEventListener("pointerdown", down)
  el.addEventListener("pointermove", move)
  schedule()

  return () => {
    unsubscribe()
    theme.disconnect()
    pending?.()
    el.removeEventListener("pointerdown", down)
    el.removeEventListener("pointermove", move)
  }
}

export { bindMinimap }
