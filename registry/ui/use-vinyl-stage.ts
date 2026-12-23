import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react"

import {
  createVinylStage,
  supportsVinylStage,
  type DeckInput,
  type VinylStage,
} from "@/components/ui/vinyl-scrubber-stage"
import type { StageRenderer } from "@/lib/three-stage"

/** What shows the turntable: nothing yet while the 3D one may still come, the 3D one, or the drawn one without it. */
export type VinylRenderer = StageRenderer

type VinylStageOptions = DeckInput & {
  title: string | undefined
  subtitle: string | undefined
  onRenderer: (renderer: VinylRenderer) => void
}

/**
 * Puts the WebGL turntable in `host` as soon as it's near the viewport, and hands it the position, playback and label
 * text. `onRenderer` says `3d` once it shows and `drawn` when there's no WebGL or it fails.
 */
function useVinylStage(
  host: RefObject<HTMLElement | null>,
  { time, duration, playing, title, subtitle, onRenderer }: VinylStageOptions,
) {
  const stage = useRef<VinylStage | null>(null)

  const rendered = useEffectEvent((renderer: VinylRenderer) => {
    onRenderer(renderer)
  })

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    if (!supportsVinylStage()) {
      rendered("drawn")
      return
    }
    const created = createVinylStage(element, (webgl) => {
      rendered(webgl ? "3d" : "drawn")
    })
    stage.current = created
    return () => {
      created.dispose()
      stage.current = null
      rendered("pending")
    }
  }, [host])

  useEffect(() => {
    stage.current?.update({ time, duration, playing })
  }, [time, duration, playing])

  useEffect(() => {
    stage.current?.label(title, subtitle)
  }, [title, subtitle])
}

export { useVinylStage }
