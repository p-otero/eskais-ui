import { isPlaying, upright } from "@/components/ui/dj-booth-lean"
import type { BoothSetup } from "@/components/ui/dj-booth-room-wall"
import { createBoothScene, type BoothFrame } from "@/components/ui/dj-booth-scene"
import { restingBooth } from "@/components/ui/dj-booth-view"
import { createStageRunner, serveStageRunner, type RunnerFactory } from "@/lib/three-stage-runner"

/** Draws the booth once per change, and every frame while a record turns, a ring pulses or the camera glides. */
const createBoothRunner: RunnerFactory<BoothFrame, BoothSetup> = (canvas, size, events, setup) =>
  createStageRunner<BoothFrame>(
    canvas,
    size,
    events,
    (surface, initial) => {
      const scene = createBoothScene(surface, initial, setup)
      return {
        software: scene.software,
        prepare: scene.prepare,
        setSize: scene.setSize,
        ready: scene.ready,
        animating: ({ view, moving }) => moving && (isPlaying(view) || view.touched.length > 0 || scene.settling()),
        render: scene.render,
        receive: scene.setImage,
        dispose: scene.dispose,
      }
    },
    { view: restingBooth, moving: false, lean: upright },
  )

/** Serves the booth's runner to the page from its worker. */
const serveBoothRunner = () => {
  serveStageRunner<BoothFrame, BoothSetup>(createBoothRunner)
}

export { createBoothRunner, serveBoothRunner }
