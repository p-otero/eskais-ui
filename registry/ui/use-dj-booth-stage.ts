import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react"

import type { Track } from "@/components/ui/dj-booth-engine"
import {
  createBoothStage,
  supportsBoothStage,
  type BoothLegends,
  type BoothStage,
  type RecordLabel,
} from "@/components/ui/dj-booth-stage"
import { BoothRoom, type BoothWallPaint } from "@/components/ui/dj-booth-room-wall"
import { deckIds, restingBooth, type BoothView, type DeckId, type Shot } from "@/components/ui/dj-booth-view"

/** What shows the booth: nothing yet while the 3D one may still come, the 3D one, or none without WebGL. */
export const BoothRenderer = { pending: "pending", threeD: "3d", none: "none" } as const
export type BoothRenderer = (typeof BoothRenderer)[keyof typeof BoothRenderer]

const emptyLabel: RecordLabel = { title: "", subtitle: "" }
const labelOf = (track: Track | null): RecordLabel =>
  track ? { title: track.title, subtitle: `${String(track.bpm)} BPM` } : emptyLabel

function press(stage: BoothStage, deck: DeckId, track: Track | null) {
  if (track?.wave) stage.grooves(deck, track.wave)
}

type BoothStageOptions = {
  legends: BoothLegends
  /** The record on each deck, whose title and tempo its label prints. */
  decks: Record<DeckId, Track | null>
  room: BoothRoom
  roomMarks: BoothWallPaint | undefined
  onRenderer: (renderer: BoothRenderer) => void
}

/**
 * Puts the WebGL booth in `host` as soon as it's near the viewport, in its room, with the printed legends, the
 * records' labels and the marks on the room's wall. It returns `show(view)`, which hands the scene a new view without
 * a render, as often as every frame, and `seen(shot)`, the shot as the scene shows it now. `onRenderer` says `3d` once it shows and `none` when there's no WebGL or it
 * fails. Another room, or marks where there were none, builds the scene again.
 */
function useDjBoothStage(
  host: RefObject<HTMLElement | null>,
  { legends, decks, room, roomMarks, onRenderer }: BoothStageOptions,
) {
  const stage = useRef<BoothStage | null>(null)
  const latest = useRef<BoothView>(restingBooth)
  const marked = room !== BoothRoom.none && roomMarks !== undefined

  const rendered = useEffectEvent((renderer: BoothRenderer) => {
    onRenderer(renderer)
  })

  const dress = useEffectEvent((created: BoothStage) => {
    created.legends(legends)
    created.label("a", labelOf(decks.a))
    created.label("b", labelOf(decks.b))
    for (const deck of deckIds) press(created, deck, decks[deck])
    if (roomMarks) created.marks(roomMarks)
  })

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    if (!supportsBoothStage()) {
      rendered(BoothRenderer.none)
      return
    }
    const created = createBoothStage(element, latest.current, { room, marks: marked }, (webgl) => {
      rendered(webgl ? BoothRenderer.threeD : BoothRenderer.none)
    })
    stage.current = created
    dress(created)
    return () => {
      created.dispose()
      stage.current = null
      rendered(BoothRenderer.pending)
    }
  }, [host, room, marked])

  useEffect(() => {
    stage.current?.legends(legends)
  }, [legends])

  useEffect(() => {
    stage.current?.label("a", labelOf(decks.a))
    stage.current?.label("b", labelOf(decks.b))
    if (stage.current) for (const deck of deckIds) press(stage.current, deck, decks[deck])
  }, [decks])

  useEffect(() => {
    if (roomMarks) stage.current?.marks(roomMarks)
  }, [roomMarks])

  const show = useCallback((view: BoothView) => {
    latest.current = view
    stage.current?.update(view)
  }, [])
  const seen = useCallback((shot: Shot) => stage.current?.seen(shot) ?? shot, [])
  return { show, seen }
}

export { useDjBoothStage }
