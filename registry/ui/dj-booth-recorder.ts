import type { DjEngine } from "@/components/ui/dj-booth-engine"

/** A finished recording of the set: a URL to download it from, the file name it saves under, and its length. */
type Recording = { url: string; name: string; seconds: number }

/** Whether a recorder is recording. */
export const RecorderPhase = { idle: "idle", recording: "recording" } as const
export type RecorderPhase = (typeof RecorderPhase)[keyof typeof RecorderPhase]

/** Whether the master is being recorded, since when (wall clock, ms), and the last finished recording. */
type RecorderState =
  | { phase: typeof RecorderPhase.idle; recording: Recording | null }
  | { phase: typeof RecorderPhase.recording; since: number; recording: Recording | null }

type BoothRecorder = {
  /** Whether this browser can record the master at all. */
  supported: boolean
  state: () => RecorderState
  subscribe: (changed: () => void) => () => void
  /** Starts recording `engine`'s master; false when it already records or the browser can't. */
  start: (engine: DjEngine) => boolean
  /** Stops recording; false when nothing records. The recording follows in `state` once the file is written. */
  stop: () => boolean
  /** Drops a recording in progress and the last file. The recorder still works after it, as a remount needs. */
  dispose: () => void
}

// Spec: AAC in MP4 opens everywhere (Safari records only it); Chrome and Firefox record Opus in WebM.
const preferredTypes = [
  { mimeType: "audio/mp4;codecs=mp4a.40.2", extension: "m4a" },
  { mimeType: "audio/mp4", extension: "m4a" },
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/webm", extension: "webm" },
] as const

const supportsRecording = () =>
  typeof MediaRecorder === "function" && typeof MediaRecorder.isTypeSupported === "function"

function formatOf() {
  return preferredTypes.find((type) => MediaRecorder.isTypeSupported(type.mimeType)) ?? null
}

const pad = (value: number) => String(value).padStart(2, "0")

/** A file name that sorts by when the set was played: `dj-booth-set-2026-12-18-2130.m4a`. */
function fileName(started: Date, extension: string) {
  const day = `${String(started.getFullYear())}-${pad(started.getMonth() + 1)}-${pad(started.getDate())}`
  return `dj-booth-set-${day}-${pad(started.getHours())}${pad(started.getMinutes())}.${extension}`
}

/** Records the booth's master to a compressed audio file in the browser, with `MediaRecorder`. Nothing is uploaded. */
function createBoothRecorder(): BoothRecorder {
  let current: RecorderState = { phase: RecorderPhase.idle, recording: null }
  let session: { recorder: MediaRecorder; discard: () => void } | null = null
  const listeners = new Set<() => void>()
  const set = (next: RecorderState) => {
    current = next
    for (const listener of listeners) listener()
  }
  const forget = () => {
    if (current.recording) URL.revokeObjectURL(current.recording.url)
  }

  return {
    supported: supportsRecording(),
    state: () => current,
    subscribe: (changed) => {
      listeners.add(changed)
      return () => {
        listeners.delete(changed)
      }
    },
    start(engine) {
      if (session || !supportsRecording()) return false
      const format = formatOf()
      const tap = engine.tap()
      const recorder = new MediaRecorder(tap.stream, format ? { mimeType: format.mimeType } : undefined)
      const chunks: Blob[] = []
      const since = Date.now()
      const extension = format?.extension ?? "webm"
      let discarded = false
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      })
      recorder.addEventListener("stop", () => {
        tap.close()
        if (discarded) return
        forget()
        const blob = new Blob(chunks, { type: recorder.mimeType || format?.mimeType || "audio/webm" })
        const recording = {
          url: URL.createObjectURL(blob),
          name: fileName(new Date(since), extension),
          seconds: Math.round((Date.now() - since) / 1000),
        }
        set({ phase: RecorderPhase.idle, recording })
      })
      recorder.start(1000)
      session = {
        recorder,
        discard: () => {
          discarded = true
        },
      }
      set({ phase: RecorderPhase.recording, since, recording: current.recording })
      return true
    },
    stop() {
      if (!session) return false
      const { recorder } = session
      session = null
      recorder.stop()
      return true
    },
    dispose() {
      session?.discard()
      session?.recorder.stop()
      session = null
      forget()
      set({ phase: RecorderPhase.idle, recording: null })
    },
  }
}

export { createBoothRecorder, fileName }
export type { BoothRecorder, RecorderState, Recording }
