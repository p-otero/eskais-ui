import type { ScanEngine, ScanEvent, ScanInput, StyleId } from "@eskais/character"
import { initialScanState, reduceScan, type CharacterScanState } from "@eskais/character/react"
import { useEffect, useReducer, useRef } from "react"

const RESET = "reset"
type ScanAction = Parameters<typeof reduceScan>[1] | { type: typeof RESET }

const reduce = (state: CharacterScanState, action: ScanAction) =>
  action.type === RESET ? initialScanState : reduceScan(state, action)

// The engine scans a photo in under a second; these hold what it found long enough to see.
const dwellMs: Partial<Record<ScanEvent["type"], number>> = { landmarks: 900, mask: 400, model: 1200, progress: 80 }

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop)
      resolve()
    }, ms)
    if (signal.aborted) stop()
    else signal.addEventListener("abort", stop, { once: true })
  })

const offline = () => Object.assign(new Error("The browser is offline."), { code: "offline" })

function toError(error: unknown) {
  if (error instanceof Error && "code" in error) return error
  return navigator.onLine ? new Error("The scan failed.", { cause: error }) : offline()
}

/** Scans photos with @eskais/character. Nothing is imported or downloaded before `start`; leaving frees everything. */
function usePhotoScan() {
  const [state, dispatch] = useReducer(reduce, initialScanState)
  const engine = useRef<ScanEngine>(undefined)
  const run = useRef<AbortController>(undefined)

  useEffect(
    () => () => {
      run.current?.abort()
      engine.current?.dispose()
      engine.current = undefined
    },
    [],
  )

  const start = async (input: ScanInput, style: StyleId) => {
    run.current?.abort()
    const controller = new AbortController()
    const { signal } = controller
    run.current = controller
    if (!engine.current && !navigator.onLine) {
      dispatch({ type: "error", error: offline() })
      return
    }
    dispatch({ type: "start" })
    try {
      const { createScanEngine } = await import("@eskais/character")
      signal.throwIfAborted()
      // The lite pose model saves a phone 3.6 MB.
      const poseModel = matchMedia("(pointer: coarse)").matches ? "lite" : "full"
      engine.current ??= createScanEngine({ poseModel })
      for await (const event of engine.current.scan(input, { signal, look: { style } })) {
        dispatch({ type: "event", event })
        const ms = dwellMs[event.type]
        if (ms) await pause(ms, signal)
      }
    } catch (error) {
      if (!signal.aborted) dispatch({ type: "error", error: toError(error) })
    }
  }

  const restyle = async (style: StyleId) => {
    const signal = run.current?.signal
    if (!state.character || !engine.current || !signal) return
    try {
      const character = await engine.current.restyle(state.character, { style })
      if (!signal.aborted) dispatch({ type: "restyled", character })
    } catch (error) {
      if (!signal.aborted) dispatch({ type: "error", error: toError(error) })
    }
  }

  const reset = () => {
    run.current?.abort()
    dispatch({ type: "reset" })
  }

  return { state, start, restyle, reset }
}

export { usePhotoScan }
