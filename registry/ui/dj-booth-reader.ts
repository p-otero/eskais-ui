import type { BeatGrid } from "@/components/ui/dj-booth-analysis"
import type { Track } from "@/components/ui/dj-booth-engine"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import { readHere } from "@/components/ui/dj-booth-reader-service"
import { voiceGridOf, type VoiceReading } from "@/components/ui/dj-booth-voice"
import type { VoiceLoad, VoiceSource } from "@/components/ui/dj-booth-voice-model"
import type { TrackWave } from "@/components/ui/dj-booth-wave"
import { isRecord } from "@/lib/narrow"

/** Why a file didn't join the crate: the browser can't decode it, or no steady beat was found in it. */
export const ReadFailure = { unreadable: "unreadable", noBeat: "no-beat" } as const
export type ReadFailure = (typeof ReadFailure)[keyof typeof ReadFailure]

type ReadResult = { track: Track } | { file: File; failure: ReadFailure }

/**
 * What finding a track's beat came to: its grid, the map of its bars and its waveform for drawing, or null when no
 * steady beat was found.
 */
type BeatRead = { grid: BeatGrid; map: TrackMap; wave: TrackWave } | null

/** How far the voice model is. */
export const VoiceModelPhase = { none: "none", loading: "loading", ready: "ready", failed: "failed" } as const
export type VoiceModelPhase = (typeof VoiceModelPhase)[keyof typeof VoiceModelPhase]

/**
 * Where loading the voice model is: not asked for (or no worker to run it), loading so many bytes, ready, or failed
 * with why (offline, blocked, a file that isn't the pinned one, a runtime that won't start).
 */
type VoiceModelState =
  | { phase: typeof VoiceModelPhase.none }
  | { phase: typeof VoiceModelPhase.ready }
  | ({ phase: typeof VoiceModelPhase.loading } & VoiceLoad)
  | { phase: typeof VoiceModelPhase.failed; reason: string }

type BeatReader = {
  analyze: (samples: Float32Array, sampleRate: number) => Promise<BeatRead>
  /** Starts loading the voice model in the background; `onState` hears how it goes. */
  loadVoice: (source: VoiceSource, onState: (state: VoiceModelState) => void) => void
  /** Listens to a record for voices once the model is ready: null where it can't (no model, no worker, a failure). */
  hear: (samples: Float32Array, sampleRate: number, map: TrackMap) => Promise<VoiceReading | null>
  close: () => void
}

/** What the reader's worker answers: to a read, a listen, or with how loading the voice model goes. */
type Reply = { id: number; read?: BeatRead; reading?: VoiceReading | null; model?: VoiceModelState }

/** The file types `DjBooth` offers in its picker and takes in a drop. */
const audioTypes = ["audio/*", ".mp3", ".wav", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".aif", ".aiff"]

const titleOf = (name: string) => {
  const dot = name.lastIndexOf(".")
  const bare = dot > 0 ? name.slice(0, dot) : name
  return bare.replaceAll("_", " ").trim() || name
}

/** A record's channels mixed to one, as the beat, the map and the voice are read from. */
function monoOf(buffer: AudioBuffer) {
  const mono = new Float32Array(buffer.length)
  const share = 1 / buffer.numberOfChannels
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const samples = buffer.getChannelData(channel)
    for (let index = 0; index < mono.length; index += 1) mono[index]! += samples[index]! * share
  }
  return mono
}

// Perf: finding the beat and mapping the bars read every sample of the track, about 300 ms for six minutes, so they run
// in a worker where the browser can and the booth keeps playing smoothly while a folder of tracks is read. The voice
// model runs there too, after the map, so mixing never waits for it.
function startWorker(): Worker | null {
  if (typeof Worker !== "function") return null
  try {
    return new Worker(new URL("./dj-booth-reader-worker.js", import.meta.url), { type: "module" })
  } catch {
    return null
  }
}

const isReply = (data: unknown): data is Reply => isRecord(data) && typeof data.id === "number"

/**
 * Finds beat grids and maps in a worker, one track at a time, or on the page where a worker can't start; and, once
 * asked to load the voice model, listens to records for voices there. The worker starts on first use.
 */
function createBeatReader(): BeatReader {
  let worker: Worker | null | undefined
  let next = 1
  let onModel: ((state: VoiceModelState) => void) | null = null
  const waiting = new Map<number, (reply: Reply | null) => void>()
  const stop = (after: null | undefined) => {
    worker?.terminate()
    worker = after
    for (const settle of waiting.values()) settle(null)
    waiting.clear()
    onModel = null
  }
  // Spec: a closed reader starts its worker again on its next use; one whose worker failed reads on the page from then.
  const close = () => {
    stop(undefined)
  }
  const failed = () => {
    onModel?.({ phase: VoiceModelPhase.failed, reason: "The reader's worker stopped." })
    stop(null)
  }
  const running = () => {
    if (worker !== undefined) return worker
    worker = startWorker()
    worker?.addEventListener("message", (event: MessageEvent<unknown>) => {
      const { data } = event
      if (!isReply(data)) return
      if (data.model) onModel?.(data.model)
      const settle = waiting.get(data.id)
      waiting.delete(data.id)
      settle?.(data)
    })
    worker?.addEventListener("error", failed)
    return worker
  }
  const ask = (message: Record<string, unknown>, transfer: Transferable[]) => {
    const target = running()
    if (!target) return Promise.resolve(null)
    const id = next++
    return new Promise<Reply | null>((settle) => {
      waiting.set(id, settle)
      target.postMessage({ ...message, id }, { transfer })
    })
  }
  const analyze = async (samples: Float32Array, sampleRate: number) => {
    if (!running()) return readHere(samples, sampleRate)
    const answer = await ask({ kind: "read", samples, sampleRate }, [])
    return answer ? (answer.read ?? null) : readHere(samples, sampleRate)
  }
  const loadVoice = (source: VoiceSource, onState: (state: VoiceModelState) => void) => {
    const target = running()
    if (!target) {
      onState({ phase: VoiceModelPhase.none })
      return
    }
    onModel = onState
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage takes no origin
    target.postMessage({ kind: "load", id: 0, source })
  }
  const hear = async (samples: Float32Array, sampleRate: number, map: TrackMap) => {
    const answer = await ask({ kind: "hear", samples, sampleRate, grid: voiceGridOf(map) }, [samples.buffer])
    return answer?.reading ?? null
  }
  return { analyze, loadVoice, hear, close }
}

/**
 * Reads an audio file from this device into a record: decodes it at `sampleRate` and finds its tempo and first
 * downbeat. Nothing leaves the device.
 */
async function readTrack(file: File, sampleRate: number, reader: BeatReader): Promise<ReadResult> {
  let buffer: AudioBuffer
  try {
    const decoder = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate })
    buffer = await decoder.decodeAudioData(await file.arrayBuffer())
  } catch {
    return { file, failure: "unreadable" }
  }
  const read = await reader.analyze(monoOf(buffer), sampleRate)
  if (!read) return { file, failure: "no-beat" }
  const { grid, map, wave } = read
  return {
    track: {
      id: `file:${file.name}:${String(file.size)}:${String(file.lastModified)}`,
      title: titleOf(file.name),
      buffer,
      bpm: grid.bpm,
      firstBeat: grid.firstBeat,
      map,
      wave,
    },
  }
}

export { audioTypes, createBeatReader, monoOf, readTrack, titleOf }
export type { BeatRead, BeatReader, ReadResult, Reply, VoiceModelState }
