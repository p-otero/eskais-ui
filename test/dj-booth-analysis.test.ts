import { describe, expect, test } from "vitest"

import { analyzeBeats } from "@/components/ui/dj-booth-analysis"
import type { TrackShape } from "@/components/ui/dj-booth-analysis"

type Mix = {
  bpm: number
  seconds: number
  start?: number
  pad?: boolean
  sampleRate?: number
  channels?: number
  breakdown?: [fromBar: number, toBar: number]
}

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

function kick(sampleRate: number) {
  const samples = new Float32Array(Math.round(0.3 * sampleRate))
  let phase = 0
  for (let index = 0; index < samples.length; index++) {
    const time = index / sampleRate
    phase += (2 * Math.PI * (50 + 100 * Math.exp(-time / 0.03))) / sampleRate
    samples[index] = 0.9 * Math.exp(-time / 0.15) * Math.sin(phase)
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

function bass(sampleRate: number, seconds: number) {
  const samples = new Float32Array(Math.round(seconds * sampleRate))
  for (let index = 0; index < samples.length; index++) {
    const time = index / sampleRate
    const envelope = Math.min(1, time / 0.005) * Math.min(1, (seconds - time) / 0.01)
    samples[index] = 0.35 * envelope * Math.sin(2 * Math.PI * 55 * time)
  }
  return samples
}

function place(target: Float32Array, sound: Float32Array, seconds: number, sampleRate: number) {
  const at = Math.round(seconds * sampleRate)
  const end = Math.min(target.length, at + sound.length)
  for (let index = at; index < end; index++) target[index]! += sound[index - at]!
}

function houseTrack({ bpm, seconds, start = 0, pad = false, sampleRate = 44_100, channels = 2, breakdown }: Mix) {
  const left = new Float32Array(Math.round(seconds * sampleRate))
  const random = seeded(bpm * 100)
  const beat = 60 / bpm
  const kickSound = kick(sampleRate)
  const hats = Array.from({ length: 8 }, () => hat(sampleRate, random))
  const longBass = bass(sampleRate, beat * 0.75)
  const shortBass = bass(sampleRate, beat * 0.4)
  for (let index = 0; start + index * beat < seconds; index++) {
    const time = start + index * beat
    const bar = Math.floor(index / 4)
    const inBreakdown = breakdown !== undefined && bar >= breakdown[0] && bar < breakdown[1]
    if (!inBreakdown) place(left, kickSound, time, sampleRate)
    place(left, hats[index % hats.length]!, time + beat / 2, sampleRate)
    const inBar = index % 4
    if (inBar === 0 && !inBreakdown) place(left, longBass, time, sampleRate)
    if ((inBar === 1 || inBar === 3) && !inBreakdown) place(left, shortBass, time + beat / 2, sampleRate)
  }
  if (pad) {
    for (let index = 0; index < left.length; index++) {
      const time = index / sampleRate
      const level = 0.05 * Math.min(1, time)
      left[index]! += level * (Math.sin(2 * Math.PI * 220 * time) + Math.sin(2 * Math.PI * 330 * time))
    }
  }
  if (channels === 1) return asTrack([left], sampleRate)
  const right = left.map((sample) => sample * 0.9)
  return asTrack([left, right], sampleRate)
}

function sweep(sampleRate: number, level: number, decay: number) {
  const samples = new Float32Array(Math.round(2 * decay * sampleRate))
  let phase = 0
  for (let index = 0; index < samples.length; index++) {
    const time = index / sampleRate
    phase += (2 * Math.PI * (50 + 100 * Math.exp(-time / 0.03))) / sampleRate
    samples[index] = level * Math.exp(-time / decay) * Math.sin(phase)
  }
  return samples
}

function noiseHit(sampleRate: number, level: number, decay: number, random: () => number) {
  const samples = new Float32Array(Math.round(5 * decay * sampleRate))
  let previous = 0
  for (let index = 0; index < samples.length; index++) {
    const noise = random() * 2 - 1
    samples[index] = level * Math.exp(-index / sampleRate / decay) * (noise - previous)
    previous = noise
  }
  return samples
}

function note(sampleRate: number, hertz: number, seconds: number, level: number) {
  const length = Math.round(seconds * sampleRate)
  return Float32Array.from(
    { length },
    (_, index) =>
      level * Math.min(1, index / 50, (length - index) / 200) * Math.sin((2 * Math.PI * hertz * index) / sampleRate),
  )
}

/** A kick on every beat under an offbeat hat and bass stab whose onsets are as tight and as strong as the kick's. */
function offbeatTrack(bpm: number, seconds: number, start: number) {
  const sampleRate = 44_100
  const out = new Float32Array(seconds * sampleRate)
  const random = seeded(3)
  const beat = 60 / bpm
  const kickSound = sweep(sampleRate, 0.5, 0.3)
  const hatSound = noiseHit(sampleRate, 0.4, 0.03, random)
  const stab = note(sampleRate, 55, beat * 0.4, 0.5)
  for (let index = 0; start + (index + 1) * beat < seconds; index++) {
    place(out, kickSound, start + index * beat, sampleRate)
    place(out, hatSound, start + (index + 0.5) * beat, sampleRate)
    place(out, stab, start + (index + 0.5) * beat, sampleRate)
  }
  return asTrack([out], sampleRate)
}

/**
 * A syncopated sixteenth pattern a bar long, with kicks, hats and stabs, over hits off the grid: its tempo isn't the
 * strongest periodicity of its onsets.
 */
function syncopatedTrack() {
  const sampleRate = 44_100
  const seconds = 40
  const bpm = 144
  const levels = [0, 0.26, 0, 0.22, 0, 0, 0.43, 0, 0.72, 0, 0.04, 0, 0.28, 0.75, 0, 0]
  const kinds = [2, 0, 0, 2, 0, 0, 0, 2, 0, 0, 2, 1, 1, 0, 1, 0]
  const out = new Float32Array(seconds * sampleRate)
  const random = seeded(3)
  const sixteenth = 15 / bpm
  const sounds = [
    sweep(sampleRate, 0.7, 0.12),
    noiseHit(sampleRate, 0.5, 0.03, random),
    note(sampleRate, 220, 0.1, 0.5),
  ]
  for (let step = 0; step * sixteenth < seconds - 0.5; step++) {
    const level = levels[step % 16]!
    if (level > 0)
      place(
        out,
        sounds[kinds[step % 16]!]!.map((sample) => sample * level),
        0.2 + step * sixteenth,
        sampleRate,
      )
  }
  for (let hit = 0; hit < 224; hit++) {
    place(
      out,
      sounds[1 + (hit % 2)]!.map((sample) => sample * 0.6),
      random() * (seconds - 0.5),
      sampleRate,
    )
  }
  return asTrack([out], sampleRate)
}

function strum(out: Float32Array, at: number, level: number, sampleRate: number) {
  for (let string = 0; string < 6; string++) {
    const start = Math.round((at + string * 0.005) * sampleRate)
    const step = (2 * Math.PI * 110 * 2 ** ((string * 5) / 12)) / sampleRate
    for (let index = Math.max(0, -start); index < 0.4 * sampleRate && start + index < out.length; index++) {
      const attack = Math.min(1, index / (0.004 * sampleRate))
      out[start + index]! +=
        level * 0.08 * attack * Math.exp(-index / sampleRate / 0.25) * Math.sign(Math.sin(step * index))
    }
  }
}

/** A band strumming at `bpm` with its beats `jitter` seconds off on average, like players rather than a machine. */
function bandTrack(bpm: number, seconds: number, jitter: number) {
  const sampleRate = 44_100
  const random = seeded(1)
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random())
  const out = new Float32Array(seconds * sampleRate)
  const beat = 60 / bpm
  for (let index = 0; (index + 1) * beat < seconds - 0.5; index++) {
    strum(out, 0.3 + index * beat + gauss() * jitter, index % 2 === 0 ? 1 : 0.7, sampleRate)
    if (random() < 0.5) strum(out, 0.3 + (index + 0.5) * beat + gauss() * jitter * 1.5, 0.5, sampleRate)
  }
  return asTrack([out], sampleRate)
}

function barOffset(firstBeat: number, expected: number, bpm: number) {
  const bar = 240 / bpm
  const difference = (((firstBeat - expected) % bar) + bar) % bar
  return Math.min(difference, bar - difference)
}

describe("analyzeBeats", () => {
  test.each([124, 126, 128, 140, 98])("finds %d BPM and the first downbeat of a four-on-the-floor track", (bpm) => {
    const grid = analyzeBeats(houseTrack({ bpm, seconds: 40 }))
    expect(grid).not.toBeNull()
    expect(grid!.bpm).toBe(bpm)
    expect(barOffset(grid!.firstBeat, 0, bpm)).toBeLessThan(0.01)
    expect(grid!.confidence).toBeGreaterThan(0.6)
    expect(grid!.loose).toBe(false)
  })

  test("finds a tempo between integers to within 0.05 BPM", () => {
    const grid = analyzeBeats(houseTrack({ bpm: 127.35, seconds: 60 }))
    expect(Math.abs(grid!.bpm - 127.35)).toBeLessThanOrEqual(0.05)
    expect(barOffset(grid!.firstBeat, 0, 127.35)).toBeLessThan(0.01)
  })

  test("places the grid on the first kick after an intro of silence or a pad", () => {
    for (const pad of [false, true]) {
      const grid = analyzeBeats(houseTrack({ bpm: 124, seconds: 40, start: 2.3, pad }))
      expect(grid!.bpm).toBe(124)
      expect(barOffset(grid!.firstBeat, 2.3, 124)).toBeLessThan(0.01)
      expect(grid!.firstBeat).toBeGreaterThanOrEqual(0)
      expect(grid!.firstBeat).toBeLessThan(240 / 124)
    }
  })

  test("keeps the grid through a breakdown with no kick or bass", () => {
    const grid = analyzeBeats(houseTrack({ bpm: 126, seconds: 90, start: 1.1, pad: true, breakdown: [12, 24] }))
    expect(grid!.bpm).toBe(126)
    expect(barOffset(grid!.firstBeat, 1.1, 126)).toBeLessThan(0.01)
  })

  test("reads a mono track at 48 kHz", () => {
    const grid = analyzeBeats(houseTrack({ bpm: 128, seconds: 30, sampleRate: 48_000, channels: 1, start: 0.5 }))
    expect(grid!.bpm).toBe(128)
    expect(barOffset(grid!.firstBeat, 0.5, 128)).toBeLessThan(0.01)
  })

  test("puts the beat on the kick, not on an offbeat hat and bass stab as tight as it", () => {
    const grid = analyzeBeats(offbeatTrack(128, 40, 0.3))
    expect(grid!.bpm).toBe(128)
    expect(barOffset(grid!.firstBeat, 0.3, 128)).toBeLessThan(0.01)
  })

  test("finds the tempo of a syncopated pattern when its strongest periodicity doesn't hold a grid", () => {
    const grid = analyzeBeats(syncopatedTrack())
    expect(grid?.bpm).toBe(144)
  })

  test("gives a band's steady but loose pulse an approximate grid, and says it is loose", () => {
    const grid = analyzeBeats(bandTrack(98, 60, 0.022))
    expect(grid).not.toBeNull()
    expect(grid!.loose).toBe(true)
    expect(Math.abs(grid!.bpm - 98)).toBeLessThan(0.1)
    expect(grid!.confidence).toBeGreaterThan(0)
    expect(grid!.confidence).toBeLessThan(0.25)
    const tight = analyzeBeats(bandTrack(98, 60, 0.005))
    expect(tight).toMatchObject({ bpm: 98, loose: false })
  })

  test("finds nothing in silence, white noise or a track under 8 seconds", () => {
    const sampleRate = 44_100
    const silence = new Float32Array(sampleRate * 20)
    expect(analyzeBeats(asTrack([silence, silence], sampleRate))).toBeNull()

    const random = seeded(7)
    const noise = Float32Array.from({ length: sampleRate * 30 }, () => (random() * 2 - 1) * 0.5)
    const noiseGrid = analyzeBeats(asTrack([noise], sampleRate))
    expect(noiseGrid === null || noiseGrid.confidence < 0.3).toBe(true)

    expect(analyzeBeats(houseTrack({ bpm: 124, seconds: 6 }))).toBeNull()
  })

  test("locks a six-minute stereo track to the exact tempo in a few hundred milliseconds", () => {
    const track = houseTrack({ bpm: 124, seconds: 360, start: 0.12 })
    analyzeBeats(houseTrack({ bpm: 124, seconds: 10 }))
    const started = performance.now()
    const grid = analyzeBeats(track)
    const elapsed = performance.now() - started
    console.info(`analyzeBeats: six minutes in ${elapsed.toFixed(0)} ms`)
    expect(grid!.bpm).toBe(124)
    expect(barOffset(grid!.firstBeat, 0.12, 124)).toBeLessThan(0.01)
    expect(elapsed).toBeLessThan(1500)
  })
})
