import { expect, test } from "vitest"

import type { TrackMap, TrackSection } from "@/components/ui/dj-booth-map"
import { rehearse } from "@/components/ui/dj-booth-rehearsal"

type Level = { low: number; mid: number; high: number }

function mapOf(
  levels: (bar: number) => Level,
  sections: TrackSection[],
  camelot: string,
  voice: (bar: number) => number | null = () => null,
): TrackMap {
  return {
    bpm: 124,
    firstBeat: 0,
    barSeconds: 240 / 124,
    grid: "tight",
    bars: Array.from({ length: 64 }, (_, index) => ({
      ...levels(index + 1),
      loudness: 1,
      kick: true,
      bands: [],
      voice: voice(index + 1),
    })),
    phrases: [1, 17, 33, 49],
    sections,
    events: [],
    key: { name: camelot, camelot, confidence: 0.8 },
  }
}

const full: Level = { low: 1, mid: 1, high: 1 }
const outgoing = mapOf(() => full, [{ from: 1, to: 64, kind: "drop", energy: 1, kick: true }], "8A")

test("a blend into a record of the same energy and key plays without a dip", () => {
  const incoming = mapOf(
    () => full,
    [
      { from: 1, to: 16, kind: "intro", energy: 0.6, kick: true },
      { from: 17, to: 64, kind: "drop", energy: 1, kick: true },
    ],
    "9A",
  )
  const rehearsal = rehearse({
    out: { letter: "A", map: outgoing, bar: 33 },
    into: { letter: "B", map: incoming },
    bars: 16,
    filter: false,
  })
  expect(rehearsal.dips).toEqual([])
  expect(rehearsal.keys).toBe("keys 8A → 9A: in harmony")
  expect(rehearsal.lines).toContain("B is in its drop (bars 17–64) as it takes over.")
})

test("a bare intro, a clashing key and a breakdown inside the blend all show before it plays", () => {
  const bare = mapOf(
    (bar) => (bar <= 16 ? { low: 0, mid: 0.2, high: 0.2 } : full),
    [
      { from: 1, to: 16, kind: "intro", energy: 0.2, kick: false },
      { from: 17, to: 64, kind: "drop", energy: 1, kick: true },
    ],
    "3B",
  )
  const breaking = mapOf(
    (bar) => (bar >= 37 && bar <= 44 ? { low: 0, mid: 0.4, high: 0.4 } : full),
    [
      { from: 1, to: 36, kind: "drop", energy: 1, kick: true },
      { from: 37, to: 44, kind: "break", energy: 0.3, kick: false },
      { from: 45, to: 64, kind: "drop", energy: 1, kick: true },
    ],
    "8A",
  )
  const rehearsal = rehearse({
    out: { letter: "A", map: breaking, bar: 33 },
    into: { letter: "B", map: bare },
    bars: 16,
    filter: true,
  })
  expect(rehearsal.dips.length).toBeGreaterThan(0)
  expect(rehearsal.keys).toBe("keys 8A → 3B: 5 steps apart, they clash")
  expect(rehearsal.lines).toContain("A breaks down at A:37, inside the blend.")
  expect(rehearsal.lines.some((line) => line.startsWith("The energy dips on A:"))).toBe(true)
})

test("a blend where both records sing at once says where, and stays quiet where a voice isn't measured", () => {
  const drop: TrackSection[] = [{ from: 1, to: 64, kind: "drop", energy: 1, kick: true }]
  const singing = mapOf(
    () => full,
    drop,
    "8A",
    (bar) => (bar >= 41 && bar <= 48 ? 0.9 : 0.1),
  )
  const vocalIntro = mapOf(
    () => full,
    drop,
    "8A",
    (bar) => (bar <= 16 ? 0.8 : 0.1),
  )
  const plan = { out: { letter: "A", map: singing, bar: 33 }, bars: 16, filter: false }
  const rehearsal = rehearse({ ...plan, into: { letter: "B", map: vocalIntro } })
  expect(rehearsal.voices).toEqual([41, 42, 43, 44, 45, 46, 47])
  expect(rehearsal.lines).toContain("Both records' voices sound together on A:41–47.")

  const unheard = rehearse({ ...plan, into: { letter: "B", map: outgoing } })
  expect(unheard.voices).toEqual([])
  expect(unheard.lines.some((line) => line.includes("voices"))).toBe(false)
})
