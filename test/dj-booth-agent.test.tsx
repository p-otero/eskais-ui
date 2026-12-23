import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { createParts } from "@ui-sdk/react/primitive"
import { afterEach, expect, test, vi } from "vitest"

import type { DjEngine, MovingControl, Track } from "@/components/ui/dj-booth-engine"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import { djBooth, type BoothAction } from "@/components/ui/dj-booth-primitive"
import type { DeckId } from "@/components/ui/dj-booth-view"

import { useBoothMix } from "../apps/showcase/src/instruments/use-booth-mix"

const { Root } = createParts(djBooth, { root: "div" })

afterEach(cleanup)

vi.mock("@/components/ui/use-dj-crate", () => ({ useDjCrate: () => demoCrate }))

const agent = createAgent()

const record = (title: string, bpm: number): Track => ({
  id: title.toLowerCase(),
  title,
  bpm,
  firstBeat: 0,
  buffer: { duration: 240 } as AudioBuffer,
})
const crate = [record("Low Tide", 124), record("Night Bus", 126)]
const demoCrate = [record("Loop 01", 126), record("Loop 02", 124)]

function fakeEngine(state: AudioContextState = "running", tempo: (time: number) => number = () => 124) {
  const now = 10
  const values = new Map<string, number>([["crossfader", 0.5]])
  const decks: Record<DeckId, { track: Track | null; needleDown: boolean; held: boolean }> = {
    a: { track: null, needleDown: false, held: false },
    b: { track: null, needleDown: false, held: false },
  }
  const beatOf = (deck: DeckId, time = now) => {
    if ((values.get(`${deck}.motor`) ?? 0) < 0.5) return null
    return { bpm: tempo(time), beat: 100, bar: 26, beatInBar: 1, phrase: 2, barInPhrase: 10 }
  }
  const engine = {
    context: { state },
    now: () => now,
    read: (name: string) => values.get(name) ?? 0,
    deck: (deck: DeckId) => decks[deck],
    beat: beatOf,
    timeOfBeat: (deck: DeckId, beat: number) => (beatOf(deck) ? now + (beat - 100) * (60 / 124) : null),
    offset: () => 0,
    position: () => 0,
    load: vi.fn((deck: DeckId, track: Track) => {
      decks[deck].track = track
    }),
    releaseAt: vi.fn(),
    move: vi.fn((control: MovingControl, value: number) => {
      values.set(control, value)
    }),
    stop: vi.fn(),
    lift: vi.fn(),
    nudge: vi.fn(),
    scratching: vi.fn(() => false),
    scratch: vi.fn(() => true),
    throwBack: vi.fn(() => true),
    kill: vi.fn(),
    cue: vi.fn(),
    resume: vi.fn(),
    listen: vi.fn(() => ({ peak: -6, low: -12, mid: -15, high: -24, limiting: 0 })),
  }
  const play = (deck: DeckId, fader = 1) => {
    decks[deck].needleDown = true
    values.set(`${deck}.motor`, 1)
    values.set(`${deck}.fader`, fader)
  }
  return { engine: engine as unknown as DjEngine, calls: engine, play }
}

async function step(action: string, ...args: unknown[]) {
  return agent.act({ steps: [{ ref: "Booth", action, args }] })
}

async function fails(message: string, action: string, ...args: unknown[]) {
  const result = await step(action, ...args)
  expect(result.ok, action).toBe(false)
  expect(result.error?.message).toContain(message)
}

function mount(engine: DjEngine | null, onAction?: (action: BoothAction) => void) {
  render(<Root aria-label="Booth" engine={engine} crate={crate} {...(onAction ? { onAction } : {})} />)
}

const boothValue = () => {
  const entry = agent.snapshot().find((each) => each.label === "Booth")
  return entry?.value
}

test("an agent sees the booth's moves and its decks", async () => {
  const { engine } = fakeEngine()
  mount(engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  const entry = agent.snapshot().find((each) => each.label === "Booth")!
  expect(entry.actions).toEqual(
    expect.arrayContaining(["load", "start", "stop", "setPitch", "nudge", "move", "kill", "cue"]),
  )
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  expect(boothValue()).toMatchObject({
    powered: true,
    A: { record: "Low Tide", bpm: 124 },
    crate: [
      { title: "Low Tide", bpm: 124, key: null, map: null },
      { title: "Night Bus", bpm: 126, key: null, map: null },
    ],
  })
})

test("each move reports what it does and touches its controls", async () => {
  const { engine, calls } = fakeEngine()
  const onAction = vi.fn()
  mount(engine, onAction)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  const moved = await step("move", "B low", 0.25, 2)
  expect(moved.ok).toBe(true)
  expect(calls.move).toHaveBeenCalledWith("b.low", 0.25, expect.objectContaining({ at: 10 }))
  expect(onAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ controls: ["b.low"], text: "B low to 0.25 over 2 bars, now." }),
  )
})

test("a move with no bars goes as fast as a hand and lands on its bar", async () => {
  const { engine, calls, play } = fakeEngine()
  mount(engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await step("load", "A", "Low Tide")
  play("a")
  await step("move", "crossfader", 1, 0, "A:27")
  const [, , timing] = calls.move.mock.calls.at(-1) as unknown as [string, number, { at: number; over: number }]
  expect(timing.over).toBeCloseTo(0.06, 6)
  expect(timing.at + timing.over).toBeCloseTo(10 + (4 * 60) / 124, 6)
  await step("move", "A filter", 0.2)
  expect(calls.move).toHaveBeenLastCalledWith("a.filter", 0.2, expect.objectContaining({ at: 10 }))
})

test("an agent scratches and spins back a playing record, and hears why when it can't", async () => {
  const { engine, calls, play } = fakeEngine()
  mount(engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await step("load", "A", "Low Tide")
  await fails("deck A isn't playing", "scratch", "A")
  await fails("deck A isn't playing", "backspin", "A")
  play("a")
  await fails("takes 1 to 8 beats", "scratch", "A", 9)
  await fails('takes a style, "baby", "tear" or "scribble"', "scratch", "A", 1, "crab")
  expect(calls.scratch).not.toHaveBeenCalled()

  expect((await step("scratch", "A", 2, "tear", "A:27")).ok).toBe(true)
  const beat = 60 / 124
  expect(calls.scratch).toHaveBeenCalledWith("a", 10 + 4 * beat, 2 * beat, expect.any(Function))
  expect((await step("backspin", "A", "A:28")).ok).toBe(true)
  expect(calls.throwBack).toHaveBeenCalledWith("a", 10 + 8 * beat)
  expect(calls.stop).toHaveBeenCalledWith("a", 10 + 8 * beat)

  calls.scratching.mockReturnValueOnce(true)
  await fails("another scratch has deck A", "scratch", "A")
  calls.scratching.mockReturnValueOnce(true)
  await fails("a scratch has deck A", "backspin", "A")
  calls.scratch.mockReturnValueOnce(false)
  calls.throwBack.mockReturnValueOnce(false)
  calls.stop.mockClear()
  await fails("can't play a record by hand", "scratch", "A")
  await fails("can't play a record by hand", "backspin", "A")
  expect(calls.stop).not.toHaveBeenCalled()
})

test("an agent's step fails with why while the booth stays as it was", async () => {
  const { engine, calls, play } = fakeEngine()
  mount(engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await fails("takes deck", "load", "C", "Low Tide")
  await fails("takes a record in the crate", "load", "A", "Unknown")
  await fails("takes a control like", "move", "A reverb", 1)
  await fails("takes a value from 0 to 1", "move", "A fader", 2)
  await fails("takes a percent from -8 to 8", "setPitch", "A", 12)
  await fails("has no record", "start", "B")
  await fails("isn't playing", "nudge", "A", 0.1)
  expect(calls.load).not.toHaveBeenCalled()
  expect(calls.move).not.toHaveBeenCalled()

  await step("load", "A", "Low Tide")
  play("a")
  await fails("while deck A is on air", "load", "A", "Night Bus")
  await fails("already past A:20.1", "move", "B fader", 1, 0, "A:20")
  expect(calls.load).toHaveBeenCalledTimes(1)
})

test("the booth waits for the sound and for its engine", async () => {
  mount(fakeEngine("suspended").engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await fails("press the power button", "load", "A", "Low Tide")
  cleanup()
  mount(null)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await fails("until the booth is ready", "cue", "A")
})

test("the agent says what it does and shows its plan in bars", async () => {
  const { engine, play } = fakeEngine()
  const onAction = vi.fn()
  const onPlan = vi.fn()
  render(<Root aria-label="Booth" engine={engine} crate={crate} onAction={onAction} onPlan={onPlan} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("say", "Bringing in the bass")).ok).toBe(true)
  expect(onAction).toHaveBeenLastCalledWith(expect.objectContaining({ controls: [], text: "Bringing in the bass" }))
  await fails("takes a line of 1 to 120 characters", "say", "")

  play("a")
  const planned = await step("plan", [
    { at: "A:49", text: "Drop B" },
    { at: 53, text: "B up" },
  ])
  expect(planned.ok).toBe(true)
  expect(onPlan).toHaveBeenLastCalledWith([
    { deck: "a", bar: 49, beat: 1, text: "Drop B", time: expect.any(Number) },
    { deck: "a", bar: 53, beat: 1, text: "B up", time: expect.any(Number) },
  ])
  await fails("move 2 is", "plan", [
    { at: "A:49", text: "Drop B" },
    { at: "soon", text: "B up" },
  ])
  expect(onPlan).toHaveBeenCalledTimes(1)
})

test("blend sets a whole transition on the bar clock and shows each move in the plan", async () => {
  const { engine, calls, play } = fakeEngine()
  const onAction = vi.fn()
  render(<Root aria-label="Booth" engine={engine} crate={crate} onAction={onAction} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  await fails("deck B has no record", "blend", "A", "B")
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  await fails("takes 4 to 64 bars in fours", "blend", "A", "B", "A:33", 10)
  await fails("pass deck A's last bar, 124", "blend", "A", "B", "A:113", 16)

  const blended = await step("blend", "A", "B", undefined, 8, "filter")
  expect(blended.ok, JSON.stringify(blended.error)).toBe(true)
  expect(calls.releaseAt).toHaveBeenLastCalledWith("b", 0, expect.any(Number))
  expect(calls.move).toHaveBeenCalledWith("b.pitch", expect.closeTo(-1.59 / 8, 3), expect.anything())
  expect(calls.move).toHaveBeenCalledWith("a.filter", 0.2, expect.objectContaining({ at: expect.any(Number) }))
  expect(calls.stop).toHaveBeenLastCalledWith("a", expect.any(Number))
  const action: BoothAction = onAction.mock.lastCall?.[0]
  expect(action.text).toMatch(/^A into B over 8 bars from A:33\.1/)
  expect(action.scheduled?.map((item) => `${String(item.bar)} ${item.text}`)).toEqual([
    "33 B in, lows out",
    "37 Lows swap, A filter closes",
    "39 A fades out",
    "41 A stops",
  ])
})

test("blend matches the tempo the outgoing record has when the blend starts, not while its platter spins up", async () => {
  const { engine, calls, play } = fakeEngine("running", (time) => (time < 11 ? 116 : 124))
  mount(engine)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  const blended = await step("blend", "A", "B", "A:33", 8)
  expect(blended.ok, JSON.stringify(blended.error)).toBe(true)
  expect(calls.move).toHaveBeenCalledWith("b.pitch", expect.closeTo(-1.59 / 8, 3), expect.anything())
})

test("the snapshot says how long a playing record has left and when its next phrase starts", async () => {
  const { engine, play } = fakeEngine()
  render(<Root aria-label="Booth" engine={engine} crate={crate} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  const value = agent.snapshot().find((each) => each.label === "Booth")?.value
  expect(value).toMatchObject({
    A: { left: { bars: 98, seconds: 189.7 }, nextPhrase: { bar: 33, inBars: 7, inSeconds: 13.5 } },
    B: { left: null, nextPhrase: null },
  })
})

test("a record's map gives the snapshot its sections, events, key, grid and phrases", async () => {
  const { engine, play } = fakeEngine()
  const map: TrackMap = {
    bpm: 124,
    firstBeat: 0,
    barSeconds: 240 / 124,
    grid: "tight",
    bars: [],
    phrases: [1, 17, 25, 41],
    sections: [
      { from: 1, to: 24, kind: "intro", energy: 0.4, kick: true },
      { from: 25, to: 40, kind: "drop", energy: 1, kick: true },
      { from: 41, to: 124, kind: "outro", energy: 0.5, kick: true },
    ],
    events: [
      { bar: 20, kind: "gap", bars: 1 },
      { bar: 37, kind: "riser", bars: 4 },
      { bar: 41, kind: "impact", bars: 1 },
    ],
    key: { name: "A minor", camelot: "8A", confidence: 0.8 },
  }
  const mapped = [{ ...record("Low Tide", 124), map }, record("Night Bus", 126)]
  render(<Root aria-label="Booth" engine={engine} crate={mapped} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  const value = agent.snapshot().find((each) => each.label === "Booth")?.value
  expect(value).toMatchObject({
    A: {
      key: "A minor (8A)",
      section: { kind: "drop", from: 25, to: 40 },
      nextSection: { kind: "outro", from: 41, inBars: 15 },
      nextPhrase: { bar: 41, inBars: 15 },
      nextEvent: { kind: "riser", bar: 37, inBars: 11 },
      grid: "tight",
    },
    B: { nextEvent: null, grid: null },
    crate: [
      {
        title: "Low Tide",
        key: "A minor (8A)",
        grid: "tight",
        map: "Intro 1–24, drop 25–40 (riser 37–40), outro 41–124 (impact); key A minor (8A)",
      },
      { title: "Night Bus", key: null, grid: null, map: null },
    ],
  })
})

test("the ear warns of two basslines, a squashed master, drift and a record ending with nothing ready", async () => {
  const { engine, calls, play } = fakeEngine()
  render(<Root aria-label="Booth" engine={engine} crate={crate} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  const ear = async () => {
    expect((await step("move", "master", 0.7)).ok).toBe(true)
    return agent.snapshot().find((each) => each.label === "Booth")?.value
  }
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect(await ear()).toMatchObject({ ear: { peak: -6, limiting: 0, warnings: [] } })

  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  play("b")
  expect((await step("move", "A low", 0.5)).ok).toBe(true)
  expect((await step("move", "B low", 0.5)).ok).toBe(true)
  calls.listen.mockReturnValue({ peak: -0.2, low: -3, mid: -12, high: -20, limiting: -4.5 })
  expect(await ear()).toMatchObject({
    ear: {
      limiting: -4.5,
      warnings: [
        "Both basslines are on the master: take one deck's low down or kill it.",
        "The limiter is taking 4.5 dB off: bring a fader or the master down.",
      ],
    },
  })
})

test("rehearse plays a blend on paper and leaves the booth as it was", async () => {
  const { engine, calls, play } = fakeEngine()
  render(<Root aria-label="Booth" engine={engine} crate={crate} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  await fails("until both records are mapped", "rehearse", "A", "B")

  const bars = Array.from({ length: 124 }, () => ({
    low: 1,
    mid: 1,
    high: 1,
    loudness: 1,
    kick: true,
    bands: [],
    voice: null,
  }))
  const map = (camelot: string): TrackMap => ({
    bpm: 124,
    firstBeat: 0,
    barSeconds: 240 / 124,
    grid: "tight",
    bars,
    phrases: [1, 17, 33],
    sections: [{ from: 1, to: 124, kind: "drop", energy: 1, kick: true }],
    events: [],
    key: { name: camelot, camelot, confidence: 0.8 },
  })
  engine.deck("a").track = { ...record("Low Tide", 124), map: map("8A") }
  engine.deck("b").track = { ...record("Night Bus", 126), map: map("8B") }
  calls.move.mockClear()
  const rehearsed = await step("rehearse", "A", "B", "A:33", 16)
  expect(rehearsed.ok, JSON.stringify(rehearsed.error)).toBe(true)
  expect(rehearsed.steps[0]?.result).toMatchObject({ keys: "keys 8A → 8B: in harmony", dips: [] })
  expect(calls.move).not.toHaveBeenCalled()
  expect(calls.releaseAt).not.toHaveBeenCalled()
})

test("a record's drawn wave stays out of what an agent reads", async () => {
  const { engine } = fakeEngine()
  const wave = { start: 0, slotSeconds: 0.03, low: new Uint8Array(8), mid: new Uint8Array(8), high: new Uint8Array(8) }
  const waved = [{ ...record("Low Tide", 124), wave }, record("Night Bus", 126)]
  render(<Root aria-label="Booth" engine={engine} crate={waved} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  const value = JSON.stringify(boothValue())
  expect(value).toContain("Low Tide")
  expect(value).not.toContain("slotSeconds")
  expect(value).not.toContain("wave")
})

const voiced = (bar: number) => (bar >= 25 && bar <= 40 ? 0.9 : 0.1)
const phrasedMap = (voice: (bar: number) => number | null): TrackMap => ({
  bpm: 124,
  firstBeat: 0,
  barSeconds: 240 / 124,
  grid: "tight",
  bars: Array.from({ length: 64 }, (_, index) => ({
    low: 1,
    mid: 1,
    high: 1,
    loudness: 1,
    kick: true,
    bands: [],
    voice: voice(index + 1),
  })),
  phrases: [1, 25, 41],
  sections: [
    { from: 1, to: 24, kind: "intro", energy: 0.4, kick: true },
    { from: 25, to: 40, kind: "drop", energy: 1, kick: true, vocal: "sung" },
    { from: 41, to: 64, kind: "outro", energy: 0.5, kick: true },
  ],
  events: [],
  key: null,
  genre: "techno",
})

const evenMap = (voice: number): TrackMap => ({
  bpm: 124,
  firstBeat: 0,
  barSeconds: 240 / 124,
  grid: "tight",
  bars: Array.from({ length: 64 }, () => ({ low: 0, mid: 1, high: 1, loudness: 1, kick: true, bands: [], voice })),
  phrases: [1],
  sections: [{ from: 1, to: 64, kind: "drop", energy: 1, kick: true }],
  events: [],
  key: null,
})

test("each deck and crate record says where its voice is, sung or spoken, with its genre, or that it isn't measured", async () => {
  const { engine, play } = fakeEngine()
  const records = [
    { ...record("Low Tide", 124), map: phrasedMap(voiced) },
    { ...record("Night Bus", 126), map: { ...phrasedMap(() => null), genre: undefined } },
  ]
  render(<Root aria-label="Booth" engine={engine} crate={records} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  play("a")
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  expect(boothValue()).toMatchObject({
    A: { voice: "25–40 sung", genre: "techno" },
    B: { voice: "not measured", genre: null },
    crate: [
      { title: "Low Tide", map: expect.stringMatching(/; key unclear; techno; voice 25–40 sung$/) },
      { title: "Night Bus", map: expect.stringMatching(/; key unclear; voice not measured$/) },
    ],
  })
})

test("the ear hears two voices on the master only while both decks play a voiced bar with their mids up", async () => {
  const { engine, play } = fakeEngine()
  const records = [
    { ...record("Low Tide", 124), map: evenMap(0.9) },
    { ...record("Night Bus", 126), map: evenMap(0.8) },
  ]
  render(<Root aria-label="Booth" engine={engine} crate={records} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  const warning = "Both decks' voices are on the master at once."
  expect((await step("load", "A", "Low Tide")).ok).toBe(true)
  expect((await step("load", "B", "Night Bus")).ok).toBe(true)
  play("a")
  play("b")
  expect((await step("move", "A mid", 0.5)).ok).toBe(true)
  expect((await step("move", "B mid", 0.5)).ok).toBe(true)
  expect(boothValue()).toMatchObject({ ear: { warnings: [warning] } })
  expect((await step("move", "B mid", 0)).ok).toBe(true)
  expect(boothValue()).toMatchObject({ ear: { warnings: [] } })
})

test("the demo mix reads a powered booth and starts its first record", async () => {
  const { engine, calls } = fakeEngine()
  function Demo() {
    const mix = useBoothMix(agent)
    return (
      <>
        <Root aria-label="DJ booth" engine={engine} crate={mix.crate} />
        <button type="button" onClick={mix.start}>
          Play
        </button>
        <p>{mix.failure}</p>
      </>
    )
  }
  render(<Demo />)
  act(() => {
    screen.getByRole("button", { name: "Play" }).click()
  })
  await waitFor(() => expect(calls.releaseAt).toHaveBeenCalledWith("a", expect.any(Number), expect.any(Number)))
  expect(calls.load).toHaveBeenCalledWith("a", demoCrate[0])
})
