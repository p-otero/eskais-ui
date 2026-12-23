import { slipGrip } from "@/components/ui/dj-booth-platter"
import { cutGroove, riaa } from "@/components/ui/dj-booth-riaa"
import { isRecord } from "@/lib/narrow"

/** Seconds of the audio clock, or from now, and where the hand has the record then. */
type PathPoint = readonly [number, number]

/** A record let go: when, where and at how many times its own speed. */
type Freed = { time: number; position: number; speed: number }

type Take = {
  buffer: AudioBuffer
  /** When the needle takes over from the record's own playback, and where the record is and how fast it goes then. */
  at: number
  position: number
  speed: number
  /** 0 smooths a hand's steps, 1 follows a drawn path without falling behind. */
  lead: 0 | 1
  path: readonly PathPoint[]
}

const chunkFrames = 24_000
const guardFrames = 4
const reachSeconds = 1.25
const handoverSeconds = 0.012

/** Loads the needle's audio worklet into `context`; false where the browser or the page doesn't allow one. */
async function loadStylus(context: AudioContext): Promise<boolean> {
  // Spec: browsers offer audio worklets only to pages on https or localhost.
  if (!("audioWorklet" in context) || typeof AudioWorkletNode !== "function") return false
  try {
    await context.audioWorklet.addModule(new URL("./dj-booth-stylus-worklet.js", import.meta.url))
    return true
  } catch {
    return false
  }
}

const isFreed = (data: unknown): data is Freed & { id: number } =>
  isRecord(data) &&
  typeof data["id"] === "number" &&
  typeof data["time"] === "number" &&
  typeof data["position"] === "number" &&
  typeof data["speed"] === "number"

type StylusSetup = {
  context: AudioContext
  /** Where the deck plays into. */
  input: AudioNode
  /** Makes the needle's `rate` follow the platter's speed; returns how to stop. */
  follow: (rate: AudioParam) => () => void
  onFree: (freed: Freed) => void
}

/**
 * A deck's needle while a hand moves its record: it takes over from the record's own playback, plays the groove
 * wherever the hand puts it, and says when the record is let go. The groove is cut here, a second or so around the
 * hand, and sent to the audio thread as the record moves.
 */
function createStylus({ context, input, follow, onFree }: StylusSetup) {
  const node = new AudioWorkletNode(context, "dj-booth-stylus", {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { chunkFrames, guardFrames, grip: slipGrip, playback: riaa(context.sampleRate).playback },
  })
  const level = context.createGain()
  level.gain.value = 0
  node.connect(level).connect(input)
  const rate = node.parameters.get("rate")
  const unfollow = rate ? follow(rate) : () => {}
  const sent = new Set<number>()
  let buffer: AudioBuffer | null = null
  let upAt = 0
  let endsAt = Number.NEGATIVE_INFINITY
  let release = 0

  const send = (message: unknown, moved: Transferable[] = []) => {
    node.port.postMessage(message, moved)
  }
  node.port.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    if (isFreed(data) && data.id === release) onFree(data)
  })
  node.port.start()

  const cutAndSend = (from: number, to: number) => {
    if (!buffer) return
    const { cutting } = riaa(buffer.sampleRate)
    const last = Math.floor(Math.max(0, buffer.length - 1) / chunkFrames)
    const first = Math.max(0, Math.floor((Math.min(from, to) * buffer.sampleRate) / chunkFrames))
    const end = Math.min(last, Math.floor((Math.max(from, to) * buffer.sampleRate) / chunkFrames))
    for (let index = first; index <= end; index += 1) {
      if (sent.has(index)) continue
      sent.add(index)
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) =>
        cutGroove(
          buffer!.getChannelData(channel),
          index * chunkFrames - guardFrames,
          chunkFrames + guardFrames * 2,
          cutting,
        ),
      )
      send(
        { type: "chunk", index, channels },
        channels.map((channel) => channel.buffer),
      )
    }
  }

  return {
    /** Has the groove from `from` to `to`, in seconds of the record, ready under the needle. */
    bring: cutAndSend,
    /** Takes the record at `at`, moving it along `path`. */
    take({ buffer: record, at, position, speed, lead, path }: Take) {
      const fresh = buffer !== record || context.currentTime >= endsAt
      buffer = record
      endsAt = Number.POSITIVE_INFINITY
      release += 1
      send({ type: "begin", fresh, at, position, speed, lead, rate: record.sampleRate, path })
      level.gain.cancelScheduledValues(context.currentTime)
      if (fresh) {
        sent.clear()
        level.gain.setValueAtTime(0, at)
        upAt = at + handoverSeconds
        level.gain.linearRampToValueAtTime(1, upAt)
      } else level.gain.setValueAtTime(1, context.currentTime)
      cutAndSend(position - reachSeconds, position + reachSeconds)
    },
    /** Moves the held record along `path`, its times counted from now. */
    move(path: readonly PathPoint[]) {
      const position = path.at(-1)?.[1]
      if (position === undefined) return
      send({ type: "hand", path })
      cutAndSend(position - reachSeconds, position + reachSeconds)
    },
    /** Lets the record go once its path ends; `onFree` says when and where. */
    letGo() {
      release += 1
      send({ type: "letGo", id: release })
    },
    /** Fades the needle out from `at`, where the record's own playback takes over again. */
    end(at: number) {
      if (context.currentTime >= endsAt) return
      endsAt = at + handoverSeconds
      release += 1
      level.gain.cancelScheduledValues(Math.max(context.currentTime, upAt + 1 / context.sampleRate))
      level.gain.setValueAtTime(1, at)
      level.gain.linearRampToValueAtTime(0, endsAt)
      send({ type: "end", at: endsAt })
    },
    dispose() {
      unfollow()
      node.port.close()
      node.disconnect()
      level.disconnect()
    },
  }
}

type Stylus = ReturnType<typeof createStylus>

export { createStylus, handoverSeconds, loadStylus }
export type { Freed, PathPoint, Stylus }
