import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest"

import { heardTime } from "@/components/ui/dj-booth-drawn"
import { handSeconds, scratchOffset, scratchStyles } from "@/components/ui/dj-booth-gestures"
import { createPlatter } from "@/components/ui/dj-booth-platter"
import { cutGroove, riaa } from "@/components/ui/dj-booth-riaa"
import type { PathPoint, Stylus as Needle } from "@/components/ui/dj-booth-stylus"
import { createTouch } from "@/components/ui/dj-booth-touch"
import { assumeType } from "@/lib/narrow"

describe("a record on its platter", () => {
  test("goes with the platter, stops under a hand while the platter turns on, and slips back to its speed", () => {
    const platter = createPlatter(() => 1)
    platter.place(10, 0)
    expect(platter.at(2)).toBeCloseTo(12, 6)
    const before = platter.platterAt(2)
    platter.hold(() => 12, 2)
    expect(platter.held()).toBe(true)
    expect(platter.at(5)).toBe(12)
    expect(platter.platterAt(5) - before).toBeCloseTo(3, 6)
    platter.free(5, 12, 0)
    expect(platter.held()).toBe(false)
    expect(platter.caught()).toBeCloseTo(5.2, 2)
    expect(platter.at(5.2)).toBeCloseTo(12.1, 3)
    expect(platter.at(7)).toBeCloseTo(13.9, 3)
    platter.settle(7)
    expect(platter.platterAt(8) - before - (platter.at(8) - 12)).toBeCloseTo(3.1, 3)
  })

  test("thrown backwards spins back, slows on the felt and comes up to speed", () => {
    const platter = createPlatter(() => 1)
    platter.place(10, 0)
    platter.hold(() => 11, 1)
    platter.free(1, 11, -4)
    expect(platter.caught()).toBeCloseTo(2, 2)
    expect(platter.at(1.8)).toBeCloseTo(9.4, 3)
    expect(platter.at(2)).toBeGreaterThan(platter.at(1.8))
  })

  test("comes to rest when the motor stops while a hand has it", () => {
    let motor = 1
    const platter = createPlatter(() => motor)
    platter.place(10, 0)
    platter.hold(() => 11, 1)
    platter.settle(1.5)
    motor = 0
    platter.free(2, 11, 1)
    expect(platter.at(4)).toBeCloseTo(11.1, 3)
    expect(platter.at(9)).toBeCloseTo(platter.at(4), 6)
  })

  test("a throw drawn ahead leaves the platter turning until it starts", () => {
    const platter = createPlatter(() => 1)
    platter.place(10, 0)
    const placed = platter.platterAt(0)
    platter.hold((time) => 13 - 5 * (time - 3), 3)
    expect(platter.platterAt(2) - placed).toBeCloseTo(2, 6)
    expect(platter.at(2)).toBeCloseTo(12, 6)
    expect(platter.at(4)).toBeCloseTo(8, 6)
    expect(platter.platterAt(4) - placed).toBeCloseTo(4, 6)
  })

  test("a drawn scratch moves it back and forth and leaves it in time", () => {
    const platter = createPlatter(() => 1)
    platter.place(10, 0)
    for (const style of scratchStyles) {
      const offset = scratchOffset(style, 0.5)
      platter.scratch(1, 2, (time) => offset(time - 1))
      const swings = Array.from(
        { length: 101 },
        (_, step) => platter.shown(1 + step / 100) - platter.at(1 + step / 100),
      )
      expect(Math.min(...swings), style).toBeLessThan(-0.03)
      expect(Math.max(...swings), style).toBeLessThanOrEqual(1e-9)
      expect(swings[0], style).toBeCloseTo(0, 6)
      expect(swings.at(-1), style).toBeCloseTo(0, 6)
      expect(platter.at(3), style).toBeCloseTo(13, 6)
    }
  })
})

const behind = () => -0.1

function deckWithHands() {
  vi.useFakeTimers()
  const started = performance.now()
  const platter = createPlatter(() => 1)
  platter.place(0, 0)
  const takes: { at: number; path: readonly PathPoint[] }[] = []
  const needle = {
    bring: vi.fn(),
    take: vi.fn<Needle["take"]>((take) => {
      takes.push(take)
    }),
    move: vi.fn(),
    letGo: vi.fn(),
    end: vi.fn(),
    dispose: vi.fn(),
  }
  const hush = vi.fn()
  const touch = createTouch({
    now: () => (performance.now() - started) / 1000,
    platter,
    // Spec: jsdom has no AudioBuffer; a hand only reads how long the record is.
    record: () => assumeType<AudioBuffer>({ duration: 300 }),
    stylus: () => needle,
    play: vi.fn(),
    hush,
  })
  return { touch, takes, needle, hush, platter }
}

describe("an agent's hands on a record", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test("keep every scratch asked for ahead, in time order", () => {
    const { touch, takes, needle } = deckWithHands()
    expect(touch.scratch(8, 1, behind)).toBe(true)
    expect(touch.scratch(2, 1, behind)).toBe(true)
    expect(touch.scratch(5, 0.5, behind)).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(takes.map(({ at }) => at)).toEqual([2, 5, 8])
    expect(needle.end.mock.calls).toEqual([[3], [5.5], [9]])
  })

  test("play scratches that follow each other, and the throw after them, as one move", () => {
    const { touch, takes, needle, hush, platter } = deckWithHands()
    touch.scratch(2, 1, behind)
    touch.scratch(3, 1, () => -0.2)
    touch.throwBack(4.2)
    vi.advanceTimersByTime(4100)
    expect(takes).toHaveLength(1)
    const { path } = takes[0]!
    const where = (time: number) => path.findLast(([at]) => at <= time)![1] - time
    expect(where(2.5)).toBeCloseTo(-0.1, 1)
    expect(where(3.5)).toBeCloseTo(-0.2, 1)
    expect(where(4.1)).toBeCloseTo(0, 1)
    expect(path.at(-1)![0]).toBeCloseTo(4.3, 2)
    expect(needle.letGo).toHaveBeenCalledOnce()
    expect(needle.end).not.toHaveBeenCalled()
    expect(hush).toHaveBeenCalledWith(2)
    expect(platter.at(4.6)).toBeLessThan(3)
  })

  test("ease into a scratch that starts late, and leave out one that is over", () => {
    const { touch, takes } = deckWithHands()
    vi.advanceTimersByTime(3000)
    touch.scratch(2.5, 1, behind)
    vi.advanceTimersByTime(10)
    expect(takes).toHaveLength(1)
    const { path } = takes[0]!
    const steps = path.slice(1).map(([time, position], step) => (position - path[step]![1]) / (time - path[step]![0]))
    expect(Math.min(...steps)).toBeGreaterThan(-2)
    expect(path.at(-1)![0]).toBeCloseTo(3.5, 6)
    touch.scratch(1, 0.5, behind)
    vi.advanceTimersByTime(5000)
    expect(takes).toHaveLength(1)
  })

  test("have a record while a gesture lasts, and give it up to a person's", () => {
    const { touch, takes } = deckWithHands()
    touch.scratch(2, 1, behind)
    expect(touch.busy(1, 2)).toBe(false)
    expect(touch.busy(2.5, 4)).toBe(true)
    expect(touch.busy(3, 4)).toBe(false)
    touch.grab(performance.now())
    expect(touch.busy(2, 3)).toBe(false)
    vi.advanceTimersByTime(5000)
    expect(takes).toHaveLength(1)
  })
})

test("a browser's wild output timestamp never moves the booth past what has been rendered", () => {
  expect(heardTime({ contextTime: 9.9, performanceTime: 1000 }, 10, 1020)).toBeCloseTo(9.92, 6)
  expect(heardTime({ contextTime: 480, performanceTime: 0 }, 480, 480_000)).toBe(480)
  expect(heardTime({ contextTime: 0, performanceTime: 0 }, 480, 1000)).toBe(479)
  expect(heardTime({}, 10, 1020)).toBe(10)
})

test("a hand crosses a fader in under a tenth of a second and takes longer over a knob", () => {
  expect(handSeconds("crossfader", 1)).toBeCloseTo(0.09, 6)
  expect(handSeconds("a.fader", -0.5)).toBeCloseTo(0.06, 6)
  expect(handSeconds("a.filter", 0.5)).toBeGreaterThan(handSeconds("a.fader", 1))
})

type Voice = Float32Array
type Message = { type: string }
type Processor = {
  port: { send: (message: Message) => void; posted: Record<string, unknown>[] }
  process: (inputs: Voice[][], outputs: Voice[][], parameters: Record<string, Voice>) => boolean
}

const sampleRate = 48_000
const chunkFrames = 24_000
const guardFrames = 4
const curve = riaa(sampleRate)
let Stylus: new (options: unknown) => Processor

class FakePort {
  posted: unknown[] = []
  send: (message: Message) => void = () => {}
  addEventListener(_type: string, listener: (event: { data: Message }) => void) {
    this.send = (message) => {
      listener({ data: message })
    }
  }
  start() {}
  postMessage(message: unknown) {
    this.posted.push(message)
  }
}

const loudest = (heard: readonly number[]) => Math.max(...heard.map(Math.abs))
const cycles = (heard: readonly number[]) =>
  heard.filter((sample, index) => index > 0 && heard[index - 1]! < 0 && sample >= 0).length

describe("the needle under a hand", () => {
  beforeAll(async () => {
    vi.stubGlobal("sampleRate", sampleRate)
    vi.stubGlobal("currentTime", 0)
    vi.stubGlobal(
      "AudioWorkletProcessor",
      class {
        port = new FakePort()
      },
    )
    vi.stubGlobal("registerProcessor", (_name: string, processor: typeof Stylus) => {
      Stylus = processor
    })
    // @ts-expect-error -- the browser loads this file as a worklet, so it exports nothing
    await import("@/components/ui/dj-booth-stylus-worklet.js")
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  const recording = Float32Array.from({ length: sampleRate * 3 }, (_, frame) =>
    Math.sin((2 * Math.PI * 441 * frame) / sampleRate),
  )

  function needle(speed: number, path: [number, number][], lead = 1) {
    vi.stubGlobal("currentTime", 0)
    const processor = new Stylus({
      processorOptions: { chunkFrames, guardFrames, grip: 5, playback: curve.playback },
    })
    processor.port.send({
      type: "begin",
      fresh: true,
      at: 0,
      position: 1,
      speed,
      lead,
      rate: sampleRate,
      path,
    } as Message)
    for (let index = 0; index < 6; index += 1) {
      const cut = cutGroove(recording, index * chunkFrames - guardFrames, chunkFrames + guardFrames * 2, curve.cutting)
      processor.port.send({ type: "chunk", index, channels: [cut] } as Message)
    }
    let frame = 0
    return {
      processor,
      play(seconds: number) {
        const heard: number[] = []
        for (const end = frame + seconds * sampleRate; frame < end; frame += 128) {
          vi.stubGlobal("currentTime", frame / sampleRate)
          const block = [new Float32Array(128), new Float32Array(128)]
          processor.process([], [block], { rate: Float32Array.of(1) })
          heard.push(...block[0]!)
        }
        return heard
      },
    }
  }

  test("at its own speed it's the recording, to the sample", () => {
    const heard = needle(1, [
      [0, 1],
      [1, 2],
    ]).play(0.5)
    const apart = heard.map((sample, frame) => Math.abs(sample - recording[sampleRate + frame]!))
    expect(Math.max(...apart)).toBeLessThan(0.001)
  })

  test("held still it's silent; pulled back at half speed it plays an octave down", () => {
    const held = needle(1, [
      [0, 1],
      [0.03, 1.015],
    ])
    held.play(0.2)
    expect(loudest(held.play(0.2))).toBeLessThan(0.002)

    const back = needle(-0.5, [
      [0, 1],
      [1, 0.5],
    ]).play(0.5)
    expect(cycles(back)).toBeGreaterThan(105)
    expect(cycles(back)).toBeLessThan(115)
    expect(loudest(back)).toBeLessThan(0.9)
  })

  test("follows the finger, and says where it was let go before the felt brings it up to speed", () => {
    const { processor, play } = needle(0, [[0, 1]], 0)
    play(0.05)
    processor.port.send({
      type: "hand",
      path: [
        [0.01, 1.01],
        [0.02, 1.02],
      ],
    } as Message)
    play(0.1)
    processor.port.send({ type: "letGo", id: 7 } as Message)
    play(0.05)
    expect(processor.port.posted).toHaveLength(1)
    const [freed] = processor.port.posted
    expect(freed).toMatchObject({ type: "free", id: 7 })
    expect(freed?.["position"]).toBeCloseTo(1.02, 2)
    expect(freed?.["speed"]).toBeCloseTo(0, 1)
    play(0.2)
    expect(cycles(play(0.2))).toBeGreaterThan(86)
  })
})

test("a lathe's curve undoes a phono stage's", () => {
  const { playback, cutting } = riaa(44_100)
  const cut = cutGroove(Float32Array.of(0, 1, 0, 0, -0.5, 0, 0, 0), 0, 8, cutting)
  const [b0, b1, b2, a1, a2] = playback
  let one = 0
  let two = 0
  const played = [...cut].map((sample) => {
    const heard = b0 * sample + one
    one = b1 * sample - a1 * heard + two
    two = b2 * sample - a2 * heard
    return heard
  })
  expect(played[1]).toBeCloseTo(1, 4)
  expect(played[2]).toBeCloseTo(0, 4)
  expect(played[4]).toBeCloseTo(-0.5, 4)
})
