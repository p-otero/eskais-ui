"use client"

import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { useId, useImperativeHandle, useMemo, type ReactNode, type Ref } from "react"
import { CircleAlertIcon, PlayIcon, RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { modelViewerLabels, type ModelViewerLabels } from "@/components/ui/model-viewer-labels"
import {
  clampNumber,
  type ModelViewerBounds,
  type ModelViewerExpressions,
  type ModelViewerFraming,
  ModelViewerStatus,
  type ModelViewerView,
  modelViewerViews,
  type ModelViewerWeights,
} from "@/components/ui/model-viewer-math"
import {
  modelViewer,
  type ModelViewerControlsState,
  type ModelViewerHandle,
  type ModelViewerOptions,
} from "@/components/ui/model-viewer-primitive"
import {
  ModelViewerOptionPicker,
  type ModelViewerBody,
  type ModelViewerBodyProps,
} from "@/components/ui/model-viewer-option-picker"
import type { ModelViewerMaterial } from "@/components/ui/model-viewer-rig"
import { NativeSelect } from "@/components/ui/native-select"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Toggle } from "@/components/ui/toggle"
import type {
  ModelViewerLoadInfo,
  ModelViewerModelLoad,
  ModelViewerSource,
} from "@/components/ui/use-model-viewer-scene"
import type { ModelViewerSceneProps } from "@/components/ui/model-viewer-scene"
import { loadScene, useModelViewerModule } from "@/components/ui/use-model-viewer-module"
import { useModelViewerControls } from "@/components/ui/use-model-viewer-controls"
import { cnState, mergeStyleVars } from "@/lib/utils"

const {
  Stage: ModelViewerStage,
  Poster: ModelViewerPoster,
  Canvas: ModelViewerCanvas,
  Message: ModelViewerMessage,
  Controls: ModelViewerControls,
} = createParts(modelViewer, {
  stage: "div",
  poster: "div",
  canvas: "div",
  message: "p",
  controls: "div",
})

/** Starts loading the three.js scene before a viewer needs it, like on hover over a link to a page with one. */
function preloadModelViewer() {
  return loadScene().then(() => undefined)
}

function ModelViewerSceneSlot(props: ModelViewerSceneProps) {
  const { handle, onError } = props
  const loaded = useModelViewerModule((error) => {
    handle.api.failed()
    onError?.(error)
  })
  return loaded ? <loaded.ModelViewerScene {...props} /> : null
}

export const ModelViewerBackground = { surface: "surface", transparent: "transparent" } as const
export type ModelViewerBackground = (typeof ModelViewerBackground)[keyof typeof ModelViewerBackground]

type ModelViewerProps = Omit<PartProps<"div">, "children" | "onLoad" | "onError"> &
  ModelViewerBodyProps &
  Pick<
    ModelViewerOptions,
    | "view"
    | "defaultView"
    | "onViewChange"
    | "clip"
    | "defaultClip"
    | "onClipChange"
    | "playing"
    | "defaultPlaying"
    | "onPlayingChange"
  > & {
    /** The glTF or GLB: a URL, its bytes, or a loaded scene. Leave it out until there is one. */
    model?: ModelViewerSource
    /** Describes the model, and names the stage. Required: the stage is an image to assistive tech. */
    alt: string
    /** An image of the model, shown until it has loaded and wherever WebGL isn't available. */
    poster?: string
    /** A visible text alternative under the stage, which the stage points at. */
    summary?: ReactNode
    /** The stage's width over its height. */
    aspectRatio?: number
    /** What the camera fits: the whole model, or a sphere of it in its own units, like a face. */
    framing?: ModelViewerFraming
    /** Repeats the clip; off plays it once and holds its last pose. On by default. */
    loop?: boolean
    /** The clip's speed, 1 by default. */
    speed?: number
    /**
     * Morph target weights, eased inside the render loop with no React render per frame: a `Float32Array` (or
     * numbers) aligned with `targetNames`, or a map by name. Names are the GLB's (`extras.targetNames`). A GLB that
     * stores its targets scaled names the multipliers in `extras.targetScales`, and each weight is multiplied by its
     * target's before it reaches the mesh.
     */
    weights?: ModelViewerWeights
    /**
     * `weights` come already multiplied by the GLB's `extras.targetScales`, as an engine that wrote the GLB may send
     * them, and reach the mesh as they are. Expressions are multiplied either way.
     */
    scaledWeights?: boolean
    /** The order aligned `weights` follow; the GLB's own `extras.targetNames` by default. */
    targetNames?: readonly string[]
    /** Expression weights by ARKit name (`mouthSmileLeft`), written to the `expr.<name>` targets over `weights`. */
    expressions?: ModelViewerExpressions
    material?: ModelViewerMaterial
    /** `surface` draws the stage's own background; `transparent` shows what's behind it. */
    background?: ModelViewerBackground
    /** Turns the model slowly while nobody drags it: true for 20° a second, or degrees a second. Never under reduced motion. */
    autoRotate?: boolean | number
    /**
     * `true` (the default): the control bar under the stage, and drag, wheel, pinch and keys on it. `"gestures"`:
     * drag, wheel, pinch and keys without the bar, for controls of your own (`handleRef`, `useModelViewerControls`).
     * `false`: a still stage that takes no focus.
     */
    controls?: boolean | "gestures"
    /** A grid floor and a contact shadow under the model's feet, in the theme's colours. */
    floor?: boolean
    /** The viewer's handle once it mounts: its state, `subscribe`, and `api` to drive it from controls of your own. */
    handleRef?: Ref<ModelViewerHandle | null>
    /** Loads the scene once the stage nears the viewport; false holds it back. */
    load?: boolean
    /** Content over the canvas, inside the stage. */
    overlay?: ReactNode
    /** three.js content inside the canvas, from a module of your own; it reads the model from `ModelViewerSceneContext`. */
    sceneChildren?: ReactNode
    onLoad?: (info: ModelViewerLoadInfo) => void
    onError?: (error: Error) => void
    /**
     * Runs once per loaded model, before its first frame, with its three.js scene and clips: restyle its materials
     * (the GLB's material `extras` are in each material's `userData`), add outlines, hide parts. Return a function to
     * free what it made when the model goes. It may return a promise: the model shows once it resolves, so code
     * that imports three.js can load with `import()` and stay out of the page's chunk.
     */
    onModelLoad?: ModelViewerModelLoad
    /** What went wrong, shown and read at once when loading fails; `labels.error` by default. */
    error?: string
    labels?: Partial<ModelViewerLabels>
  }

const defaultSpin = 20

// Workaround: React Compiler 1.0 can't compile a ternary inside a logical expression.
function describedBy(ids: readonly (string | false)[]) {
  return ids.filter(Boolean).join(" ") || undefined
}

/**
 * A 3D model (glTF or GLB) in a stage that turns with drag, wheel, pinch and keys, with views, zoom, reset and its
 * animation clips. The three.js scene is a separate chunk, loaded when the stage nears the viewport and only with
 * WebGL; until then, and without WebGL, the poster stands in. It draws on demand and stops off screen.
 */
function ModelViewer({
  model,
  alt,
  poster,
  summary,
  aspectRatio = 1,
  view,
  defaultView,
  onViewChange,
  framing = "full",
  clip,
  defaultClip,
  onClipChange,
  playing,
  defaultPlaying,
  onPlayingChange,
  loop = true,
  speed = 1,
  weights,
  scaledWeights = false,
  targetNames,
  expressions,
  material = "standard",
  background = "surface",
  autoRotate = false,
  controls = true,
  bodies,
  selectedBody,
  onBodyChange,
  floor = false,
  handleRef,
  load = true,
  overlay,
  sceneChildren,
  onLoad,
  onError,
  onModelLoad,
  error,
  labels: ownLabels,
  className,
  style,
  ...props
}: ModelViewerProps) {
  const labels = { ...modelViewerLabels, ...ownLabels, view: { ...modelViewerLabels.view, ...ownLabels?.view } }
  const id = useId()
  const hintId = `${id}-hint`
  const summaryId = `${id}-summary`
  const viewer = usePrimitive(modelViewer, {
    view,
    defaultView,
    onViewChange,
    clip,
    defaultClip,
    onClipChange,
    playing,
    defaultPlaying,
    onPlayingChange,
    interactive: controls !== false,
    load,
    errorMessage: error ?? labels.error,
  })
  const handle: ModelViewerHandle = useMemo(
    () => ({
      get: () => viewer.instance.get(),
      subscribe: (listener) => viewer.instance.subscribe(listener),
      api: viewer.api,
    }),
    [viewer.instance, viewer.api],
  )
  useImperativeHandle(handleRef, () => handle, [handle])
  const spin = autoRotate === true ? defaultSpin : autoRotate === false ? 0 : autoRotate
  const ratio = clampNumber(aspectRatio, 0.25, 4)

  const content = (
    <>
      <ModelViewerStage
        label={alt}
        describedBy={describedBy([controls !== false && hintId, summary !== undefined && summaryId])}
        className={cnState(
          "relative isolate aspect-(--model-viewer-ratio) w-full touch-pan-y overflow-hidden rounded-surface border outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-interactive:cursor-grab data-interactive:active:cursor-grabbing",
          background === ModelViewerBackground.transparent
            ? "bg-transparent"
            : floor
              ? // oxlint-disable-next-line shadcn/no-arbitrary-values -- a studio light: the card colour pooled over the muted stage, behind the floor
                "bg-muted bg-[radial-gradient(ellipse_80%_60%_at_50%_38%,var(--card),transparent)]"
              : "bg-muted",
        )}
      >
        <ModelViewerPoster className="pointer-events-none absolute inset-0 transition-opacity duration-panel ease-standard data-[status=ready]:opacity-0">
          {poster ? (
            <img
              src={poster}
              alt=""
              draggable={false}
              className="aspect-(--model-viewer-ratio) size-full object-contain"
            />
          ) : (
            <span className="absolute inset-0 animate-pulse bg-skeleton in-data-[status=error]:hidden in-data-[status=unsupported]:hidden" />
          )}
        </ModelViewerPoster>
        <ModelViewerCanvas className="absolute inset-0">
          <ModelViewerSceneSlot
            handle={handle}
            model={model}
            framing={framing}
            weights={weights}
            targetNames={targetNames}
            expressions={expressions}
            scaledWeights={scaledWeights}
            material={material}
            loop={loop}
            speed={speed}
            autoRotate={spin}
            floor={floor}
            onLoad={onLoad}
            onError={onError}
            onModelLoad={onModelLoad}
          >
            {sceneChildren}
          </ModelViewerSceneSlot>
        </ModelViewerCanvas>
        {overlay}
        <ModelViewerMessage className="absolute inset-x-0 bottom-0 m-0 flex items-center gap-inline bg-background/(--glass-opacity) px-inset-item py-inset-item text-body-sm text-foreground">
          {(state) => (
            <>
              <CircleAlertIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                {state.status === ModelViewerStatus.error ? (error ?? labels.error) : labels.unsupported}
              </span>
            </>
          )}
        </ModelViewerMessage>
        {controls !== false ? (
          <span id={hintId} hidden>
            {labels.keyboard}
          </span>
        ) : null}
      </ModelViewerStage>
      {controls === true ? (
        <ModelViewerControls label={labels.controls} className="flex flex-wrap items-center gap-items">
          {(state) => (
            <ModelViewerControlBar
              handle={handle}
              state={state}
              labels={labels}
              bodies={bodies}
              selectedBody={selectedBody}
              onBodyChange={onBodyChange}
            />
          )}
        </ModelViewerControls>
      ) : null}
      {summary ? (
        <p id={summaryId} className="text-body-sm text-muted-foreground">
          {summary}
        </p>
      ) : null}
    </>
  )

  return usePart(
    viewer,
    "root",
    {},
    {
      "aria-label": alt,
      ...props,
      style: mergeStyleVars(style, { "--model-viewer-ratio": String(ratio) }),
      className: cnState("flex w-full min-w-0 flex-col gap-items", className),
      children: content,
    },
    "div",
  )
}

function ModelViewerControlBar({
  handle,
  state,
  labels,
  bodies,
  selectedBody,
  onBodyChange,
}: ModelViewerBodyProps & {
  handle: ModelViewerHandle
  state: ModelViewerControlsState
  labels: ModelViewerLabels
}) {
  const ready = state.status === ModelViewerStatus.ready
  const { api } = handle
  return (
    <>
      <SegmentedControl<ModelViewerView>
        aria-label={labels.views}
        value={state.view}
        disabled={!ready}
        onValueChange={(next, details) => {
          if (next) api.setView(next, details.event)
          else details.cancel()
        }}
        className="max-w-full"
      >
        <SegmentedControlIndicator />
        {modelViewerViews.map((name) => (
          <SegmentedControlItem key={name} value={name} className="h-control-sm px-inset-item">
            {labels.view[name]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <ModelViewerOptionPicker
        label={labels.bodies}
        options={bodies}
        selected={selectedBody}
        onChange={onBodyChange}
        itemClassName="h-control-sm px-inset-item"
      />
      <div className="flex items-center gap-inline">
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.zoomOut}
          disabled={!ready}
          onClick={(event) => api.zoom(-1, event.nativeEvent)}
        >
          <ZoomOutIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.zoomIn}
          disabled={!ready}
          onClick={(event) => api.zoom(1, event.nativeEvent)}
        >
          <ZoomInIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.reset}
          disabled={!ready}
          onClick={(event) => api.reset(event.nativeEvent)}
        >
          <RotateCcwIcon />
        </Button>
      </div>
      {state.clips.length > 0 ? (
        <div className="flex min-w-0 items-center gap-inline">
          <Toggle
            variant="outline"
            size="icon"
            aria-label={labels.play}
            pressed={state.playing}
            onPressedChange={(pressed, details) => {
              if (pressed) api.play(details.event)
              else api.pause(details.event)
            }}
          >
            <PlayIcon />
          </Toggle>
          {state.clips.length > 1 ? (
            <NativeSelect
              aria-label={labels.clip}
              options={state.clips.map((name) => ({ value: name, label: name }))}
              value={state.clip}
              onValueChange={(next, details) => {
                if (next) api.selectClip(next, details.event)
              }}
              className="h-control-sm min-w-0"
            />
          ) : null}
        </div>
      ) : null}
    </>
  )
}

export { ModelViewer, preloadModelViewer, useModelViewerControls }
export type {
  ModelViewerBody,
  ModelViewerBounds,
  ModelViewerControlsState,
  ModelViewerHandle,
  ModelViewerExpressions,
  ModelViewerFraming,
  ModelViewerLabels,
  ModelViewerModelLoad,
  ModelViewerProps,
  ModelViewerSource,
  ModelViewerView,
  ModelViewerWeights,
}
