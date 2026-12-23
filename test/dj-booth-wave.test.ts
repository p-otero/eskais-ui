import { expect, test } from "vitest"

import { readWave, slotsPerBeat, type WaveFrames } from "@/components/ui/dj-booth-wave"

const sampleRate = 48_000
const hop = 240
const bpm = 120

function frames(seconds: number, kickAt: (time: number) => boolean): WaveFrames {
  const count = Math.floor((seconds * sampleRate) / hop)
  const low = new Float64Array(count)
  const mid = new Float64Array(count)
  const high = new Float64Array(count)
  for (let frame = 0; frame < count; frame++) {
    const time = ((frame + 0.5) * hop) / sampleRate
    low[frame] = kickAt(time) ? hop : hop * 0.01
    mid[frame] = hop * 0.04
    high[frame] = 0
  }
  return { hop, low, mid, high }
}

test("a wave has sixteen slots a beat, on the record's grid, each band from 0 to 255", () => {
  const beat = 60 / bpm
  const wave = readWave(
    frames(8, (time) => time % beat < 0.02),
    sampleRate,
    8,
    { bpm, firstBeat: 0 },
  )
  expect(wave.slotSeconds).toBeCloseTo(beat / slotsPerBeat)
  expect(wave.low.length).toBe(16 * slotsPerBeat)

  const kicks = [...wave.low].flatMap((level, slot) => (level === 255 ? [slot] : []))
  expect(kicks.every((slot) => slot % slotsPerBeat === 0)).toBe(true)
  expect(kicks.length).toBe(16)
  expect(Math.max(...wave.low.filter((_, slot) => slot % slotsPerBeat === 8))).toBeLessThan(40)
  expect(new Set(wave.mid)).toEqual(new Set([255]))
  expect(Math.max(...wave.high)).toBe(0)
})

test("a grid that starts late puts its first slot on the first beat's phase", () => {
  const wave = readWave(
    frames(4, () => false),
    sampleRate,
    4,
    { bpm, firstBeat: 0.53 },
  )
  expect((0.53 - wave.start) / wave.slotSeconds).toBeCloseTo(Math.round((0.53 - wave.start) / wave.slotSeconds))
  expect(wave.start).toBeLessThan(wave.slotSeconds)
})
