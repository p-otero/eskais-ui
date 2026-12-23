import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createStageRunner, type StageScene } from "@/lib/three-stage-runner"

type Dial = { turn: number; spinning?: boolean }

const size = { width: 300, height: 200, pixelRatio: 1 }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
  vi.stubGlobal("requestAnimationFrame", undefined)
  vi.stubGlobal("WebGL2RenderingContext", FakeGl)
  FakeGl.frameMs = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

class FakeGl {
  static frameMs = 0
  readPixels() {
    vi.advanceTimersByTime(FakeGl.frameMs)
  }
}

class FakeCanvas extends EventTarget {
  gl = new FakeGl()
  getContext() {
    return this.gl
  }
}

function runnerOn(software: boolean) {
  const drawn: { turn: number; at: number }[] = []
  const shown = vi.fn()
  const scene: StageScene<Dial> = {
    software,
    prepare: () => Promise.resolve(),
    setSize: () => {},
    animating: ({ spinning }) => spinning === true,
    render: ({ turn }) => {
      drawn.push({ turn, at: performance.now() })
    },
    dispose: () => {},
  }
  const canvas = new FakeCanvas() as unknown as OffscreenCanvas
  const runner = createStageRunner<Dial>(canvas, size, { shown, lost: () => {} }, () => scene, { turn: 0 })
  if (!runner) throw new Error("The runner didn't start")
  return { runner, drawn, shown }
}

async function turnEveryFrame(runner: ReturnType<typeof runnerOn>["runner"], from: number, frames: number) {
  for (let frame = 0; frame < frames; frame++) {
    runner.setState({ turn: from + frame })
    await vi.advanceTimersByTimeAsync(16)
  }
}

test("on a software renderer the first frame shows at once, even while the state changes every frame", async () => {
  const { runner, shown } = runnerOn(true)
  await turnEveryFrame(runner, 1, 4)
  expect(shown).toHaveBeenCalledOnce()
  runner.dispose()
})

test("on a software renderer a state that never settles is still drawn twice a second, and its last value at the end", async () => {
  const { runner, drawn } = runnerOn(true)
  await turnEveryFrame(runner, 1, 4)
  drawn.length = 0
  await turnEveryFrame(runner, 100, 125)
  expect(drawn.length).toBeGreaterThanOrEqual(3)
  expect(drawn.length).toBeLessThanOrEqual(5)
  await vi.advanceTimersByTimeAsync(200)
  expect(drawn.at(-1)?.turn).toBe(224)
  runner.dispose()
})

test("on a software renderer a short change is drawn once, when it settles", async () => {
  const { runner, drawn } = runnerOn(true)
  await vi.advanceTimersByTimeAsync(1000)
  drawn.length = 0
  await turnEveryFrame(runner, 1, 10)
  expect(drawn).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(300)
  expect(drawn.map(({ turn }) => turn)).toEqual([10])
  runner.dispose()
})

test("on a software renderer it rests as long as a frame took, so the page keeps half the processor", async () => {
  FakeGl.frameMs = 400
  const { runner, drawn } = runnerOn(true)
  runner.setState({ turn: 1, spinning: true })
  await vi.advanceTimersByTimeAsync(4000)
  const apart = drawn.slice(1).map(({ at }, index) => at - drawn[index]!.at)
  expect(apart.length).toBeGreaterThan(2)
  expect(Math.min(...apart)).toBeGreaterThanOrEqual(800)
  runner.dispose()
})

test("on a GPU every change is drawn in the next frame", async () => {
  const { runner, drawn } = runnerOn(false)
  await vi.advanceTimersByTimeAsync(100)
  drawn.length = 0
  await turnEveryFrame(runner, 1, 10)
  await vi.advanceTimersByTimeAsync(16)
  expect(drawn.at(-1)?.turn).toBe(10)
  expect(drawn.length).toBeGreaterThanOrEqual(9)
  runner.dispose()
})
