import type { Viewport } from "@ui-sdk/core"
import {
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { parseWindowKey, windowKey, windowOf } from "@/components/ui/node-canvas-index"
import type { CanvasBox, CanvasSize } from "@/components/ui/node-canvas-model"

type ViewSource = { subscribe: (listener: () => void) => () => void; viewport: () => Viewport }

const unmeasured: CanvasSize = { width: 1280, height: 800 }

/** The frame's size, read by a ResizeObserver, so working out what's in view never measures the page. */
function useFrameSize(frame: HTMLElement | null) {
  const [size, setSize] = useState(unmeasured)
  useEffect(() => {
    if (!frame || typeof ResizeObserver === "undefined") return undefined
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentBoxSize[0]
      if (!box) return
      const next = { width: Math.round(box.inlineSize), height: Math.round(box.blockSize) }
      setSize((current) => (current.width === next.width && current.height === next.height ? current : next))
    })
    observer.observe(frame)
    return () => {
      observer.disconnect()
    }
  }, [frame])
  return size
}

const contains = (outer: CanvasBox, inner: CanvasBox) =>
  outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom
const areaOf = (box: CanvasBox) => (box.right - box.left) * (box.bottom - box.top)
// Perf: after zooming in this far, the window drops what it no longer needs to keep rendering.
const SHRINK_AREA = 4

function createWindowHold() {
  let current: CanvasBox | undefined
  let key = ""
  return (view: CanvasBox) => {
    const wanted = windowOf(view)
    if (!current || !contains(current, view) || areaOf(current) > SHRINK_AREA * areaOf(wanted)) {
      current = wanted
      key = windowKey(wanted)
    }
    return key
  }
}

/**
 * The part of the canvas worth rendering, as a box in canvas pixels. It stays put while the view moves inside it, so
 * panning and zooming render nodes only when the view reaches its edge, and that render runs in the background: the
 * margin around the view covers what a pan shows meanwhile.
 */
function useCanvasWindow(source: ViewSource, frame: CanvasSize): CanvasBox {
  const [hold] = useState(createWindowHold)
  const read = () => {
    const { x, y, zoom } = source.viewport()
    return hold({ left: -x / zoom, top: -y / zoom, right: (frame.width - x) / zoom, bottom: (frame.height - y) / zoom })
  }
  const key = useDeferredValue(useSyncExternalStore(source.subscribe, read, read))
  return useMemo(() => parseWindowKey(key), [key])
}

type StateSource<State> = { instance: { subscribe: (listener: () => void) => () => void; get: () => State } }

/** What `read` takes from the canvas's state, re-rendering only when that changes, never on a pan or a drag. */
function useStateOf<State, Value>({ instance }: StateSource<State>, read: (state: State) => Value): Value {
  const snapshot = () => read(instance.get())
  return useSyncExternalStore(instance.subscribe, snapshot, snapshot)
}

/** Calls `fit` once, before the first paint, with the nodes' estimated sizes so the view never jumps. */
function useFitOnce(enabled: boolean, fit: () => void) {
  const run = useEffectEvent(fit)
  const done = useRef(false)
  useLayoutEffect(() => {
    if (!enabled || done.current) return
    done.current = true
    run()
  }, [enabled])
}

export { useCanvasWindow, useFitOnce, useFrameSize, useStateOf }
export type { ViewSource }
