import { expect, test } from "vitest"

import { leanedShot, leanSettled, leanToward, upright } from "@/components/ui/dj-booth-lean"
import { createPace, thriftyRatio } from "@/components/ui/dj-booth-pace"
import { shotFor } from "@/components/ui/dj-booth-view"

const shot = shotFor({ kind: "dj" }, 16 / 9)

test("the camera leans to the mouse's side and rises as it goes up, without going past", () => {
  const lean = leanToward(upright, { x: 1, y: -1 }, 1000)
  const at = (now: number) => leanedShot(shot, lean, now, false).position
  expect(at(1000)).toEqual(shot.position)
  const path = [1100, 1300, 1600, 2400, 9000].map((now) => at(now).x)
  expect(path).toEqual(path.toSorted((a, b) => a - b))
  expect(at(9000).x).toBeGreaterThan(shot.position.x + 4)
  expect(at(9000).y).toBeGreaterThan(shot.position.y + 2)
  expect(leanSettled(lean, 1200)).toBe(false)
  expect(leanSettled(lean, 9000)).toBe(true)
})

test("a lean that turns halfway goes on from where it was, at the speed it had", () => {
  const first = leanToward(upright, { x: 1, y: 0 }, 0)
  const second = leanToward(first, { x: -1, y: 0 }, 200)
  const x = (lean: typeof first, now: number) => leanedShot(shot, lean, now, false).position.x
  expect(x(second, 200)).toBeCloseTo(x(first, 200), 6)
  expect(x(second, 201) - x(second, 200)).toBeCloseTo(x(first, 201) - x(first, 200), 2)
  expect(x(second, 9000)).toBeLessThan(shot.position.x)
})

test("the camera breathes only while a record plays, by less than a control's width", () => {
  const still = leanedShot(shot, upright, 5000, false)
  expect(still.position).toEqual(shot.position)
  for (let now = 0; now < 20_000; now += 250) {
    const { position } = leanedShot(shot, upright, now, true)
    expect(Math.hypot(position.x - shot.position.x, position.y - shot.position.y)).toBeLessThan(1.5)
  }
})

function drawFrames(pace: ReturnType<typeof createPace>, count: number, gapOf: () => number, following = true) {
  let now = 0
  for (let index = 0; index < count; index++) {
    now += gapOf()
    pace.frame(now, following)
  }
}

test("a fast GPU draws everything", () => {
  const pace = createPace()
  drawFrames(pace, 200, () => 8)
  expect(pace.thrift()).toBe(0)
})

test("a slow GPU leaves out more until it keeps up, then stays there", () => {
  const pace = createPace()
  drawFrames(pace, 400, () => 52 - pace.thrift() * 14)
  expect(pace.thrift()).toBe(2)
  expect(thriftyRatio(2, 2)).toBeLessThan(thriftyRatio(0, 2))
})

test("a display that never shows more than 30 frames a second gets everything back", () => {
  const pace = createPace()
  drawFrames(pace, 400, () => 33)
  expect(pace.thrift()).toBe(0)
})

test("a pause isn't a slow frame", () => {
  const pace = createPace()
  drawFrames(pace, 200, () => 900)
  expect(pace.thrift()).toBe(0)
})

test("frames drawn now and then, as the booth changes, say nothing about the GPU", () => {
  const pace = createPace()
  drawFrames(pace, 200, () => 60, false)
  expect(pace.thrift()).toBe(0)
  expect(pace.reading()).toBe(true)
})
