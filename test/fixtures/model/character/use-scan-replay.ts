import { useEffect, useMemo, useReducer, useRef, useState } from "react"
import { flushSync } from "react-dom"

import cel from "./character-cel-outline.glb?url"
import soft from "./character-soft-toon.glb?url"
import recordingUrl from "./scan-replay.json?url"
import type { ModelScanStage } from "@/components/ui/model-scan"

import {
  idleScan,
  onBodyPhoto,
  reduceScan,
  replayScan,
  toModelScanProps,
  type ScanEvent,
  type ScanRecording,
} from "./scan-replay"

const glbs: Record<string, string> = { "character-soft-toon.glb": soft, "character-cel-outline.glb": cel }

let recording: Promise<ScanRecording> | undefined
const loadRecording = () =>
  (recording ??= fetch(recordingUrl).then((response) => {
    if (!response.ok) throw new Error(`The scan recording didn't load (${String(response.status)}).`)
    return response.json() as Promise<ScanRecording>
  }))

function useScanReplay({
  slowdown = 9,
  mask: withMask = true,
  holdAt,
}: { slowdown?: number; mask?: boolean; holdAt?: ModelScanStage } = {}) {
  const [state, dispatch] = useReducer(
    (current: typeof idleScan, event: ScanEvent | "reset" | "start") =>
      event === "reset" ? idleScan : event === "start" ? { ...idleScan, started: true } : reduceScan(current, event),
    idleScan,
  )
  // Spec: an engine's events each reach the page in a task of their own, so every stage renders. After a long task
  // (CI's software renderer compiling the model's shaders), overdue timers fire back to back and React would batch
  // them into one render that skips a stage.
  const emit = (event: ScanEvent) => flushSync(() => dispatch(event))
  const [loaded, setLoaded] = useState<ScanRecording>()
  const [held, setHeld] = useState(false)
  const run = useRef<AbortController>(undefined)
  useEffect(() => () => run.current?.abort(), [])
  const start = () => {
    run.current?.abort()
    setHeld(false)
    dispatch("start")
    const controller = new AbortController()
    run.current = controller
    loadRecording()
      .then((next) => {
        if (controller.signal.aborted) return
        setLoaded(next)
        return replayScan(next, emit, {
          glb: (file) => glbs[file] ?? file,
          slowdown,
          signal: controller.signal,
          holdAt,
        }).then(() => setHeld(holdAt !== undefined))
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) throw error
      })
  }
  const cancel = () => {
    run.current?.abort()
    setHeld(false)
    dispatch("reset")
  }
  const place = useMemo(() => (loaded ? onBodyPhoto(loaded) : undefined), [loaded])
  const props = toModelScanProps(state)
  const points = useMemo(() => place?.(state.landmarks) ?? [], [place, state.landmarks])
  const running = props.stage === "detecting" || props.stage === "building" || props.stage === "refining"
  const masks = withMask ? state.masks : undefined
  return { props: { ...props, points, masks }, state, start, cancel, running, held }
}

export { useScanReplay }
