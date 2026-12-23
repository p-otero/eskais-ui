import { act, renderHook, waitFor } from "@testing-library/react"
import { expect, test, vi } from "vitest"

import type { Track } from "@/components/ui/dj-booth-engine"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import type { BeatReader, VoiceModelState } from "@/components/ui/dj-booth-reader"
import { voiceText, type VoiceReading } from "@/components/ui/dj-booth-voice"
import { useDjBoothVoice } from "@/components/ui/use-dj-booth-voice"

const mapOf = (bars: number): TrackMap => ({
  bpm: 124,
  firstBeat: 0,
  barSeconds: 240 / 124,
  grid: "tight",
  bars: Array.from({ length: bars }, () => ({
    low: 1,
    mid: 1,
    high: 1,
    loudness: 1,
    kick: true,
    bands: [],
    voice: null,
  })),
  phrases: [1],
  sections: [{ from: 1, to: bars, kind: "drop", energy: 1, kick: true }],
  events: [],
  key: null,
})

const buffer = {
  sampleRate: 48_000,
  length: 4,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(4),
} as unknown as AudioBuffer

const recordOf = (title: string): Track => ({
  id: title,
  title,
  bpm: 124,
  firstBeat: 0,
  buffer,
  map: mapOf(16),
})

function fakeReader(hear: BeatReader["hear"]) {
  let report: ((state: VoiceModelState) => void) | undefined
  const reader: BeatReader = {
    analyze: () => Promise.resolve(null),
    loadVoice: vi.fn((_source, onState: (state: VoiceModelState) => void) => {
      report = onState
    }),
    hear: vi.fn(hear),
    close: vi.fn(),
  }
  return {
    reader,
    report: (state: VoiceModelState) => {
      act(() => {
        report?.(state)
      })
    },
  }
}

const reading: VoiceReading = {
  voice: Array.from({ length: 16 }, (_, index) => (index >= 8 ? 0.9 : 0.1)),
  vocals: ["spoken"],
  genre: "house",
}

test("each record's map gains its voice once the model is ready, and the count follows", async () => {
  const records = [recordOf("Low Tide"), recordOf("Night Bus")]
  const { reader, report } = fakeReader(() => Promise.resolve(reading))
  const { result } = renderHook(() => useDjBoothVoice(reader, records, true))
  expect(reader.loadVoice).toHaveBeenCalledWith({}, expect.any(Function))
  report({ phase: "loading", loaded: 1_000_000, total: 12_000_000 })
  expect(result.current).toMatchObject({ model: { phase: "loading" }, maps: { done: 0, total: 2 } })
  report({ phase: "ready" })
  await waitFor(() => {
    expect(result.current.maps.done).toBe(2)
  })
  expect(reader.hear).toHaveBeenCalledTimes(2)
  expect(voiceText(records[0]!.map!)).toBe("9–16 spoken")
  expect(records[1]!.map!.genre).toBe("house")
})

test("a model that fails leaves every voice not measured, and the booth reads on", () => {
  const records = [recordOf("Low Tide")]
  const { reader, report } = fakeReader(() => Promise.resolve(reading))
  const { result } = renderHook(() => useDjBoothVoice(reader, records, { model: "https://models.test/voice.onnx" }))
  expect(reader.loadVoice).toHaveBeenCalledWith({ model: "https://models.test/voice.onnx" }, expect.any(Function))
  report({ phase: "failed", reason: "https://models.test/voice.onnx isn't the pinned file: its SHA-256 differs" })
  expect(result.current).toMatchObject({ model: { phase: "failed" }, maps: { done: 1, total: 1 } })
  expect(reader.hear).not.toHaveBeenCalled()
  expect(voiceText(records[0]!.map!)).toBe("not measured")
})

test("with voice off the model is never fetched", () => {
  const { reader } = fakeReader(() => Promise.resolve(reading))
  const { result } = renderHook(() => useDjBoothVoice(reader, [recordOf("Low Tide")], false))
  expect(reader.loadVoice).not.toHaveBeenCalled()
  expect(result.current).toMatchObject({ model: { phase: "none" }, maps: { done: 1, total: 1 } })
})

test("a record the worker couldn't hear keeps a voice that isn't measured", async () => {
  const records = [recordOf("Low Tide")]
  const { reader, report } = fakeReader(() => Promise.resolve(null))
  const { result } = renderHook(() => useDjBoothVoice(reader, records, true))
  report({ phase: "ready" })
  await waitFor(() => {
    expect(result.current.maps.done).toBe(1)
  })
  expect(voiceText(records[0]!.map!)).toBe("not measured")
})
