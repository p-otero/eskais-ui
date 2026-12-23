import { describe, expect, test } from "vitest"

import type { TrackShape } from "@/components/ui/dj-booth-analysis"
import { mapTrack, summary, type TrackMap } from "@/components/ui/dj-booth-map"
import { EventKind } from "@/components/ui/dj-booth-events"

const Layer = {
  kick: "kick",
  bass: "bass",
  offbeat: "offbeat",
  hats: "hats",
  chords: "chords",
  riser: "riser",
  crash: "crash",
} as const
type Layer = (typeof Layer)[keyof typeof Layer]
type Part = { bars: number; layers: Layer[]; fade?: boolean; gap?: boolean }
type Drum = { level: number; decay: number; attack?: number; drive?: number }
type Song = {
  bpm: number
  parts: Part[]
  chords: number[][]
  sampleRate?: number
  channels?: number
  seed?: number
  drum?: Drum
  tail?: number
}

const punchy: Drum = { level: 0.9, decay: 0.15 }

const aMinor = [
  [57, 60, 64],
  [62, 65, 69],
  [52, 56, 59],
  [57, 60, 64],
]
const gMajor = [
  [55, 59, 62],
  [60, 64, 67],
  [62, 66, 69],
  [55, 59, 62],
]

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

function asTrack(channels: Float32Array[], sampleRate: number): TrackShape {
  return {
    sampleRate,
    length: channels[0]!.length,
    numberOfChannels: channels.length,
    getChannelData: (channel) => channels[channel]!,
  }
}

function kick(sampleRate: number, { level, decay, attack = 0, drive = 0 }: Drum) {
  const samples = new Float32Array(Math.round(2 * decay * sampleRate))
  let phase = 0
  for (let index = 0; index < samples.length; index++) {
    const time = index / sampleRate
    phase += (2 * Math.PI * (50 + 100 * Math.exp(-time / 0.03))) / sampleRate
    const wave = drive > 0 ? Math.tanh(drive * Math.sin(phase)) / Math.tanh(drive) : Math.sin(phase)
    samples[index] = level * Math.min(1, attack > 0 ? time / attack : 1) * Math.exp(-time / decay) * wave
  }
  return samples
}

function hat(sampleRate: number, random: () => number) {
  const samples = new Float32Array(Math.round(0.04 * sampleRate))
  let previous = 0
  for (let index = 0; index < samples.length; index++) {
    const noise = random() * 2 - 1
    samples[index] = 0.15 * Math.exp(-index / sampleRate / 0.01) * (noise - previous)
    previous = noise
  }
  return samples
}

const table = Float32Array.from({ length: 4096 }, (_, index) => {
  const angle = (2 * Math.PI * index) / 4096
  return Math.sin(angle) + 0.5 * Math.sin(2 * angle) + 0.25 * Math.sin(3 * angle)
})

const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

function tone(target: Float32Array, midi: number, from: number, to: number, level: number, sampleRate: number) {
  const step = (hertz(midi) * 4096) / sampleRate
  const ramp = Math.round(0.01 * sampleRate)
  let phase = 0
  for (let index = from; index < Math.min(to, target.length); index++) {
    const envelope = Math.min(1, (index - from) / ramp, (to - index) / ramp)
    target[index]! += level * envelope * table[Math.floor(phase) & 4095]!
    phase += step
  }
}

function place(target: Float32Array, sound: Float32Array, at: number) {
  const end = Math.min(target.length, at + sound.length)
  for (let index = at; index < end; index++) target[index]! += sound[index - at]!
}

function song({ bpm, parts, chords, sampleRate = 44_100, channels = 2, seed = 1, drum = punchy, tail = 0 }: Song) {
  const beat = (60 / bpm) * sampleRate
  const bars = parts.reduce((total, part) => total + part.bars, 0)
  const left = new Float32Array(Math.round(bars * 4 * beat + tail * sampleRate))
  const random = seeded(seed)
  const kickSound = kick(sampleRate, drum)
  const hats = Array.from({ length: 8 }, () => hat(sampleRate, random))
  let bar = 0
  for (const part of parts) {
    const from = Math.round(bar * 4 * beat)
    const part0 = bar
    for (let inPart = 0; inPart < part.bars; inPart++, bar++) {
      const start = Math.round(bar * 4 * beat)
      const end = Math.round((bar + 1) * 4 * beat)
      const chord = chords[bar % chords.length]!
      if (part.layers.includes("chords")) for (const note of chord) tone(left, note, start, end, 0.06, sampleRate)
      if (part.layers.includes("bass")) tone(left, chord[0]! - 12, start, end, 0.12, sampleRate)
      for (let inBar = 0; inBar < 4; inBar++) {
        const at = Math.round(start + inBar * beat)
        if (part.layers.includes("kick")) place(left, kickSound, at)
        if (part.layers.includes("hats")) place(left, hats[(bar * 4 + inBar) % 8]!, Math.round(at + beat / 2))
        if (part.layers.includes("offbeat"))
          for (const sixteenth of [2, 3]) {
            const onset = Math.round(at + (sixteenth * beat) / 4)
            tone(left, chord[0]! - 24, onset, onset + Math.round(0.155 * sampleRate), 0.45, sampleRate)
          }
      }
    }
    const to = Math.round(bar * 4 * beat)
    if (part.layers.includes("riser")) {
      for (let index = from; index < to; index++)
        left[index]! += 0.12 * ((index - from) / (to - from)) * (random() * 2 - 1)
    }
    if (part.layers.includes("crash")) {
      for (let index = from; index < Math.min(to, from + sampleRate); index++)
        left[index]! += 0.5 * Math.exp(-(index - from) / sampleRate / 0.4) * (random() * 2 - 1)
    }
    if (part.gap === true) left.fill(0, Math.round(to - beat), to)
    if (part.fade === true) {
      for (let index = from; index < to; index++) left[index]! *= 1 - 0.8 * ((index - from) / (to - from))
    }
    expect(bar - part0).toBe(part.bars)
  }
  if (channels === 1) return asTrack([left], sampleRate)
  return asTrack([left, left.map((sample) => sample * 0.9)], sampleRate)
}

const arrangement: Part[] = [
  { bars: 16, layers: ["kick"] },
  { bars: 24, layers: ["kick", "bass", "hats", "chords"] },
  { bars: 8, layers: ["chords"] },
  { bars: 8, layers: ["chords", "riser"] },
  { bars: 16, layers: ["kick", "bass", "hats", "chords"] },
  { bars: 8, layers: ["kick", "hats"], fade: true },
]

const kinds = (trackMap: TrackMap) => trackMap.sections.map(({ from, to, kind }) => [from, to, kind])

function pads(chords: number[][]) {
  return mapTrack(song({ bpm: 120, parts: [{ bars: 16, layers: ["chords", "bass"] }], chords, channels: 1 }), {
    bpm: 120,
    firstBeat: 0,
  })
}

describe("mapTrack", () => {
  const track = song({ bpm: 128, parts: arrangement, chords: aMinor })
  const map = mapTrack(track, { bpm: 128, firstBeat: 0 })

  test("reads every bar's bands, loudness and kick", () => {
    expect(map.bars).toHaveLength(80)
    expect(map.barSeconds).toBeCloseTo(1.875, 6)
    const intro = map.bars[4]!
    const drop = map.bars[24]!
    const pause = map.bars[44]!
    expect(intro.kick).toBe(true)
    expect(drop.kick).toBe(true)
    expect(pause.kick).toBe(false)
    expect(intro.high).toBeLessThan(0.2)
    expect(drop.high).toBeGreaterThan(3 * intro.high)
    expect(pause.low).toBeLessThan(0.1)
    expect(pause.mid).toBeGreaterThan(0.3)
    expect(drop.loudness).toBeGreaterThan(intro.loudness)
    expect(drop.loudness).toBeGreaterThan(pause.loudness)
    expect(map.bars[52]!.high).toBeGreaterThan(map.bars[48]!.high)
    for (const bar of map.bars) {
      for (const level of [bar.low, bar.mid, bar.high, bar.loudness]) {
        expect(level).toBeGreaterThanOrEqual(0)
        expect(level).toBeLessThanOrEqual(1)
      }
    }
  })

  test("splits the record into sections on its phrases", () => {
    expect(map.sections.map(({ from, to, kind }) => [from, to, kind])).toEqual([
      [1, 16, "intro"],
      [17, 40, "drop"],
      [41, 48, "break"],
      [49, 56, "build"],
      [57, 72, "drop"],
      [73, 80, "outro"],
    ])
    expect(map.phrases).toEqual([1, 17, 41, 49, 57, 73])
    const energies = map.sections.map((section) => section.energy)
    expect(energies[1]!).toBeGreaterThan(energies[0]!)
    expect(energies[1]!).toBeGreaterThan(energies[2]!)
  })

  test("finds the key and writes one line for an agent", () => {
    expect(map.key?.name).toBe("A minor")
    expect(map.key?.camelot).toBe("8A")
    expect(summary(map)).toBe(
      "Intro 1–16, drop 17–40, break 41–48, build 49–56 (no kick, riser 49–56), drop 57–72, outro 73–80; key A minor (8A); voice not measured",
    )
  })

  test("names major and minor keys with their Camelot codes", () => {
    const minor = pads(aMinor).key
    const major = pads(gMajor).key
    expect(minor).toMatchObject({ name: "A minor", camelot: "8A" })
    expect(major).toMatchObject({ name: "G major", camelot: "9B" })
    expect(major!.confidence).toBeGreaterThan(0.5)
  })

  test("gives no key for drums or noise", () => {
    const drums = song({ bpm: 126, parts: [{ bars: 24, layers: ["kick", "hats"] }], chords: aMinor })
    expect(mapTrack(drums, { bpm: 126, firstBeat: 0 }).key).toBeNull()
    const random = seeded(9)
    const noise = Float32Array.from({ length: 44_100 * 30 }, () => (random() * 2 - 1) * 0.4)
    const noiseMap = mapTrack(asTrack([noise], 44_100), { bpm: 128, firstBeat: 0 })
    expect(noiseMap.key).toBeNull()
    expect(noiseMap.bars.length).toBe(16)
  })

  test("starts bar 1 at the first downbeat and skips the pickup", () => {
    const sampleRate = 44_100
    const shifted = song({ bpm: 128, parts: arrangement, chords: aMinor, channels: 1 })
    const pickup = Math.round(0.5 * sampleRate)
    const data = new Float32Array(shifted.length + pickup)
    data.set(shifted.getChannelData(0), pickup)
    const moved = mapTrack(asTrack([data], sampleRate), { bpm: 128, firstBeat: 0.5 })
    expect(moved.sections.map(({ from, kind }) => [from, kind])).toEqual(
      map.sections.map(({ from, kind }) => [from, kind]),
    )
  })

  test("reads each bar's timbre in eleven bands at the bar's own loudness", () => {
    const intro = map.bars[4]!
    const drop = map.bars[24]!
    expect(intro.bands).toHaveLength(11)
    for (const bar of map.bars) {
      for (const level of bar.bands) {
        expect(level).toBeGreaterThanOrEqual(0)
        expect(level).toBeLessThanOrEqual(1)
      }
    }
    expect(drop.bands[9]!).toBeGreaterThan(intro.bands[9]! + 0.1)
  })

  test("marks a loose grid's tempo as approximate", () => {
    const loose = mapTrack(track, { bpm: 128, firstBeat: 0, loose: true })
    expect(map.grid).toBe("tight")
    expect(loose.grid).toBe("loose")
    expect(summary(loose)).toMatch(/; key A minor \(8A\); tempo ≈128, loose; voice not measured$/)
  })

  test("returns an empty map for a grid it can't use", () => {
    expect(mapTrack(track, { bpm: 0, firstBeat: 0 }).bars).toEqual([])
    expect(summary(mapTrack(track, { bpm: 0, firstBeat: 0 }))).toBe("No bars; key unclear")
  })

  test("maps a six-minute 48 kHz stereo track in a few hundred milliseconds", () => {
    const long: Part[] = [...arrangement, ...arrangement].map((part) => ({ ...part, bars: part.bars + part.bars / 4 }))
    const six = song({ bpm: 125, parts: long, chords: aMinor, sampleRate: 48_000 })
    mapTrack(song({ bpm: 125, parts: [{ bars: 8, layers: ["kick", "chords"] }], chords: aMinor }), {
      bpm: 125,
      firstBeat: 0,
    })
    const started = performance.now()
    const longMap = mapTrack(six, { bpm: 125, firstBeat: 0 })
    const elapsed = performance.now() - started
    console.info(`mapTrack: ${(six.length / 48_000).toFixed(0)} s in ${elapsed.toFixed(0)} ms`)
    expect(longMap.bars).toHaveLength(200)
    expect(longMap.key?.name).toBe("A minor")
    expect(elapsed).toBeLessThan(1500)
  })

  describe("what leads into the kick and bass", () => {
    const groove: Part[] = [
      { bars: 8, layers: ["kick", "hats"] },
      { bars: 8, layers: ["kick", "hats", "offbeat"] },
      { bars: 16, layers: ["kick", "hats", "offbeat", "chords"] },
    ]
    const setUp: Part[] = [
      { bars: 4, layers: ["kick", "hats"] },
      { bars: 4, layers: ["kick", "riser"], gap: true },
      { bars: 8, layers: ["kick", "hats", "offbeat", "crash"] },
      { bars: 16, layers: ["kick", "hats", "offbeat", "chords"] },
    ]
    const mapOf = (parts: Part[]) => mapTrack(song({ bpm: 124, parts, chords: aMinor }), { bpm: 124, firstBeat: 0 })

    test("calls the bass coming in on its own a groove, and the fuller part after it the drop", () => {
      const plain = mapOf(groove)
      expect(kinds(plain)).toEqual([
        [1, 8, "intro"],
        [9, 16, "groove"],
        [17, 32, "drop"],
      ])
      expect(plain.events).toEqual([])
    })

    test("hears a riser and a gap before it and an impact on it, and calls it a drop", () => {
      const built = mapOf(setUp)
      const riser = built.events.find((event) => event.kind === EventKind.riser)
      expect(riser).toBeDefined()
      expect(riser!.bar).toBeGreaterThanOrEqual(5)
      expect(riser!.bar + riser!.bars - 1).toBe(8)
      expect(built.events).toEqual(
        expect.arrayContaining([
          { bar: 8, kind: "gap", bars: 1 },
          { bar: 9, kind: "impact", bars: 1 },
        ]),
      )
      expect(kinds(built)).toEqual([
        [1, 8, "intro"],
        [9, 32, "drop"],
      ])
      expect(summary(built)).toMatch(/^Intro 1–8 \(riser \d–8, gap 8\), drop 9–32 \(impact\);/)
    })
  })

  test("splits a brickwalled drop where what plays changes at the same loudness", () => {
    const parts: Part[] = [
      { bars: 32, layers: ["kick", "bass", "chords"] },
      { bars: 32, layers: ["kick", "bass", "hats", "offbeat"] },
    ]
    const flat = song({ bpm: 128, parts, chords: aMinor, channels: 1 })
    const samples = flat.getChannelData(0)
    const barLength = Math.round((240 / 128) * 44_100)
    for (let start = 0; start < samples.length; start += barLength) {
      const bar = samples.subarray(start, start + barLength)
      const rms = Math.sqrt(bar.reduce((total, sample) => total + sample * sample, 0) / bar.length)
      bar.forEach((sample, index) => {
        bar[index] = Math.tanh((sample * 0.6) / rms) / 2
      })
    }
    const walled = mapTrack(flat, { bpm: 128, firstBeat: 0 })
    expect(Math.abs(walled.bars[10]!.loudness - walled.bars[40]!.loudness)).toBeLessThan(0.1)
    expect(kinds(walled)).toEqual([
      [1, 32, "drop"],
      [33, 64, "drop"],
    ])
  })

  describe("a record pressed like the booth's loops", () => {
    const full: Layer[] = ["kick", "hats", "offbeat", "chords"]
    const pressed: Part[] = [
      { bars: 8, layers: ["kick", "hats"] },
      { bars: 8, layers: ["kick", "hats", "offbeat"] },
      { bars: 16, layers: full },
      { bars: 8, layers: ["chords"] },
      { bars: 16, layers: full },
      { bars: 8, layers: ["kick", "hats"] },
    ]
    const expected = [
      [1, 8, "intro"],
      [9, 16, "groove"],
      [17, 32, "drop"],
      [33, 40, "break"],
      [41, 56, "drop"],
      [57, 64, "outro"],
    ]
    const press = (drum: Drum, tail = 0) =>
      mapTrack(song({ bpm: 124, parts: pressed, chords: aMinor, drum, tail }), { bpm: 124, firstBeat: 0 })
    const soft = press({ level: 0.5, decay: 0.3 }, 1)

    test("finds a soft kick whose bass fills the gaps between beats", () => {
      expect(soft.bars.map((bar) => (bar.kick ? "K" : "-")).join("")).toBe(
        "K".repeat(32) + "-".repeat(8) + "K".repeat(24),
      )
      expect(summary(soft)).toBe(
        "Intro 1–8, groove 9–16, drop 17–32, break 33–40, drop 41–56, outro 57–64; key A minor (8A); voice not measured",
      )
      expect(soft.phrases).toEqual([1, 9, 17, 33, 41, 57])
    })

    test("calls a kick with hats and no bass an intro or outro, however loud the kick", () => {
      expect(kinds(press({ level: 1, decay: 0.3 }))).toEqual(expected)
      expect(kinds(press({ level: 0.9, decay: 0.15 }))).toEqual(expected)
    })

    test("finds a distorted kick that swells for 120 ms, and no kick in a pad and bass", () => {
      const swelling: Drum = { level: 0.6, decay: 0.3, attack: 0.12, drive: 4 }
      const parts: Part[] = [
        { bars: 8, layers: ["kick", "hats"] },
        { bars: 8, layers: ["chords", "bass"] },
        { bars: 8, layers: ["kick", "hats", "bass", "chords"] },
      ]
      const hard = mapTrack(song({ bpm: 140, parts, chords: aMinor, drum: swelling }), { bpm: 140, firstBeat: 0 })
      expect(hard.bars.map((bar) => (bar.kick ? "K" : "-")).join("")).toBe(
        "K".repeat(8) + "-".repeat(8) + "K".repeat(8),
      )
    })

    test("leaves out a tail shorter than a bar", () => {
      expect(soft.bars).toHaveLength(64)
      expect(kinds(soft)).toEqual(expected)
      const ringing = press({ level: 0.5, decay: 0.3 }, 0.6 * (240 / 124))
      expect(ringing.bars).toHaveLength(64)
      expect(ringing.sections.at(-1)).toMatchObject({ to: 64, kind: "outro" })
    })
  })
})
