import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createBoothStage } from "@/components/ui/dj-booth-stage"
import { restingBooth, type BoothView } from "@/components/ui/dj-booth-view"

const stage = vi.hoisted(() => ({ refresh: vi.fn() }))

vi.mock("@/lib/three-stage", () => ({
  supportsThreeStage: () => true,
  createThreeStage: () => ({
    refresh: stage.refresh,
    asset: () => {},
    view: () => ({ inView: true, reducedMotion: false }),
    dispose: () => {},
  }),
}))
vi.mock("@/components/ui/dj-booth-prints", () => ({
  drawDeckPrint: () => null,
  drawFaceplate: () => null,
  drawLabel: () => null,
  drawRecordGrooves: () => null,
  whenFontsLoad: () => {},
}))

/** The booth as the page reads it at `at`, with deck A's record and platter at these speeds. */
const readAt = (at: number, record = 0, platter = record): BoothView => ({
  ...restingBooth,
  decks: {
    a: { ...restingBooth.decks.a, at, speed: record, platter: { turn: 0, speed: platter } },
    b: { ...restingBooth.decks.b, at },
  },
})

const created = () =>
  createBoothStage(document.createElement("div"), restingBooth, { room: "none", marks: false }, () => {})

beforeEach(() => {
  stage.refresh.mockClear()
})

afterEach(() => {
  document.body.replaceChildren()
})

test("a booth at rest, read every frame, is handed to the scene once", () => {
  const booth = created()
  for (let at = 0; at < 1000; at += 16) booth.update(readAt(at))
  expect(stage.refresh).toHaveBeenCalledTimes(1)
  booth.update({ ...readAt(1000), crossfader: 0.7 })
  booth.update({ ...readAt(1016), crossfader: 0.7 })
  expect(stage.refresh).toHaveBeenCalledTimes(2)
  booth.dispose()
})

test("a turning record goes to the scene every frame, also held still over its platter, and once more as it stops", () => {
  const booth = created()
  booth.update(readAt(0))
  booth.update(readAt(16, 3.5))
  booth.update(readAt(32, 3.5))
  booth.update(readAt(48, 0, 3.5))
  booth.update(readAt(64, 0, 3.5))
  expect(stage.refresh).toHaveBeenCalledTimes(5)
  booth.update(readAt(80))
  booth.update(readAt(96))
  expect(stage.refresh).toHaveBeenCalledTimes(6)
  booth.dispose()
})
