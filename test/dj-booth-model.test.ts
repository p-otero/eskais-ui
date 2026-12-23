import { expect, test } from "vitest"

import {
  bandGain,
  crossfaderGains,
  faderGain,
  filterCutoffs,
  meterLevel,
  outputGain,
  pitchRate,
  trimGain,
} from "@/components/ui/dj-booth-curves"
import {
  arrival,
  lane,
  laneEnd,
  moveLane,
  settleLane,
  shortestMove,
  travelled,
  valueAt,
} from "@/components/ui/dj-booth-lanes"
import { armAtRest, createCameraRig, stepArm, stepFade } from "@/components/ui/dj-booth-motion"
import { armYaw, controlPoint, knobTurn, restingBooth, shotFor, ShotKind } from "@/components/ui/dj-booth-view"

test("a lane eases from where it is to the new value and holds there", () => {
  const moved = moveLane(lane(0), 1, 10, 4)
  expect(valueAt(moved, 9)).toBe(0)
  expect(valueAt(moved, 12)).toBeCloseTo(0.5)
  expect(valueAt(moved, 11)).toBeLessThan(0.25)
  expect(valueAt(moved, 20)).toBe(1)
  expect(laneEnd(moved)).toBe(14)
})

test("a move taking over another starts where the first one is and drops what was still to come", () => {
  const first = moveLane(lane(0), 1, 0, 10)
  const later = moveLane(first, 0.8, 20, 2)
  const takeover = moveLane(later, 0, 5, 1)
  expect(valueAt(takeover, 5)).toBeCloseTo(0.5)
  expect(valueAt(takeover, 6)).toBe(0)
  expect(valueAt(takeover, 30)).toBe(0)
})

test("a move cut short keeps its shape up to the cut, and its end is the cut", () => {
  const first = moveLane(lane(0), 1, 0, 10)
  const takeover = moveLane(first, 0.2, 6, 2)
  expect(valueAt(takeover, 3)).toBeCloseTo(valueAt(first, 3))
  expect(valueAt(takeover, 5.9)).toBeCloseTo(valueAt(first, 5.9))
  expect(laneEnd(settleLane(takeover, 7))).toBe(8)
  expect(settleLane(moveLane(first, 0.5, 4, 0), 4.5).base).toBe(0.5)
})

test("the shortest move still to end sets how finely a lane is drawn", () => {
  const lanes = moveLane(moveLane(lane(0), 1, 0, 4), 0, 5, 0.015)
  expect(shortestMove(lanes, 1)).toBeCloseTo(0.015)
  expect(shortestMove(lanes, 6)).toBe(Number.POSITIVE_INFINITY)
})

test("settling a lane keeps its value and forgets the moves that ended", () => {
  const settled = settleLane(moveLane(moveLane(lane(0.2), 0.6, 0, 1), 0.9, 5, 1), 3)
  expect(settled.base).toBe(0.6)
  expect(settled.ramps).toHaveLength(1)
  expect(valueAt(settled, 10)).toBe(0.9)
})

test("a record travels by the area under its rate, and arrives when that area reaches the target", () => {
  expect(travelled(() => 1, 0, 10)).toBeCloseTo(10)
  expect(travelled(() => 1.08, 0, 10)).toBeCloseTo(10.8)
  const motor = moveLane(lane(0), 1, 0, 0.35)
  const rate = (time: number) => valueAt(motor, time)
  expect(travelled(rate, 0, 0.35)).toBeCloseTo(0.175, 3)
  expect(travelled(rate, 0, 10)).toBeCloseTo(9.825, 3)
  expect(arrival(rate, 0, 0, 9.825)).toBeCloseTo(10, 2)
  expect(arrival(() => 0, 0, 0, 1, 5)).toBeNull()
})

test("an EQ band is silent at the bottom, unity centred and +6 dB at the top", () => {
  expect(bandGain(0)).toBe(0)
  expect(bandGain(0.5)).toBe(1)
  expect(20 * Math.log10(bandGain(1))).toBeCloseTo(6)
  expect(20 * Math.log10(trimGain(0))).toBeCloseTo(-12)
})

test("the filter is open centred and closes a low-pass left and raises a high-pass right", () => {
  expect(filterCutoffs(0.5)).toEqual({ lowPass: 24000, highPass: 0 })
  expect(filterCutoffs(0).lowPass).toBeCloseTo(60)
  expect(filterCutoffs(1).highPass).toBeCloseTo(9000)
  expect(filterCutoffs(0.3).lowPass).toBeLessThan(20000)
  expect(filterCutoffs(0.3).highPass).toBe(0)
})

test("faders, the crossfader and the outputs follow their curves", () => {
  expect(faderGain(0)).toBe(0)
  expect(faderGain(1)).toBe(1)
  expect(faderGain(0.5)).toBe(0.25)
  expect(faderGain(0.3, "sharp")).toBeCloseTo(1)
  const [left, right] = crossfaderGains(0.5)
  expect(left ** 2 + right ** 2).toBeCloseTo(1)
  expect(crossfaderGains(0)).toEqual([1, 0])
  expect(crossfaderGains(0.5, "cut")).toEqual([1, 1])
  expect(outputGain(0.7)).toBe(1)
  expect(outputGain(0)).toBe(0)
  expect(pitchRate(1, 0.08)).toBeCloseTo(1.08)
  expect(pitchRate(-1, 0.16)).toBeCloseTo(0.84)
  expect(meterLevel(1)).toBe(1)
  expect(meterLevel(0)).toBe(0)
})

test("knobs turn 300° with the value, centred straight up", () => {
  expect(knobTurn(0.5)).toBe(0)
  expect(knobTurn(1) - knobTurn(0)).toBeCloseTo((300 * Math.PI) / 180)
})

test("the tonearm swings further in as the stylus nears the label", () => {
  const outer = armYaw(0)
  const inner = armYaw(1)
  expect(Math.abs(inner - armYaw(null))).toBeGreaterThan(Math.abs(outer - armYaw(null)))
})

test("a tonearm lifts, swings and lowers for a long move, and follows a groove at once", () => {
  let pose = { yaw: 0, lift: 0 }
  pose = stepArm(pose, 1, 0.1)
  expect(pose.yaw).toBe(0)
  expect(pose.lift).toBeGreaterThan(0)
  for (let step = 0; step < 40; step++) pose = stepArm(pose, 1, 0.05)
  expect(armAtRest(pose, 1)).toBe(true)
  expect(stepArm(pose, 1.01, 0.016).yaw).toBe(1.01)
  expect(stepFade(0, true, 0.1)).toBeCloseTo(0.5)
  expect(stepFade(1, false, 1)).toBe(0)
})

test("a close-up frames every control it names and the camera eases onto it", () => {
  const one = shotFor({ kind: ShotKind.closeUp, controls: ["a.low"] }, 16 / 9)
  const both = shotFor({ kind: ShotKind.closeUp, controls: ["a.low", "b.low"] }, 16 / 9)
  expect(one.target.x).toBe(controlPoint("a.low").x)
  expect(both.target.x).toBeCloseTo(0)
  const rig = createCameraRig(shotFor({ kind: "dj" }, 16 / 9))
  const moved = rig.step(one, 0.1, true)
  expect(moved.target.x).toBeLessThan(0)
  expect(moved.target.x).toBeGreaterThan(one.target.x)
  expect(rig.settled()).toBe(false)
  expect(rig.step(one, 0.1, false)).toEqual(one)
  expect(rig.settled()).toBe(true)
})

test("a booth at rest has both arms up and every fader down", () => {
  expect(restingBooth.decks.a.groove).toBeNull()
  expect(restingBooth.channels.b.fader).toBe(0)
})
