import { readFileSync } from "node:fs"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

type Input = { type: string; renders?: number; rendersSettled?: number }
type Probe = {
  reset: () => void
  settled: (timeout?: number) => Promise<boolean>
  commitsDuring: (ms: number) => Promise<number>
  take: () => { inputs: Input[] }
}
type Hook = { onCommitFiberRoot: (id: number, root: unknown) => void }

const probe = (): Probe => Reflect.get(globalThis, "__perf")
const hook = (): Hook => Reflect.get(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__")

function Row() {}

function commitOneRender() {
  const fiber = { tag: 0, alternate: null, flags: 1, child: null, sibling: null, type: Row }
  hook().onCommitFiberRoot(1, { current: fiber })
}

beforeAll(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(() => {
      callback(performance.now())
    }, 4),
  )
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => setTimeout(callback, 1))
  new Function(readFileSync(join(import.meta.dirname, "..", "tooling", "perf", "probe.js"), "utf8"))()
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe("the perf probe", () => {
  test("counts the renders a press causes until the page settles, a cascade after its paint included", async () => {
    probe().reset()
    dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))
    commitOneRender()
    const later = setTimeout(commitOneRender, 10)
    expect(await probe().settled()).toBe(false)
    clearTimeout(later)
    const [press] = probe().take().inputs
    expect(press?.rendersSettled).toBe(2)
  })

  test("says when it gave up on a page that keeps committing", async () => {
    probe().reset()
    dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))
    const busy = setInterval(commitOneRender, 2)
    expect(await probe().settled(60)).toBe(true)
    clearInterval(busy)
  })

  test("a render loop slower than the quiet window passes as settled, and the idle second after the last press catches it", async () => {
    probe().reset()
    dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))
    const loop = setInterval(commitOneRender, 100)
    try {
      expect(await probe().settled()).toBe(false)
      expect(await probe().commitsDuring(1000)).toBeGreaterThanOrEqual(5)
    } finally {
      clearInterval(loop)
    }
    expect(await probe().commitsDuring(200)).toBe(0)
  })
})
