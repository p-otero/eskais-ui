import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import type { SectionKind, TrackMap } from "@/components/ui/dj-booth-map"
import { deckIds, type DeckId } from "@/components/ui/dj-booth-view"
import { drawOverview, drawZoom, fitCanvas, type Size, type ZoomLane } from "@/components/ui/dj-booth-waveform"

const wavesKey = "eskais:dj-booth:waves"
const wavesListeners = new Set<() => void>()
let fallback: boolean | null = null

function readWaves() {
  if (fallback !== null) return fallback
  try {
    return globalThis.localStorage.getItem(wavesKey) !== "off"
  } catch {
    return true
  }
}

const subscribeWaves = (changed: () => void) => {
  wavesListeners.add(changed)
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key === wavesKey) changed()
  }
  globalThis.addEventListener("storage", fromOtherTab)
  return () => {
    wavesListeners.delete(changed)
    globalThis.removeEventListener("storage", fromOtherTab)
  }
}

function rememberWaves(shown: boolean) {
  try {
    globalThis.localStorage.setItem(wavesKey, shown ? "on" : "off")
    fallback = null
  } catch {
    // Spec: storage can be blocked or full; the choice then lasts until the page reloads.
    fallback = shown
  }
  for (const listener of wavesListeners) listener()
}

/** Whether the booth shows its waveforms, remembered on this device, and how to change it. */
function useWavesShown(): [boolean, (shown: boolean) => void] {
  const shown = useSyncExternalStore(subscribeWaves, readWaves, () => true)
  return [shown, rememberWaves]
}

function useSize(element: HTMLElement | null) {
  const [size, setSize] = useState<Size | null>(null)
  useEffect(() => {
    if (!element || typeof ResizeObserver !== "function") return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [element])
  return size
}

/**
 * Draws a record's overview into its canvas when it is sized, and again when the map, plan or section names change.
 * It hands back the canvas's ref.
 */
function useOverview(map: TrackMap, planBars: readonly number[], sectionNames: Record<SectionKind, string>) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const size = useSize(canvas)
  useEffect(() => {
    if (!canvas || !size) return
    drawOverview(canvas, size, { map, planBars, sectionNames, font: getComputedStyle(canvas).fontFamily })
  }, [canvas, size, map, planBars, sectionNames])
  return setCanvas
}

type WavesSetup = {
  engine: DjEngine | null
  /** Runs the loop: the waves are shown and the sound is on. */
  running: boolean
  /** Beats either side of now in the zoomed view. */
  beats: number
}

const offScreen = "translateX(-200%)"

/**
 * Moves each deck's playhead along its overview and draws the zoomed view, once a frame while the waves are shown, the
 * sound is on and the booth is on screen, without a React render. A stopped booth is drawn again only when a deck's
 * record changes. It hands back refs for the zoomed canvas, the booth's view and each deck's playhead (a full-width
 * layer moved by a transform).
 */
function useWaves({ engine, running, beats }: WavesSetup) {
  const [zoom, setZoom] = useState<HTMLCanvasElement | null>(null)
  const zoomSize = useSize(zoom)
  const area = useRef<HTMLDivElement | null>(null)
  const heads = useRef<Record<DeckId, HTMLElement | null>>({ a: null, b: null })
  const visible = useRef(true)

  const frame = useEffectEvent((context: CanvasRenderingContext2D | null, size: Size | null, span: number) => {
    if (!engine) return
    const time = engine.heard()
    const lanes = deckIds.map((deck): ZoomLane => {
      const { track } = engine.deck(deck)
      const head = heads.current[deck]
      const position = track ? engine.position(deck, time) : 0
      if (head) {
        const bars = track?.map?.bars.length ?? 0
        const progress = track && bars > 0 ? (position - track.firstBeat) / (bars * (240 / track.bpm)) : -2
        head.style.transform = progress < -1 ? offScreen : `translateX(${String(Math.min(1, progress) * 100)}%)`
      }
      return track?.wave ? { wave: track.wave, position, bpm: track.bpm, firstBeat: track.firstBeat } : null
    })
    if (context && size) drawZoom(context, size, [lanes[0] ?? null, lanes[1] ?? null], span)
  })

  useEffect(() => {
    const target = area.current
    if (!target || typeof IntersectionObserver !== "function") return
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry?.isIntersecting ?? true
    })
    observer.observe(target)
    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!running) return
    const context = zoom && zoomSize ? (fitCanvas(zoom, zoomSize)?.context ?? null) : null
    let drawn: readonly (Track | null)[] | null = null
    let id = 0
    const tick = () => {
      const tracks = deckIds.map((deck) => engine?.deck(deck).track ?? null)
      const still = !engine || deckIds.every((deck) => engine.read(`${deck}.motor`) === 0)
      const same = drawn?.every((track, index) => track === tracks[index]) === true
      if (visible.current && !(still && same)) {
        frame(context, zoomSize, beats)
        drawn = tracks
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
    }
  }, [running, engine, zoom, zoomSize, beats])

  const playhead = useMemo<Record<DeckId, (element: HTMLElement | null) => void>>(
    () => ({
      a: (element) => {
        heads.current.a = element
      },
      b: (element) => {
        heads.current.b = element
      },
    }),
    [],
  )

  return { zoom: setZoom, area, playhead }
}

export { useOverview, useWaves, useWavesShown }
