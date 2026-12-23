import { useEffect, useState } from "react"

import type { Track } from "@/components/ui/dj-booth-engine"
import { readMap } from "@/components/ui/dj-booth-map"
import { leadIn, pressLoop, type LoopRecipe } from "@/components/ui/dj-booth-synth"

/** A loop to press for the crate: its recipe and the title it's loaded by. */
type DjLoop = LoopRecipe & { title: string }

const pressRate = 48000

/**
 * Presses synthesized loops into records for a `DjBooth`'s crate, in the browser, in about a second each; the crate is
 * empty until they're done, and on the server. Keep `loops` the same array between renders.
 */
function useDjCrate(loops: readonly DjLoop[]): Track[] {
  const [crate, setCrate] = useState<Track[]>([])

  useEffect(() => {
    let live = true
    void Promise.all(loops.map((loop) => pressLoop({ ...loop, sampleRate: pressRate }))).then((buffers) => {
      if (!live) return
      setCrate(
        loops.map((loop, index) => {
          const buffer = buffers[index]!
          const grid = { bpm: loop.bpm, firstBeat: leadIn }
          return { id: loop.title, title: loop.title, buffer, ...grid, ...readMap(buffer, grid) }
        }),
      )
    })
    return () => {
      live = false
    }
  }, [loops])

  return crate
}

export { useDjCrate }
export type { DjLoop }
