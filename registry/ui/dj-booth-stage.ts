import { isPlaying, isTurning, leanedShot, leanToward, upright } from "@/components/ui/dj-booth-lean"
import {
  drawDeckPrint,
  drawFaceplate,
  drawLabel,
  drawRecordGrooves,
  whenFontsLoad,
  type BoothLegends,
  type RecordLabel,
} from "@/components/ui/dj-booth-prints"
import {
  drawWallMarks,
  BoothRoom,
  type BoothSetup,
  type BoothWall,
  type BoothWallPaint,
} from "@/components/ui/dj-booth-room-wall"
import type { BoothFrame } from "@/components/ui/dj-booth-scene"
import type { BoothView, DeckId, Shot } from "@/components/ui/dj-booth-view"
import type { TrackWave } from "@/components/ui/dj-booth-wave"
import { createThreeStage, supportsThreeStage } from "@/lib/three-stage"
import { PointerType } from "@/lib/change-reason"

type BoothStage = {
  /** `shot` as the scene shows it now, with the camera's lean. */
  seen: (shot: Shot) => Shot
  update: (view: BoothView) => void
  legends: (legends: BoothLegends) => void
  label: (deck: DeckId, label: RecordLabel) => void
  /** Presses a record's own music into its grooves, once its waveform is read. */
  grooves: (deck: DeckId, wave: TrackWave) => void
  /** Paints the marks on the room's back wall, when the stage was set up for some. */
  marks: (paint: BoothWallPaint) => void
  dispose: () => void
}

// Perf: the page reads the booth every frame; at rest, the same booth read later draws the same picture, so the scene
// gets it once and stops drawing.
const restingPose = (view: BoothView) =>
  isTurning(view) ? null : JSON.stringify(view, (key, value: unknown) => (key === "at" ? undefined : value))

const epochNow = () => performance.timeOrigin + performance.now()

const share = (at: number, from: number, size: number) => Math.min(1, Math.max(-1, ((at - from) / size) * 2 - 1))

function watchMouse(host: HTMLElement, moved: (to: { x: number; y: number }) => void) {
  const follow = (event: PointerEvent) => {
    if (event.pointerType !== PointerType.mouse || event.buttons !== 0) return
    const box = host.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return
    moved({ x: share(event.clientX, box.left, box.width), y: share(event.clientY, box.top, box.height) })
  }
  window.addEventListener("pointermove", follow, { passive: true })
  return () => {
    window.removeEventListener("pointermove", follow)
  }
}

/**
 * The booth in `host`, in the room `setup` names: a WebGL scene drawn in a worker where the browser can, on the page
 * otherwise. The mixer's faceplate, the records' labels and the marks on the room's wall are drawn on the page, the
 * words in the host's font, and handed to the scene.
 */
function createBoothStage(
  host: HTMLElement,
  initial: BoothView,
  setup: BoothSetup,
  onRenderer: (webgl: boolean) => void,
): BoothStage {
  const family = getComputedStyle(host).fontFamily || "sans-serif"
  let view = initial
  let pose: string | null = null
  let lean = upright
  let ended = false
  let printed: BoothLegends | null = null
  let painted: BoothWallPaint | null = null
  const labels = new Map<DeckId, RecordLabel>()
  const pressed = new Map<DeckId, TrackWave>()

  const stage = createThreeStage<BoothFrame, BoothSetup>(host, {
    slot: "dj-booth-canvas",
    setup,
    worker: () =>
      new Worker(new URL("./dj-booth-worker.js", import.meta.url), {
        type: "module",
      }),
    runner: () => import("@/components/ui/dj-booth-runner").then((module) => module.createBoothRunner),
    state: ({ inView, reducedMotion }) => ({
      view,
      lean,
      moving: inView && !reducedMotion,
    }),
    onRenderer,
  })

  const moving = () => stage.view().inView && !stage.view().reducedMotion
  const stopWatching = watchMouse(host, (to) => {
    if (!moving()) return
    lean = leanToward(lean, to, epochNow())
    stage.refresh()
  })

  const print = () => {
    stage.asset("deck-print", drawDeckPrint(family))
    if (printed) stage.asset("faceplate", drawFaceplate(printed, family))
    for (const [deck, label] of labels) stage.asset(`label-${deck}`, drawLabel(deck, label, family))
  }

  stage.asset("deck-print", drawDeckPrint(family))
  whenFontsLoad(family, () => {
    if (!ended) print()
  })

  return {
    seen: (shot) => (moving() ? leanedShot(shot, lean, epochNow(), isPlaying(view)) : shot),
    update(next) {
      view = next
      const nextPose = restingPose(next)
      if (nextPose !== null && nextPose === pose) return
      pose = nextPose
      stage.refresh()
    },
    legends(next) {
      if (JSON.stringify(next) === JSON.stringify(printed)) return
      printed = next
      stage.asset("faceplate", drawFaceplate(next, family))
    },
    label(deck, next) {
      const current = labels.get(deck)
      if (current?.title === next.title && current.subtitle === next.subtitle) return
      labels.set(deck, next)
      stage.asset(`label-${deck}`, drawLabel(deck, next, family))
    },
    grooves(deck, wave) {
      if (pressed.get(deck) === wave) return
      pressed.set(deck, wave)
      stage.asset(`grooves-${deck}`, drawRecordGrooves(wave))
    },
    marks(paint) {
      if (setup.room === BoothRoom.none || !setup.marks || paint === painted) return
      painted = paint
      stage.asset("room-marks", drawWallMarks(paint))
    },
    dispose() {
      ended = true
      stopWatching()
      stage.dispose()
    },
  }
}

export { createBoothStage, supportsThreeStage as supportsBoothStage }
export type { BoothLegends, BoothStage, BoothWall, BoothWallPaint, RecordLabel }
