import type { PointerEvent } from "react"
import { describe, expect, test, vi } from "vitest"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { createHands } from "@/components/ui/dj-booth-hands"
import { onRecord, onRim, projector, turned } from "@/components/ui/dj-booth-pointer"
import { controlPoint, recordSpeed, shotFor, type DeckId } from "@/components/ui/dj-booth-view"

const box = { width: 1200, height: 675 }
const shot = shotFor({ kind: "dj" }, box.width / box.height)
const project = projector(shot, box)
const spindle = controlPoint("a.platter")
const screenAt = (degrees: number, radius: number) =>
  project({
    ...spindle,
    x: spindle.x + radius * Math.cos((degrees * Math.PI) / 180),
    z: spindle.z + radius * Math.sin((degrees * Math.PI) / 180),
  })!

test("a point of the stage lands on the record where the camera sees it", () => {
  const point = onRecord(shot, box, "a", screenAt(0, 9))!
  expect(point.x).toBeCloseTo(9, 6)
  expect(point.z).toBeCloseTo(0, 6)
  expect(onRim(point)).toBe(false)
  expect(onRim(onRecord(shot, box, "a", screenAt(70, 14.8))!)).toBe(true)
  expect(turned(point, onRecord(shot, box, "a", screenAt(30, 11))!)).toBeCloseTo(Math.PI / 6, 6)
  expect(Math.abs(turned({ x: 0.1, z: 0 }, { x: -0.1, z: 0.05 }))).toBeLessThan(0.02)
})

function booth({ byHand = true } = {}) {
  const held: Record<DeckId, boolean> = { a: false, b: false }
  const calls = {
    grab: vi.fn((deck: DeckId) => (held[deck] = byHand)),
    drop: vi.fn(),
    drag: vi.fn(),
    letGo: vi.fn((deck: DeckId) => {
      held[deck] = false
    }),
    nudge: vi.fn(),
  }
  const engine = {
    ...calls,
    read: () => 0,
    deck: (deck: DeckId) => ({ track: {}, needleDown: false, held: held[deck] }),
  } as unknown as DjEngine
  const hold = vi.fn()
  const hands = createHands({ engine: () => engine, shot: () => shot, disabled: () => false, hold, aim: vi.fn() })
  const stage = document.createElement("div")
  stage.getBoundingClientRect = () => new DOMRect(0, 0, box.width, box.height)
  stage.setPointerCapture = vi.fn()
  const event = (at: { x: number; y: number }, timeStamp: number, pointerId = 1) =>
    ({
      currentTarget: stage,
      nativeEvent: { clientX: at.x, clientY: at.y, timeStamp },
      clientX: at.x,
      clientY: at.y,
      timeStamp,
      pointerId,
      pointerType: "touch",
      button: 0,
      preventDefault: vi.fn(),
    }) as unknown as PointerEvent<HTMLElement>
  return { hands, calls, hold, event }
}

describe("a finger on a record", () => {
  test("holds it, needle down, drags it by the angle it goes round, and lets it go", () => {
    const { hands, calls, hold, event } = booth()
    hands.onPointerDown(event(screenAt(0, 9), 100))
    expect(calls.grab).toHaveBeenCalledWith("a", 100)
    expect(calls.drop).toHaveBeenCalledWith("a")
    expect(hold).not.toHaveBeenCalledWith("a.platter", true)
    hands.onPointerMove(event(screenAt(-45, 9), 116))
    const [deck, steps] = calls.drag.mock.calls[0] as unknown as [DeckId, { by: number; stamp: number }[]]
    expect(deck).toBe("a")
    expect(steps).toHaveLength(1)
    expect(steps[0]?.by).toBeCloseTo(-Math.PI / 4 / recordSpeed, 6)
    expect(steps[0]?.stamp).toBe(116)
    hands.onPointerUp(event(screenAt(-45, 9), 130))
    expect(calls.letGo).toHaveBeenCalledWith("a", 130)
    expect(calls.nudge).not.toHaveBeenCalled()
  })

  test("a second finger keeps holding it when the first lifts", () => {
    const { hands, calls, event } = booth()
    hands.onPointerDown(event(screenAt(0, 9), 100, 1))
    hands.onPointerDown(event(screenAt(180, 9), 105, 2))
    expect(calls.grab).toHaveBeenCalledTimes(1)
    hands.onPointerUp(event(screenAt(0, 9), 120, 1))
    expect(calls.letGo).not.toHaveBeenCalled()
    hands.onPointerCancel(event(screenAt(180, 9), 140, 2))
    expect(calls.letGo).toHaveBeenCalledTimes(1)
  })

  test("on its rim only pushes it, and so does one where the browser can't play a record by hand", () => {
    for (const [options, radius] of [
      [{}, 14.8],
      [{ byHand: false }, 9],
    ] as const) {
      const { hands, calls, event } = booth(options)
      hands.onPointerDown(event(screenAt(60, radius), 100))
      hands.onPointerMove(event(screenAt(66, radius), 116))
      expect(calls.drag).not.toHaveBeenCalled()
      expect(calls.nudge).toHaveBeenCalledWith("a", expect.any(Number), expect.any(Number))
      expect(calls.nudge.mock.calls[0]?.[1]).toBeGreaterThan(0)
      hands.onPointerUp(event(screenAt(66, radius), 130))
      expect(calls.letGo).not.toHaveBeenCalled()
    }
  })
})
