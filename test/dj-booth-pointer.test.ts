import { expect, test } from "vitest"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { capPoint, faderDrag, knobDrag, projector, reach } from "@/components/ui/dj-booth-pointer"
import { controlPoint, shotFor } from "@/components/ui/dj-booth-view"

const box = { width: 1200, height: 675 }
const shot = shotFor({ kind: "dj" }, box.width / box.height)
const project = projector(shot, box)

const values: Record<string, number> = { crossfader: 0.5, "a.fader": 0.2, "b.fader": 0.9 }
const engine = { read: (name: string) => values[name] ?? 0 } as unknown as DjEngine

test("the camera's target lands in the middle of the stage", () => {
  const middle = project(shot.target)!
  expect(middle.x).toBeCloseTo(box.width / 2, 3)
  expect(middle.y).toBeCloseTo(box.height / 2, 3)
})

const at = (point: ReturnType<typeof controlPoint>) => project(point)!

test("a finger takes the control under it, a fader by its cap", () => {
  expect(reach(engine, shot, box, at(capPoint("crossfader", 0.5)))).toMatchObject({
    control: "crossfader",
    grip: "fader",
  })
  expect(reach(engine, shot, box, at(capPoint("b.fader", 0.9)))).toMatchObject({ control: "b.fader" })
  expect(reach(engine, shot, box, at(controlPoint("a.low")))).toMatchObject({ control: "a.low", grip: "knob" })
  expect(reach(engine, shot, box, at(controlPoint("b.kill.mid")))).toMatchObject({
    control: "b.kill.mid",
    grip: "press",
  })
  const platter = at(controlPoint("a.platter"))
  expect(reach(engine, shot, box, { x: platter.x + 60, y: platter.y })).toMatchObject({ control: "a.platter" })
  expect(reach(engine, shot, box, { x: 2, y: 2 })).toBeNull()
})

test("a fader follows the finger along its slot, and a knob turns with a drag up", () => {
  const drag = faderDrag("crossfader", 0.5, project)
  const end = project(capPoint("crossfader", 0.8))!
  const start = project(capPoint("crossfader", 0.5))!
  expect(drag({ x: end.x - start.x, y: end.y - start.y })).toBeCloseTo(0.8, 2)
  expect(drag({ x: 5000, y: 0 })).toBe(1)
  expect(faderDrag("a.pitch", 0, project)({ x: 0, y: -5000 })).toBe(-1)
  expect(knobDrag(0.5)({ x: 0, y: -110 })).toBeCloseTo(1, 5)
})
