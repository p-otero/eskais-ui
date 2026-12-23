import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"

import type { Track } from "@/components/ui/dj-booth-engine"
import { titleOf } from "@/components/ui/dj-booth-reader"
import { useDjBoothMusic } from "@/components/ui/use-dj-booth-music"

const sampleRate = 22050

function beat(bpm: number, seconds: number) {
  const samples = new Float32Array(sampleRate * seconds)
  const period = Math.round((60 / bpm) * sampleRate)
  for (let start = 0; start < samples.length; start += period) {
    let phase = 0
    for (let index = 0; index < 0.25 * sampleRate && start + index < samples.length; index++) {
      const time = index / sampleRate
      phase += (2 * Math.PI * (50 + 100 * Math.exp(-time / 0.03))) / sampleRate
      samples[start + index] = 0.9 * Math.exp(-time / 0.1) * Math.sin(phase)
    }
  }
  return samples
}

const bufferOf = (samples: Float32Array) => ({
  sampleRate,
  length: samples.length,
  duration: samples.length / sampleRate,
  numberOfChannels: 1,
  getChannelData: () => samples,
})

class FakeDecoder {
  decodeAudioData(data: ArrayBuffer) {
    const text = new TextDecoder().decode(data)
    if (text === "beat") return Promise.resolve(bufferOf(beat(124, 20)))
    if (text === "drone") return Promise.resolve(bufferOf(new Float32Array(sampleRate * 20).fill(0.1)))
    return Promise.reject(new Error("unknown format"))
  }
}

const file = (name: string, body: string) => new File([body], name, { type: "audio/wav" })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a person's own music", () => {
  test("titles come from the file name", () => {
    expect(titleOf("Deep_House_Groove.mp3")).toBe("Deep House Groove")
    expect(titleOf(".wav")).toBe(".wav")
  })

  test("files join the crate with their tempo, and the ones it can't use are said why", async () => {
    vi.stubGlobal("OfflineAudioContext", FakeDecoder)
    const crate: Track[] = []
    const { result } = renderHook(() => useDjBoothMusic(crate, sampleRate))

    act(() => {
      result.current.add([file("My_Groove.wav", "beat"), file("Drone.wav", "drone"), file("Notes.wav", "text")])
    })
    expect(result.current.status).toEqual({ phase: "reading", count: 3 })

    await waitFor(() => {
      expect(result.current.status.phase).toBe("done")
    })
    expect(result.current.status).toEqual({
      phase: "done",
      added: ["My Groove"],
      failed: [
        { name: "Drone.wav", failure: "no-beat", reason: "has no steady beat to mix on" },
        { name: "Notes.wav", failure: "unreadable", reason: "isn't audio this browser can decode" },
      ],
    })
    const [track] = result.current.tracks
    expect(track?.title).toBe("My Groove")
    expect(track?.bpm).toBeCloseTo(124, 0)
  })

  test("a file added twice joins once, and a title the crate has gets a number", async () => {
    vi.stubGlobal("OfflineAudioContext", FakeDecoder)
    const crate: Track[] = [
      { id: "loop", title: "Groove", buffer: { duration: 8 } as AudioBuffer, bpm: 120, firstBeat: 0 },
    ]
    const { result } = renderHook(() => useDjBoothMusic(crate, sampleRate))

    act(() => {
      result.current.add([file("Groove.wav", "beat")])
      result.current.add([file("Groove.wav", "beat")])
    })
    await waitFor(() => {
      expect(result.current.status.phase).toBe("done")
    })
    expect(result.current.tracks.map((track) => track.title)).toEqual(["Groove (2)"])
  })
})
