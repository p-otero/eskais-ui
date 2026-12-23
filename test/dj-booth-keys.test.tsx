import type { KeyboardEvent } from "react"
import { describe, expect, test, vi } from "vitest"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { createKeys, djBoothKeys } from "@/components/ui/dj-booth-keys"
import { MasterControl } from "@/components/ui/dj-booth-view"

function fakeEngine() {
  const values = new Map<string, number>([["crossfader", 0.5]])
  const engine = {
    now: () => 0,
    read: (name: string) => values.get(name) ?? 0,
    move: vi.fn((name: string, value: number) => {
      values.set(name, value)
    }),
    nudge: vi.fn(),
    start: vi.fn(() => {
      values.set("a.motor", 1)
    }),
    stop: vi.fn(),
    drop: vi.fn(),
    cue: vi.fn(),
    deck: () => ({ track: {}, needleDown: false }),
  }
  return { engine: engine as unknown as DjEngine, calls: engine }
}

const key = (code: string, init: { repeat?: boolean; ctrlKey?: boolean; target?: EventTarget } = {}) => {
  const event = {
    code,
    repeat: init.repeat ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: false,
    altKey: false,
    target: init.target ?? document.body,
    preventDefault: vi.fn(),
  }
  return event as unknown as KeyboardEvent<HTMLElement> & { preventDefault: ReturnType<typeof vi.fn> }
}

const deckOf = (move: (typeof djBoothKeys)[number]["move"]) =>
  "deck" in move ? move.deck : move.control === MasterControl.crossfader ? null : move.control[0]

describe("the booth's keyboard", () => {
  test("every key is on one move, deck A under the left hand and B under the right", () => {
    const codes = djBoothKeys.map((binding) => binding.code)
    expect(new Set(codes).size).toBe(codes.length)
    const left = new Set(["KeyQ", "KeyW", "KeyE", "KeyA", "KeyS", "KeyD", "KeyZ", "KeyX"])
    const misplaced = djBoothKeys.filter(({ code, move }) => {
      const deck = deckOf(move)
      return deck !== null && left.has(code) !== (deck === "a")
    })
    expect(misplaced).toEqual([])
  })

  test("Q starts deck A, E raises its fader, H moves the crossfader toward B, and a held S keeps pushing", () => {
    const { engine, calls } = fakeEngine()
    const aim = vi.fn()
    const keys = createKeys({ engine: () => engine, disabled: () => false, aim })

    keys.onKeyDown(key("KeyQ"))
    expect(calls.drop).toHaveBeenCalledWith("a")
    expect(calls.start).toHaveBeenCalledWith("a")

    keys.onKeyDown(key("KeyE"))
    keys.onKeyDown(key("KeyE", { repeat: true }))
    expect(calls.read("a.fader")).toBeCloseTo(0.2)
    expect(aim).toHaveBeenLastCalledWith("a.fader", expect.closeTo(0.2), engine)

    keys.onKeyDown(key("KeyH"))
    expect(calls.read("crossfader")).toBeCloseTo(0.6)

    keys.onKeyDown(key("KeyS"))
    keys.onKeyDown(key("KeyS", { repeat: true }))
    expect(calls.nudge).toHaveBeenCalledTimes(2)
    expect(calls.nudge.mock.calls[0]?.[1]).toBeGreaterThan(0)
  })

  test("a held play key toggles once, and the ends of a fader hold", () => {
    const { engine, calls } = fakeEngine()
    const keys = createKeys({ engine: () => engine, disabled: () => false, aim: vi.fn() })
    keys.onKeyDown(key("KeyQ"))
    keys.onKeyDown(key("KeyQ", { repeat: true }))
    expect(calls.start).toHaveBeenCalledTimes(1)
    expect(calls.stop).not.toHaveBeenCalled()

    keys.onKeyDown(key("KeyD"))
    expect(calls.read("a.fader")).toBe(0)
  })

  test("keys type as usual in a text field, with a modifier and while disabled", () => {
    const { engine, calls } = fakeEngine()
    const input = document.createElement("input")
    let disabled = false
    const keys = createKeys({ engine: () => engine, disabled: () => disabled, aim: vi.fn() })

    const typed = key("KeyQ", { target: input })
    keys.onKeyDown(typed)
    keys.onKeyDown(key("KeyQ", { ctrlKey: true }))
    disabled = true
    keys.onKeyDown(key("KeyQ"))

    expect(typed.preventDefault).not.toHaveBeenCalled()
    expect(calls.start).not.toHaveBeenCalled()
  })
})
