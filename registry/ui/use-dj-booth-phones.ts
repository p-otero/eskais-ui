import { useCallback, useState, useSyncExternalStore } from "react"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { PhonesRoute, type PhonesOutput } from "@/components/ui/dj-booth-graph"
import { isRecord } from "@/lib/narrow"

/** An audio output the phones can play on: its id and the name the system gives it, empty until the browser shares it. */
type AudioOutput = { id: string; label: string }

/** Where the phones play, what outputs there are, and whether this browser can send sound to one of them. */
type DjBoothPhones = {
  route: PhonesOutput
  outputs: readonly AudioOutput[]
  /** Whether this browser plays to a chosen output (`setSinkId`): Chrome, Edge and Firefox, not Safari. */
  canChoose: boolean
  /** Whether the outputs are named; until then, `find` asks the browser to name them. */
  named: boolean
  failed: boolean
  choose: (route: PhonesOutput) => void
  find: () => void
}

const off: PhonesOutput = { kind: PhonesRoute.none }

// Spec: `mediaDevices` exists only in a secure context (https or localhost).
const canChooseOutput = () =>
  typeof HTMLMediaElement === "function" &&
  "setSinkId" in HTMLMediaElement.prototype &&
  typeof navigator !== "undefined" &&
  "mediaDevices" in navigator

const neverChanges = () => () => {}

// Spec: a browser lists the system's current outputs under these ids too, and an empty one before permission.
const unnamedOutputs: ReadonlySet<string> = new Set(["", "default", "communications"])

async function listOutputs(): Promise<AudioOutput[]> {
  if (typeof navigator === "undefined" || !("mediaDevices" in navigator)) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((device) => device.kind === "audiooutput" && !unnamedOutputs.has(device.deviceId))
    .map((device) => ({ id: device.deviceId, label: device.label }))
}

const noOutputs: readonly AudioOutput[] = []
let knownOutputs = noOutputs
const outputListeners = new Set<() => void>()

function refreshOutputs() {
  listOutputs().then(
    (found) => {
      knownOutputs = found
      for (const listener of outputListeners) listener()
    },
    () => {},
  )
}

function subscribeOutputs(listener: () => void) {
  if (!canChooseOutput()) return () => {}
  const { mediaDevices } = navigator
  outputListeners.add(listener)
  if (outputListeners.size === 1) mediaDevices.addEventListener("devicechange", refreshOutputs)
  refreshOutputs()
  return () => {
    outputListeners.delete(listener)
    if (outputListeners.size === 0) mediaDevices.removeEventListener("devicechange", refreshOutputs)
  }
}

const readOutputs = () => knownOutputs
const readNoOutputs = () => noOutputs

const hasSelectAudioOutput = (devices: unknown): devices is { selectAudioOutput: () => Promise<MediaDeviceInfo> } =>
  isRecord(devices) && typeof devices.selectAudioOutput === "function"

// Spec: browsers list one unnamed output per kind until a page has media access. Firefox's output picker names the one
// chosen; elsewhere a microphone request is the only way to get the names, stopped at once so nothing is recorded.
async function nameOutputs(): Promise<string | null> {
  const devices: unknown = navigator.mediaDevices
  if (hasSelectAudioOutput(devices)) {
    const picked = await devices.selectAudioOutput()
    return picked.deviceId
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  for (const track of stream.getTracks()) track.stop()
  return null
}

/**
 * The phones' output on a `DjBooth`'s engine: off, the right channel of a split cable, or another audio output (a USB
 * sound card, a headset) where the browser can play to one. The list follows devices as they're plugged in.
 */
function useDjBoothPhones(engine: DjEngine | null): DjBoothPhones {
  const [route, setRoute] = useState<PhonesOutput>(off)
  const outputs = useSyncExternalStore(subscribeOutputs, readOutputs, readNoOutputs)
  const [failed, setFailed] = useState(false)
  const canChoose = useSyncExternalStore(neverChanges, canChooseOutput, () => false)

  const choose = useCallback(
    (next: PhonesOutput) => {
      if (!engine) return
      setRoute(next)
      setFailed(false)
      engine.route(next).catch(() => {
        setFailed(true)
        setRoute(off)
        void engine.route(off)
      })
    },
    [engine],
  )

  const find = useCallback(() => {
    nameOutputs().then(
      (picked) => {
        refreshOutputs()
        if (picked) choose({ kind: PhonesRoute.device, id: picked })
      },
      () => {},
    )
  }, [choose])

  const named = outputs.length > 0 && outputs.every((output) => output.label !== "")
  return { route, outputs, canChoose, named, failed, choose, find }
}

export { useDjBoothPhones }
export type { AudioOutput, DjBoothPhones }
