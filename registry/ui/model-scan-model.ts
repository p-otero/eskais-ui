import type { ModelViewerSource } from "@/components/ui/model-viewer"

/**
 * A model as an engine sends it: the GLB (bytes or a URL) and its target names. A new one (a refined character) fades
 * in over the last, or replaces it at once when it looks the same, keeping its weights.
 */
type ModelScanModel = { glb: ArrayBuffer | Uint8Array | string; targetNames?: readonly string[] }

const isScanModel = (model: ModelViewerSource | ModelScanModel): model is ModelScanModel =>
  typeof model === "object" && "glb" in model

export { isScanModel }
export type { ModelScanModel }
