import type { ScanErrorCode, ScanStage } from "@eskais/character"
import type { CharacterScanState } from "@eskais/character/react"

import {
  type ModelScanMask,
  type ModelScanPointGroup,
  type ModelScanProps,
  ModelScanStage,
} from "@/components/ui/model-scan"
import { modelViewerLabels } from "@/components/ui/model-viewer-labels"

import type { Photo } from "./photo"
import { PhotoKind } from "./use-photos"

const ScanStatus = {
  scanning: "scanning",
  done: "done",
  error: "error",
} as const satisfies Record<string, CharacterScanState["status"]>

type ScanPhotos = { face: Photo; body?: Photo }

// What a person reads per error code; the engine's own `message` is for logs.
const errorMessages: Record<ScanErrorCode, string> = {
  "no-face": "No face found. Use a close, well-lit photo that faces the camera.",
  "unreadable-image": "This photo can't be read. Use a JPEG, PNG or WebP.",
  unsupported: "This browser can't run the scanner. Use a current Chrome, Edge, Firefox or Safari.",
  "webgl2-unavailable": modelViewerLabels.unsupported,
  offline: "You're offline. Reconnect to download the scanner, then try again.",
  "asset-load": "The scanner didn't download: the connection or a blocker stopped it. Try again.",
  "asset-integrity": "The scanner's files didn't arrive intact. Try again.",
  worker: "The scanner stopped. Try again.",
  internal: "Something went wrong making the character. Try again.",
}

// A new run can't help in this browser.
const finalErrors: readonly ScanErrorCode[] = ["unsupported", "webgl2-unavailable"]

const isErrorCode = (code: unknown): code is ScanErrorCode =>
  typeof code === "string" && Object.hasOwn(errorMessages, code)

function errorCode(error: Error | null): ScanErrorCode {
  const code = error && "code" in error ? error.code : undefined
  return isErrorCode(code) ? code : "internal"
}

const stepText: Record<ScanStage, string> = {
  load: "Starting the scanner",
  "detect-face": "Finding your face",
  colors: "Reading your colours",
  "detect-body": "Finding your pose and outline",
  "fit-body": "Fitting your body",
  "fit-face": "Fitting your face",
  hair: "Choosing your hair",
  export: "Building your character",
}

const megabytes = (bytes: number) => String(Math.round(bytes / 1e6))

function statusText({ status, stage, download }: CharacterScanState) {
  if (status !== ScanStatus.scanning) return undefined
  if (download) return `Downloading ${megabytes(download.loaded)} of ${megabytes(download.total)} MB`
  return stepText[stage ?? "load"]
}

function scanStage({ status, model, weights }: CharacterScanState): ModelScanStage {
  if (status === ScanStatus.error) return "error"
  if (status === ScanStatus.done) return "ready"
  if (status !== ScanStatus.scanning) return "photo"
  if (weights) return "refining"
  return model ? "building" : "detecting"
}

/** The engine's state as ModelScan's props: each photo shows with its own landmarks and mask. */
function toModelScanProps(state: CharacterScanState, photos: ScanPhotos) {
  const { landmarks, masks, download, character, model, weights } = state
  const source = photos.body && (landmarks.body || model) ? "body" : "face"
  const photo = (source === PhotoKind.body && photos.body) || photos.face
  const points = landmarks[source]
  const mask = masks[source]
  const stage = scanStage(state)
  return {
    src: photo.url,
    width: photo.width,
    height: photo.height,
    stage,
    points: points ? ([{ source, points }] satisfies ModelScanPointGroup[]) : undefined,
    masks: mask ? ([{ source, ...mask }] satisfies ModelScanMask[]) : undefined,
    model: character ?? model ?? undefined,
    weights: weights ?? undefined,
    progress: download
      ? download.loaded / download.total
      : stage === ModelScanStage.refining
        ? state.progress
        : undefined,
    statusText: statusText(state),
    error: stage === ModelScanStage.error ? errorMessages[errorCode(state.error)] : undefined,
    expressions: stage === ModelScanStage.ready ? { mouthSmileLeft: 0.4, mouthSmileRight: 0.4 } : undefined,
  } satisfies Partial<ModelScanProps>
}

const canRetry = (state: CharacterScanState) => !finalErrors.includes(errorCode(state.error))

export { canRetry, errorMessages, toModelScanProps }
export type { ScanPhotos }
