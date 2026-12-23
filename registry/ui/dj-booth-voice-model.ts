import type * as Ort from "onnxruntime-web/wasm"

import { logMel, melBands, melHop, melRate, resampleToMel } from "@/components/ui/dj-booth-mel"
import { frameSeconds, voiceModelClasses, type VoiceFrames } from "@/components/ui/dj-booth-voice"
import { stringOf } from "@/lib/narrow"

/**
 * Where the booth takes what it listens for voices with from, where it isn't its own: the model (`model`, a URL; by
 * default the weights it ships, in its own lazy chunk) and onnxruntime-web's wasm runtime (`runtime`, the folder that
 * holds `ort-wasm-simd-threaded.wasm`; by default the copy the app's bundler emits from `onnxruntime-web`). Each is
 * checked against its SHA-256 before it runs, so a copy served from anywhere else must be the same file.
 */
type VoiceSource = { model?: string; runtime?: string }

/** How far loading the voice model has come, in bytes of all its files. */
type VoiceLoad = { loaded: number; total: number }

/** The voice model, ready: it hears a mono record at any sample rate and answers with its frames. */
type VoiceNetwork = { hear: (samples: Float32Array, sampleRate: number) => Promise<VoiceFrames> }

type PinnedFile = { sha256: string; bytes: number }

/** The onnxruntime-web release `dj-booth` pins, which its runtime file must come from. */
const ortVersion = "1.24.1"

// Spec: EfficientAT's mn04_as (MIT), its classifier cut to the 21 classes the booth reads and its weights stored as
// int8 per output channel behind DequantizeLinear, which ONNX Runtime folds back to float32 when the session loads.
const pinned = {
  model: { sha256: "6808121e0b1e313115e5da4ff05907d234d48abf7cb32f9f0ec7637c7c4dbe4f", bytes: 832_859 },
  wasm: { sha256: "fd078a39438a65660fc6c9df8d42fc886b5bf2931d6dbdd8dc51a17b1221499f", bytes: 12_297_086 },
} as const satisfies Record<string, PinnedFile>

const runtimeFile = "ort-wasm-simd-threaded.wasm"

/**
 * The runtime's URL in the app's own build: bundlers (Vite, webpack, Turbopack) emit the file `onnxruntime-web`
 * exports and put its URL here. Read only while the booth listens for voices.
 */
const bundledRuntime = () => new URL("onnxruntime-web/ort-wasm-simd-threaded.wasm", import.meta.url).href

const cacheName = "eskais-dj-booth-voice"
const chunkColumns = 12_800
const contextColumns = 320
const columnsPerFrame = Math.round((frameSeconds * melRate) / melHop)
const silentRms = 1e-4

async function sha256Of(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function cacheOf() {
  if (typeof caches === "undefined") return null
  try {
    return await caches.open(cacheName)
  } catch {
    return null
  }
}

async function readBody(response: Response, onBytes: (bytes: number) => void) {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array(await response.arrayBuffer())
  const parts: Uint8Array[] = []
  let length = 0
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read a chunk at a time, in order
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    length += value.length
    onBytes(value.length)
  }
  const bytes = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

function bytesOfBase64(text: string) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function checked(bytes: Uint8Array<ArrayBuffer>, file: PinnedFile, name: string) {
  if ((await sha256Of(bytes)) !== file.sha256) throw new Error(`${name} isn't the pinned file: its SHA-256 differs`)
  return bytes
}

async function shippedModel(onBytes: (bytes: number) => void) {
  const { voiceModelBase64 } = await import("@/components/ui/dj-booth-voice-weights")
  const bytes = await checked(bytesOfBase64(voiceModelBase64), pinned.model, "The voice model")
  onBytes(bytes.length)
  return bytes
}

async function fetchPinned(url: string, file: PinnedFile, onBytes: (bytes: number) => void) {
  const cache = await cacheOf()
  const cached = await cache?.match(url)
  if (cached) {
    const bytes = new Uint8Array(await cached.arrayBuffer())
    if ((await sha256Of(bytes)) === file.sha256) {
      onBytes(file.bytes)
      return bytes
    }
    await cache?.delete(url)
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${String(response.status)}`)
  const bytes = await checked(await readBody(response, onBytes), file, url)
  await cache?.put(url, new Response(bytes)).catch(() => undefined)
  return bytes
}

function silentFrames(samples: Float32Array, frames: number) {
  const span = columnsPerFrame * melHop
  return Array.from({ length: frames }, (_, frame) => {
    let sum = 0
    const from = frame * span
    const to = Math.min(samples.length, from + span)
    for (let index = from; index < to; index++) sum += samples[index]! * samples[index]!
    return Math.sqrt(sum / Math.max(1, to - from) + 1e-12) < silentRms
  })
}

/**
 * The voice model as a network over a session of onnxruntime-web: resamples to 32 kHz, takes the log-mel and runs it
 * in 128-second chunks with 3.2 seconds either side, keeping each chunk's own frames.
 */
function createVoiceNetwork(ort: typeof Ort, session: Ort.InferenceSession): VoiceNetwork {
  const hear = async (samples: Float32Array, sampleRate: number): Promise<VoiceFrames> => {
    const signal = resampleToMel(samples, sampleRate)
    const { mel, columns } = logMel(signal)
    const frames = Math.ceil(columns / columnsPerFrame)
    const probs = new Float32Array(frames * voiceModelClasses)
    let frame = 0
    for (let start = 0; start < columns; start += chunkColumns) {
      const from = Math.max(0, start - contextColumns)
      const to = Math.min(columns, start + chunkColumns + contextColumns)
      const width = to - from
      const input = new Float32Array(melBands * width)
      for (let band = 0; band < melBands; band++) {
        input.set(mel.subarray(band * columns + from, band * columns + to), band * width)
      }
      // oxlint-disable-next-line no-await-in-loop -- one chunk at a time keeps a single chunk's tensors in memory
      const output = await session.run({ mel: new ort.Tensor("float32", input, [1, 1, melBands, width]) })
      const result = output.probs
      if (!result || result.type !== "float32" || !(result.data instanceof Float32Array)) {
        throw new Error("The voice model answered with no float32 probs")
      }
      const skip = Math.floor((start - from) / columnsPerFrame)
      const keep = Math.ceil((Math.min(start + chunkColumns, columns) - start) / columnsPerFrame)
      probs.set(
        result.data.subarray(skip * voiceModelClasses, (skip + keep) * voiceModelClasses),
        frame * voiceModelClasses,
      )
      frame += keep
    }
    silentFrames(signal, frames).forEach((silent, index) => {
      if (silent) probs.fill(0, index * voiceModelClasses, (index + 1) * voiceModelClasses)
    })
    return { probs, frames }
  }
  return { hear }
}

const sessionDeadlineMs = 30_000

const withDeadline = <T>(work: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`The voice model didn't open within ${String(ms / 1000)} s.`))
    }, ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(stringOf(error)))
      },
    )
  })

/** Opens the voice model in onnxruntime-web, its quantized weights folded to float32 as it loads. */
const openSession = (ort: typeof Ort, model: Uint8Array) =>
  ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
    extra: { session: { disable_quant_qdq: "1" } },
  })

/**
 * Loads the voice model where the booth reads its records (a worker): the model the booth ships (or `source.model`)
 * and onnxruntime-web's wasm runtime from the app's build (or `source.runtime`), each checked, then opens a session on
 * the wasm backend with onnxruntime-web's own glue. Throws on any failure.
 */
async function loadVoiceNetwork(source: VoiceSource, onLoad: (load: VoiceLoad) => void): Promise<VoiceNetwork> {
  const folder =
    source.runtime === undefined ? null : source.runtime.endsWith("/") ? source.runtime : `${source.runtime}/`
  const total = pinned.model.bytes + pinned.wasm.bytes
  let loaded = 0
  const onBytes = (bytes: number) => {
    loaded += bytes
    onLoad({ loaded: Math.min(loaded, total), total })
  }
  onLoad({ loaded, total })
  const [model, wasm] = await Promise.all([
    source.model === undefined ? shippedModel(onBytes) : fetchPinned(source.model, pinned.model, onBytes),
    fetchPinned(folder === null ? bundledRuntime() : `${folder}${runtimeFile}`, pinned.wasm, onBytes),
  ])
  const ort = await import("onnxruntime-web/wasm")
  // Spec: handed the runtime's bytes and one thread, onnxruntime-web runs the glue its bundle carries and never looks
  // for a file next to itself, which a bundled chunk doesn't have.
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = wasm
  return createVoiceNetwork(ort, await withDeadline(openSession(ort, model), sessionDeadlineMs))
}

export { bundledRuntime, bytesOfBase64, createVoiceNetwork, loadVoiceNetwork, openSession, ortVersion, pinned }
export type { VoiceLoad, VoiceNetwork, VoiceSource }
