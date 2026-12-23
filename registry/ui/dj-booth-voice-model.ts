import { logMel, melBands, melColumnsOf, melHop, resampleToMel, type Slices } from "@/components/ui/dj-booth-mel"
import { voiceModelClasses, type VoiceFrames } from "@/components/ui/dj-booth-voice"
import { columnsPerAnswer, readVoiceNet, runVoiceNet, type VoiceNet } from "@/components/ui/dj-booth-voice-net"

/** The voice model, ready: it hears a mono record at any sample rate and answers with its frames. */
type VoiceNetwork = { hear: (samples: Float32Array, sampleRate: number) => Promise<VoiceFrames> }

const chunkColumns = 12_800
const contextColumns = 320
const melSliceColumns = 512
const silentRms = 1e-4
const sliceMs = 12

function bytesOfBase64(text: string) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function silentFrames(samples: Float32Array, frames: number) {
  const span = columnsPerAnswer * melHop
  return Array.from({ length: frames }, (_, frame) => {
    let sum = 0
    const from = frame * span
    const to = Math.min(samples.length, from + span)
    for (let index = from; index < to; index++) sum += samples[index]! * samples[index]!
    return Math.sqrt(sum / Math.max(1, to - from) + 1e-12) < silentRms
  })
}

function* melOf(signal: Float32Array, from: number, to: number): Slices<Float32Array> {
  const mel = new Float32Array((to - from) * melBands)
  for (let at = from; at < to; at += melSliceColumns) {
    mel.set(logMel(signal, at, Math.min(to, at + melSliceColumns)), (at - from) * melBands)
    yield
  }
  return mel
}

// Spec: the network was measured in chunks of 128 seconds with 3.2 seconds either side, which its squeeze gates average
// over, so other chunks give other answers. A frame of digital silence hears nothing.
function* hearRecord(net: VoiceNet, samples: Float32Array, sampleRate: number): Slices<VoiceFrames> {
  const signal = yield* resampleToMel(samples, sampleRate)
  const columns = melColumnsOf(signal.length)
  const frames = Math.ceil(columns / columnsPerAnswer)
  const probs = new Float32Array(frames * voiceModelClasses)
  for (let start = 0; start < columns; start += chunkColumns) {
    const from = Math.max(0, start - contextColumns)
    const to = Math.min(columns, start + chunkColumns + contextColumns)
    const heard = yield* runVoiceNet(net, yield* melOf(signal, from, to), to - from)
    const skip = (start - from) / columnsPerAnswer
    const keep = Math.ceil((Math.min(start + chunkColumns, columns) - start) / columnsPerAnswer)
    probs.set(
      heard.subarray(skip * voiceModelClasses, (skip + keep) * voiceModelClasses),
      (start / columnsPerAnswer) * voiceModelClasses,
    )
  }
  silentFrames(signal, frames).forEach((silent, index) => {
    if (silent) probs.fill(0, index * voiceModelClasses, (index + 1) * voiceModelClasses)
  })
  return { probs, frames }
}

// Perf: a message to itself lets the worker take what waits for it, a record to read before anything, without the 4 ms
// browsers add to nested timers.
function createPause() {
  const { port1, port2 } = new MessageChannel()
  port1.start()
  return {
    wait: () =>
      new Promise<void>((resume) => {
        port1.addEventListener(
          "message",
          () => {
            resume()
          },
          { once: true },
        )
        port2.postMessage(null)
      }),
    end: () => {
      port1.close()
    },
  }
}

async function inSlices<T>(work: Slices<T>): Promise<T> {
  const pause = createPause()
  let until = performance.now() + sliceMs
  for (;;) {
    const step = work.next()
    if (step.done) {
      pause.end()
      return step.value
    }
    if (performance.now() < until) continue
    // oxlint-disable-next-line no-await-in-loop -- the work goes on where it stopped, a slice after another
    await pause.wait()
    until = performance.now() + sliceMs
  }
}

/** Reads the voice model from its weights (`readVoiceNet`'s file). */
function createVoiceNetwork(weights: Uint8Array<ArrayBuffer>): VoiceNetwork {
  const net = readVoiceNet(weights)
  return { hear: (samples, sampleRate) => inSlices(hearRecord(net, samples, sampleRate)) }
}

/** Loads the voice model the booth ships, which only a booth that listens does. */
async function loadVoiceNetwork(): Promise<VoiceNetwork> {
  const { voiceWeightsBase64 } = await import("@/components/ui/dj-booth-voice-weights")
  return createVoiceNetwork(bytesOfBase64(voiceWeightsBase64))
}

export { bytesOfBase64, createVoiceNetwork, loadVoiceNetwork }
export type { VoiceNetwork }
