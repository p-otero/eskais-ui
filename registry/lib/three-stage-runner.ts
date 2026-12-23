import type { StageSize } from "@/lib/three-studio"

/** A picture the page draws and hands to the scene by name, such as a record's label. */
type StageAsset = ImageBitmap | HTMLCanvasElement | OffscreenCanvas

/** A three.js scene a runner draws: it draws `State` on request and says while it still moves. */
type StageScene<State> = {
  /** Whether WebGL runs on the CPU, where every frame is costly: the runner then waits for changes to settle. */
  software: boolean
  /** Resolves once the shaders have compiled and the textures are uploaded; it draws nothing before. */
  prepare: () => Promise<void>
  setSize: (size: StageSize) => void
  /** Whether it has what it needs to draw (an asset it waits for); true when left out. */
  ready?: () => boolean
  /** Whether the state still changes on its own, so the runner draws the next frame too. */
  animating: (state: State) => boolean
  render: (state: State) => void
  receive?: (name: string, asset: StageAsset) => void
  dispose: () => void
}

/** What the page tells the runner: start on a canvas, resize, take a new state or an asset, or stop. */
export const RunnerCommand = {
  start: "start",
  size: "size",
  state: "state",
  asset: "asset",
  dispose: "dispose",
} as const
export type RunnerCommand = (typeof RunnerCommand)[keyof typeof RunnerCommand]

type ToRunner<State, Setup = undefined> =
  | { type: typeof RunnerCommand.start; canvas: OffscreenCanvas; size: StageSize; setup: Setup | undefined }
  | { type: typeof RunnerCommand.size; size: StageSize }
  | { type: typeof RunnerCommand.state; state: State }
  | { type: typeof RunnerCommand.asset; name: string; asset: ImageBitmap }
  | { type: typeof RunnerCommand.dispose }

/** What the runner tells the page: its first frame is up, WebGL isn't there, or the context was lost. */
export const RunnerMessage = {
  shown: "shown",
  unsupported: "unsupported",
  lost: "lost",
} as const

type FromRunner =
  | { type: typeof RunnerMessage.shown }
  | { type: typeof RunnerMessage.unsupported }
  | { type: typeof RunnerMessage.lost }

/** `shown` fires after the first frame; `lost` when the WebGL context is gone. */
type RunnerEvents = { shown: () => void; lost: () => void }

type StageRunner<State> = {
  setSize: (size: StageSize) => void
  setState: (state: State) => void
  setAsset: (name: string, asset: StageAsset) => void
  dispose: () => void
}

/**
 * Starts a runner on a canvas: `null` when the canvas has no WebGL. `setup` is what the scene is built from, fixed
 * for its life (the stage's `setup` option), unlike the state it draws.
 */
type RunnerFactory<State, Setup = undefined> = (
  canvas: HTMLCanvasElement | OffscreenCanvas,
  size: StageSize,
  events: RunnerEvents,
  setup: Setup | undefined,
) => StageRunner<State> | null

const gpuPacing = { settleMs: 0, longestSettleMs: 0, frameMs: 0 }
const softwarePacing = { settleMs: 150, longestSettleMs: 500, frameMs: 66 }

const pixel = new Uint8Array(4)

// Perf: WebGL queues its commands, so only reading a pixel back says when a frame is done and how long it took.
function waitForPixels(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext("webgl2")
  if (gl instanceof WebGL2RenderingContext) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
}

function requestFrame(draw: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
    }
  }
  const timer = setTimeout(draw, 16)
  return () => {
    clearTimeout(timer)
  }
}

function after(milliseconds: number, run: () => void): () => void {
  const timer = setTimeout(run, milliseconds)
  return () => {
    clearTimeout(timer)
  }
}

/**
 * Draws `scene` into `canvas` once per change, and every frame while it animates. On a software renderer it draws at
 * most 15 frames a second, rests after each as long as it took, so the page keeps half the processor, and after the
 * first one waits for changes to settle, up to half a second. `null` when the canvas has no WebGL.
 */
function createStageRunner<State>(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  size: StageSize,
  events: RunnerEvents,
  createScene: (canvas: HTMLCanvasElement | OffscreenCanvas, size: StageSize) => StageScene<State>,
  initial: State,
): StageRunner<State> | null {
  let scene: StageScene<State>
  try {
    scene = createScene(canvas, size)
  } catch {
    return null
  }
  const pacing = scene.software ? softwarePacing : gpuPacing
  let changedAt = 0
  let waitingSince = 0
  let drawnAt = Number.NEGATIVE_INFINITY
  let restMs = pacing.frameMs
  let state = initial
  let prepared = false
  let cancelPending: (() => void) | null = null
  let shown = false
  let lost = false

  const draw = () => {
    cancelPending = null
    if (lost || !prepared || !(scene.ready?.() ?? true)) return
    const from = performance.now()
    scene.render(state)
    if (scene.software) waitForPixels(canvas)
    drawnAt = performance.now()
    if (scene.software) restMs = Math.max(pacing.frameMs, drawnAt - from)
    if (!shown) {
      shown = true
      events.shown()
    }
    if (scene.animating(state)) schedule()
  }
  const schedule = () => {
    if (cancelPending !== null) return
    const now = performance.now()
    const settling =
      !shown || scene.animating(state)
        ? 0
        : Math.min(pacing.settleMs - (now - changedAt), pacing.longestSettleMs - (now - waitingSince))
    const wait = Math.max(settling, restMs - (now - drawnAt))
    cancelPending =
      wait > 0
        ? after(wait, () => {
            cancelPending = null
            schedule()
          })
        : requestFrame(draw)
  }

  void scene.prepare().then(
    () => {
      prepared = true
      schedule()
    },
    () => {
      lost = true
      events.lost()
    },
  )

  canvas.addEventListener("webglcontextlost", () => {
    lost = true
    events.lost()
  })

  return {
    setSize(next) {
      scene.setSize(next)
      schedule()
    },
    setState(next) {
      state = next
      changedAt = performance.now()
      if (cancelPending === null) waitingSince = changedAt
      schedule()
    },
    setAsset(name, asset) {
      scene.receive?.(name, asset)
      schedule()
    },
    dispose() {
      cancelPending?.()
      lost = true
      scene.dispose()
    },
  }
}

function send(message: FromRunner) {
  self.postMessage(message, { transfer: [] })
}

/** Serves a runner to the page from a worker: the page sends `ToRunner` messages and hears `FromRunner` ones. */
function serveStageRunner<State, Setup = undefined>(create: RunnerFactory<State, Setup>) {
  let runner: StageRunner<State> | null = null
  self.addEventListener("message", (event: MessageEvent<ToRunner<State, Setup>>) => {
    const message = event.data
    if (message.type === RunnerCommand.start) {
      runner = create(
        message.canvas,
        message.size,
        {
          shown: () => {
            send({ type: RunnerMessage.shown })
          },
          lost: () => {
            send({ type: RunnerMessage.lost })
          },
        },
        message.setup,
      )
      if (!runner) send({ type: RunnerMessage.unsupported })
      return
    }
    if (!runner) return
    if (message.type === RunnerCommand.size) runner.setSize(message.size)
    else if (message.type === RunnerCommand.state) runner.setState(message.state)
    else if (message.type === RunnerCommand.asset) runner.setAsset(message.name, message.asset)
    else {
      runner.dispose()
      runner = null
      self.close()
    }
  })
}

export { createStageRunner, serveStageRunner }
export type { FromRunner, RunnerEvents, RunnerFactory, StageAsset, StageRunner, StageScene, ToRunner }
