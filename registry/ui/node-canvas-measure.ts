import type { CanvasSize } from "@/components/ui/node-canvas-model"

/**
 * Measures nodes with one ResizeObserver and hands the sizes over once a frame, so a hundred nodes mounting at once
 * store their sizes in one change. Sizes are layout sizes, the same at any zoom.
 */
function createCanvasMeasure(
  write: (sizes: ReadonlyMap<string, CanvasSize>) => void,
  read: () => ReadonlyMap<string, CanvasSize>,
) {
  const ids = new WeakMap<Element, string>()
  const pending = new Map<string, CanvasSize>()
  let frame = 0
  let observer: ResizeObserver | undefined

  const flush = () => {
    frame = 0
    const current = read()
    let next: Map<string, CanvasSize> | undefined
    for (const [id, size] of pending) {
      const known = current.get(id)
      if (known?.width === size.width && known.height === size.height) continue
      next ??= new Map(current)
      next.set(id, size)
    }
    pending.clear()
    if (next) write(next)
  }

  const observed = (entries: ResizeObserverEntry[]) => {
    for (const entry of entries) {
      const id = ids.get(entry.target)
      const box = entry.borderBoxSize[0]
      if (id === undefined || !box) continue
      pending.set(id, { width: Math.round(box.inlineSize), height: Math.round(box.blockSize) })
    }
    if (pending.size > 0 && frame === 0) frame = requestAnimationFrame(flush)
  }

  return {
    observe: (el: HTMLElement, id: string) => {
      if (typeof ResizeObserver === "undefined") return () => undefined
      observer ??= new ResizeObserver(observed)
      ids.set(el, id)
      observer.observe(el)
      return () => {
        observer?.unobserve(el)
        ids.delete(el)
      }
    },
    disconnect: () => {
      observer?.disconnect()
      if (frame !== 0) cancelAnimationFrame(frame)
    },
  }
}

export { createCanvasMeasure }
