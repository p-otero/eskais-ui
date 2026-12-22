import { useRef, useState } from "react"
import type { StyleId } from "@eskais/character"
import type { Object3D } from "three"

import { ModelScan, type ModelScanStyle } from "@/components/ui/model-scan"

import { PhotoInput } from "./photo-input"
import { BeforeYouStart, ChosenPhoto } from "./photo-scan-notes"
import { canRetry, toModelScanProps } from "./scan-props"
import { usePhotoScan } from "./use-photo-scan"
import { usePhotos, type PhotoKind } from "./use-photos"
import type { CharacterScanState } from "@eskais/character/react"

const IDLE = "idle" satisfies CharacterScanState["status"]

const styles: readonly (ModelScanStyle & { value: StyleId })[] = [
  { value: "soft-toon", label: "Soft" },
  { value: "cel-outline", label: "Cel" },
  { value: "low-poly", label: "Low poly" },
  { value: "clay", label: "Clay" },
]

// The GLB names its style; this builds its materials before the first frame, loaded with the 3D chunk.
const styleModel = async (scene: Object3D) => (await import("@eskais/character/three")).styleCharacter(scene)

function downloadGlb(glb: Uint8Array) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(glb)], { type: "model/gltf-binary" }))
  const link = document.createElement("a")
  link.href = url
  link.download = "character.glb"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function PhotoScan() {
  const { photos, problem, choose, remove, reject } = usePhotos()
  const { state, start, restyle, reset } = usePhotoScan()
  const [style, setStyle] = useState<StyleId>("soft-toon")
  const [waving, setWaving] = useState(true)
  const stage = useRef<HTMLFieldSetElement>(null)

  const { face, body } = photos
  const idle = state.status === IDLE
  const pick = (kind: PhotoKind) => (file: File) => {
    stage.current?.focus({ preventScroll: true })
    void choose(kind, file)
  }
  const clear = (kind: PhotoKind) => () => {
    stage.current?.focus({ preventScroll: true })
    remove(kind)
  }
  const inputFor = (kind: PhotoKind) => ({
    problem: problem?.kind === kind ? problem.problem : undefined,
    onFile: pick(kind),
    onProblem: (reason: Parameters<typeof reject>[1]) => reject(kind, reason),
  })
  const run = () => {
    if (face) void start({ face: face.blob, body: body?.blob }, style)
  }

  return (
    <div className="grid w-full items-start gap-group sm:grid-cols-2">
      <fieldset ref={stage} tabIndex={-1} aria-label="Scan your photo" className="min-w-0 outline-none">
        {face ? (
          <ModelScan
            {...toModelScanProps(state, { face, body })}
            alt="Your photo"
            modelAlt="Your 3D character"
            // One shape for the whole run, tall enough for the character under the controls.
            aspectRatio={9 / 16}
            viewer={{
              onModelLoad: styleModel,
              // At rest it holds the first frame of idle: with no clip the skeleton is in its A-pose.
              clip: waving ? "wave" : "idle",
              onPlayingChange: (playing) => setWaving(playing !== false),
            }}
            labels={{ play: "Wave", start: "Make my character" }}
            styles={styles}
            selectedStyle={style}
            onStyleChange={(next) => {
              const chosen = styles.find(({ value }) => value === next)?.value ?? style
              setStyle(chosen)
              void restyle(chosen)
            }}
            onStart={run}
            onCancel={reset}
            onRetry={canRetry(state) ? run : undefined}
            onStartOver={reset}
            onDownload={() => state.character && downloadGlb(state.character.glb)}
          />
        ) : (
          <PhotoInput
            {...inputFor("face")}
            title="Face photo"
            description="One person, close up, facing the camera. It gives the face, the colours and the hair."
            cameraLabel="Take a face photo"
            camera="user"
            className="min-h-80"
          />
        )}
      </fieldset>
      <div className="flex min-w-0 flex-col gap-group">
        {idle && face ? <ChosenPhoto photo={face} title="Face photo" onRemove={clear("face")} /> : null}
        {idle && body ? <ChosenPhoto photo={body} title="Full-body photo" onRemove={clear("body")} /> : null}
        {idle && !body ? (
          <PhotoInput
            {...inputFor("body")}
            title="Full-body photo (optional)"
            description="Standing, from the front, arms a little out. It gives the build; without it the body is average."
            cameraLabel="Take a full-body photo"
            camera="environment"
          />
        ) : null}
        <BeforeYouStart />
        {state.character?.quality.warnings.map((warning) => (
          <p key={warning} className="text-body-sm text-muted-foreground">
            {warning}
          </p>
        ))}
      </div>
    </div>
  )
}
