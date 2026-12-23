import {
  RunnerMessage,
  type FromRunner,
  type RunnerEvents,
  type RunnerFactory,
  type StageRunner,
  type ToRunner,
} from "@/lib/three-stage-runner"
import type { StageSize } from "@/lib/three-studio"

/** What shows a 3D scene: nothing yet while the 3D one may still come, the 3D one, or the drawing without it. */
const StageRenderer = { pending: "pending", threeD: "3d", drawn: "drawn" } as const
type StageRenderer = (typeof StageRenderer)[keyof typeof StageRenderer]

/** What the page knows that changes what a scene draws: whether the stage is on screen and motion is reduced. */
type StageView = { inView: boolean; reducedMotion: boolean }

type ThreeStageOptions<State, Setup = undefined> = {
  /** The `data-slot` of the canvas the stage adds to the host. */
  slot: string
  /** What the scene is built from, handed to the runner once as it starts; a different one takes a new stage. */
  setup?: Setup
  /** Starts the module worker that serves the runner: `() => new Worker(new URL("./x-worker.js", import.meta.url), { type: "module" })`. */
  worker: () => Worker
  /** Loads the runner to draw on the page where a worker can't: `() => import("./x-runner").then((m) => m.createXRunner)`. */
  runner: () => Promise<RunnerFactory<State, Setup>>
  /** The state to draw now; the stage asks again on `refresh()`, when it scrolls in or out and when motion changes. */
  state: (view: StageView) => State
  /** Runs with the host's size, on the first measure and after every resize. */
  onSize?: (size: StageSize) => void
  /** Runs with true once WebGL drew its first frame, and with false when it gave up, before or after that frame. */
  onRenderer?: (webgl: boolean) => void
}

type ThreeStage = {
  /** Sends the state again, read from `options.state`. */
  refresh: () => void
  /** Hands the scene a picture drawn on the page, by name. */
  asset: (name: string, canvas: HTMLCanvasElement) => void
  view: () => StageView
  dispose: () => void
}

type Link<State> = {
  setSize: (size: StageSize) => void
  setState: (state: State) => void
  setAsset: (name: string, canvas: HTMLCanvasElement) => void
  dispose: () => void
}

type LinkEvents = RunnerEvents & { failed: () => void }

const quietInputMs = 200
const inputEvents = ["keydown", "pointerdown", "wheel", "touchstart"]
const nearViewport = "50% 0px"

/** Whether the browser has WebGL at all; a server or a test DOM without it keeps the drawing. */
const supportsThreeStage = () =>
  typeof window !== "undefined" && typeof WebGLRenderingContext !== "undefined" && typeof ResizeObserver === "function"

function makeCanvas(slot: string) {
  const canvas = document.createElement("canvas")
  canvas.dataset.slot = slot
  canvas.setAttribute("aria-hidden", "true")
  return canvas
}

function workerLink<State>(
  canvas: HTMLCanvasElement,
  size: StageSize,
  setup: unknown,
  start: () => Worker,
  events: LinkEvents,
): Link<State> | null {
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return null
  if (!("transferControlToOffscreen" in canvas) || typeof createImageBitmap !== "function") return null
  let worker: Worker
  try {
    worker = start()
  } catch {
    return null
  }
  let shown = false
  let disposed = false
  const send = (message: ToRunner<State, unknown>, transfer: Transferable[] = []) => {
    worker.postMessage(message, transfer)
  }
  worker.addEventListener("message", (event: MessageEvent<FromRunner>) => {
    if (event.data.type === RunnerMessage.shown) {
      shown = true
      events.shown()
    } else if (event.data.type === RunnerMessage.lost) events.lost()
    else events.failed()
  })
  worker.addEventListener("error", () => {
    if (shown) events.lost()
    else events.failed()
  })
  const offscreen = canvas.transferControlToOffscreen()
  send({ type: "start", canvas: offscreen, size, setup }, [offscreen])
  return {
    setSize: (next) => {
      send({ type: "size", size: next })
    },
    setState: (state) => {
      send({ type: "state", state })
    },
    setAsset: (name, picture) => {
      void createImageBitmap(picture).then((asset) => {
        if (disposed) asset.close()
        else send({ type: "asset", name, asset }, [asset])
      })
    },
    dispose: () => {
      disposed = true
      send({ type: "dispose" })
    },
  }
}

function pageLink<State, Setup>(
  canvas: HTMLCanvasElement,
  size: StageSize,
  setup: Setup | undefined,
  load: () => Promise<RunnerFactory<State, Setup>>,
  events: LinkEvents,
): Link<State> {
  let runner: StageRunner<State> | null = null
  let disposed = false
  let latest: {
    size: StageSize
    state?: State
    assets: Map<string, HTMLCanvasElement>
  } = { size, assets: new Map() }
  void load().then((create) => {
    if (disposed) return
    runner = create(canvas, latest.size, events, setup)
    if (!runner) {
      events.failed()
      return
    }
    if (latest.state !== undefined) runner.setState(latest.state)
    for (const [name, asset] of latest.assets) runner.setAsset(name, asset)
  }, events.failed)
  return {
    setSize: (next) => {
      latest = { ...latest, size: next }
      runner?.setSize(next)
    },
    setState: (state) => {
      latest = { ...latest, state }
      runner?.setState(state)
    },
    setAsset: (name, asset) => {
      latest.assets.set(name, asset)
      runner?.setAsset(name, asset)
    },
    dispose: () => {
      disposed = true
      runner?.dispose()
    },
  }
}

function whenQuiet(start: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    for (const name of inputEvents) removeEventListener(name, wait, true)
  }
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      stop()
      if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 1000 })
      else start()
    }, quietInputMs)
  }
  for (const name of inputEvents) addEventListener(name, wait, { capture: true, passive: true })
  wait()
  return stop
}

function whenNear(host: HTMLElement, near: () => void): () => void {
  if (typeof IntersectionObserver !== "function") {
    near()
    return () => {}
  }
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      near()
    },
    { rootMargin: nearViewport },
  )
  observer.observe(host)
  return () => {
    observer.disconnect()
  }
}

/**
 * A three.js scene in `host`: drawn in a module worker where the browser can (an OffscreenCanvas), started as soon as
 * `host` is measured and near the viewport, or on the page, once input has been quiet for a moment. `host` gets
 * `data-renderer="webgl"` once the first frame is drawn, and loses it when WebGL fails or its context is lost;
 * `onRenderer` says so, for a drawing to take over.
 */
function createThreeStage<State, Setup = undefined>(
  host: HTMLElement,
  options: ThreeStageOptions<State, Setup>,
): ThreeStage {
  const motion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
  let inView = typeof IntersectionObserver !== "function"
  let near = false
  let size: StageSize | null = null
  const assets = new Map<string, HTMLCanvasElement>()
  let link: Link<State> | null = null
  let canvas: HTMLCanvasElement | null = null
  let cancelPageStart: (() => void) | undefined
  let ended = false

  const view = (): StageView => ({
    inView,
    reducedMotion: motion?.matches ?? false,
  })
  const refresh = () => link?.setState(options.state(view()))

  const removeCanvas = () => {
    link?.dispose()
    link = null
    canvas?.remove()
    canvas = null
    delete host.dataset.renderer
  }

  const giveUp = () => {
    if (ended) return
    ended = true
    removeCanvas()
    options.onRenderer?.(false)
  }

  const addCanvas = () => {
    const added = makeCanvas(options.slot)
    host.append(added)
    canvas = added
    return added
  }

  const shown = () => {
    if (ended) return
    host.dataset.renderer = "webgl"
    options.onRenderer?.(true)
  }

  const hand = (next: Link<State>) => {
    link = next
    next.setState(options.state(view()))
    for (const [name, asset] of assets) next.setAsset(name, asset)
  }

  const drawOnPage = () => {
    cancelPageStart = whenQuiet(() => {
      if (ended || link || !size) return
      hand(pageLink(addCanvas(), size, options.setup, options.runner, { shown, lost: giveUp, failed: giveUp }))
    })
  }

  const start = () => {
    if (ended || canvas || !size || !near) return
    const worker = workerLink<State>(addCanvas(), size, options.setup, options.worker, {
      shown,
      lost: giveUp,
      failed: () => {
        removeCanvas()
        if (!ended) drawOnPage()
      },
    })
    if (worker) hand(worker)
    else {
      removeCanvas()
      drawOnPage()
    }
  }

  const resize = new ResizeObserver(([entry]) => {
    if (!entry || ended) return
    const { width, height } = entry.contentRect
    const first = size === null
    size = { width, height, pixelRatio: devicePixelRatio || 1 }
    options.onSize?.(size)
    if (link) link.setSize(size)
    else if (first) start()
  })
  resize.observe(host)

  const stopWatching = whenNear(host, () => {
    near = true
    start()
  })

  const visibility =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([entry]) => {
          inView = entry?.isIntersecting ?? true
          refresh()
        })
      : null
  visibility?.observe(host)

  motion?.addEventListener("change", refresh)

  return {
    refresh,
    view,
    asset(name, picture) {
      assets.set(name, picture)
      link?.setAsset(name, picture)
    },
    dispose() {
      ended = true
      cancelPageStart?.()
      stopWatching()
      resize.disconnect()
      visibility?.disconnect()
      motion?.removeEventListener("change", refresh)
      removeCanvas()
    },
  }
}

export { createThreeStage, StageRenderer, supportsThreeStage }
export type { StageView, ThreeStage, ThreeStageOptions }
