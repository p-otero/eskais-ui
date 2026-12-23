import { analyzeBeats } from "@/components/ui/dj-booth-analysis"
import { readMap } from "@/components/ui/dj-booth-map"
import type { BeatRead, Reply } from "@/components/ui/dj-booth-reader"
import { hearVoice, type VoiceGrid } from "@/components/ui/dj-booth-voice"
import type { VoiceNetwork, VoiceSource } from "@/components/ui/dj-booth-voice-model"
import { isRecord } from "@/lib/narrow"

// Spec: the worker's side of `createBeatReader`, apart from the module that starts the worker: Turbopack (Next.js 16)
// never finishes a build where a worker's entry imports the module that creates that worker.

/** Finds a track's beat grid, the map of its bars and its waveform, here on this thread. */
function readHere(samples: Float32Array, sampleRate: number): BeatRead {
  const track = { sampleRate, length: samples.length, numberOfChannels: 1, getChannelData: () => samples }
  const grid = analyzeBeats(track)
  return grid ? { grid, ...readMap(track, grid) } : null
}

const isGrid = (value: unknown): value is VoiceGrid =>
  isRecord(value) &&
  typeof value.firstBeat === "number" &&
  typeof value.barSeconds === "number" &&
  typeof value.bars === "number" &&
  Array.isArray(value.phrases) &&
  Array.isArray(value.sections)

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "The voice model didn't load.")

const reply = (message: Reply, transfer: Transferable[] = []) => {
  self.postMessage(message, { transfer })
}

/**
 * Serves `createBeatReader` from inside a worker: finds the beat grid and the map of each track it is sent and answers
 * with them, or with null; loads the voice model when asked, reporting its progress, and listens to records with it
 * one at a time. The worker entry, `dj-booth-reader-worker.js`, only calls this.
 */
function serveBeatReader() {
  let network: Promise<VoiceNetwork> | null = null
  let hearing: Promise<unknown> = Promise.resolve()
  const load = (source: VoiceSource) => {
    if (network) return
    // Spec: one file failing settles the load while the others still download; their progress mustn't undo it.
    let settled = false
    network = import("@/components/ui/dj-booth-voice-model")
      .then((model) =>
        model.loadVoiceNetwork(source, (progress) => {
          if (!settled) reply({ id: 0, model: { phase: "loading", ...progress } })
        }),
      )
      .then(
        (ready) => {
          settled = true
          reply({ id: 0, model: { phase: "ready" } })
          return ready
        },
        (error: unknown) => {
          settled = true
          reply({ id: 0, model: { phase: "failed", reason: reasonOf(error) } })
          throw error
        },
      )
    network.catch(() => undefined)
  }
  const listen = async (samples: Float32Array, sampleRate: number, grid: VoiceGrid) => {
    if (!network) return null
    try {
      const frames = await (await network).hear(samples, sampleRate)
      return hearVoice(frames, grid)
    } catch {
      return null
    }
  }
  self.addEventListener("message", (event: MessageEvent<unknown>) => {
    const { data } = event
    if (!isRecord(data) || typeof data.id !== "number") return
    const { id } = data
    if (data.kind === "load" && isRecord(data.source)) {
      const { model, runtime } = data.source
      load({
        ...(typeof model === "string" ? { model } : {}),
        ...(typeof runtime === "string" ? { runtime } : {}),
      })
      return
    }
    if (!(data.samples instanceof Float32Array) || typeof data.sampleRate !== "number") {
      reply({ id, read: null, reading: null })
      return
    }
    const { samples, sampleRate } = data
    if (data.kind === "hear") {
      const grid = isGrid(data.grid) ? data.grid : null
      hearing = hearing.then(async () => {
        reply({ id, reading: grid ? await listen(samples, sampleRate, grid) : null })
      })
      return
    }
    const read = readHere(samples, sampleRate)
    reply({ id, read }, read ? [read.wave.low.buffer, read.wave.mid.buffer, read.wave.high.buffer] : [])
  })
}

export { readHere, serveBeatReader }
