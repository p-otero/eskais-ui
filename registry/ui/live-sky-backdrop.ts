import { cameraFor, type SkyCamera } from "@/components/ui/live-sky-camera"
import { cloudDeckFor, type CloudDeck } from "@/components/ui/live-sky-clouds"
import type { SkyConditions } from "@/components/ui/live-sky-conditions"
import { facadeLightingFor, type FacadeLighting, type Skyline } from "@/components/ui/live-sky-facade-light"
import type { GBuffer } from "@/components/ui/live-sky-gbuffer"
import type { GlassDrop } from "@/components/ui/live-sky-glass"
import type { IdleJob } from "@/components/ui/live-sky-idle"
import { lightFor, type SkyLight } from "@/components/ui/live-sky-light"
import type { SkyPalette } from "@/components/ui/live-sky-palette"
import {
  atmosphereFor,
  fallsFor,
  type Atmosphere,
  type Fall,
  type Framing,
} from "@/components/ui/live-sky-precipitation"
import type { PhotoLayers } from "@/components/ui/live-sky-photo"
import { photoLightingFor, type PhotoLighting } from "@/components/ui/live-sky-photo-light"
import { paintSky } from "@/components/ui/live-sky-sky"
import { context2d, createSurface, type Surface } from "@/components/ui/live-sky-surface"

/** Everything one weather state draws: the sky behind the street, the light on it, and what moves each frame. */
type SkyScene = {
  /** The stage's size, in CSS px. */
  width: number
  height: number
  /** Device pixels per CSS pixel the sky and the frames are drawn at. */
  ratio: number
  camera: SkyCamera
  framing: Framing
  conditions: SkyConditions
  light: SkyLight
  palette: SkyPalette
  sky: Surface
  lighting: FacadeLighting
  photoLighting: PhotoLighting
  deck: CloudDeck
  falls: Fall[]
  atmosphere: Atmosphere
}

/** What moves over a scene each frame: the rain or snow, and the veil and sheets of rain in the air. */
type SceneMotion = { falls: Fall[]; atmosphere: Atmosphere }

/** The street itself, which only a new size or place changes: its traced G-buffer and both rooflines. */
type StreetFacades = { gbuffer: GBuffer; skyline: Skyline; halfWidth: number }

export const SkyBackgroundKind = { street: "street", photo: "photo" } as const
export type SkyBackgroundKind = (typeof SkyBackgroundKind)[keyof typeof SkyBackgroundKind]

/** What stands in front of the sky: the traced street, or a photo of the place with where its horizon falls. */
type SkyBackground =
  | ({ kind: typeof SkyBackgroundKind.street } & StreetFacades)
  | { kind: typeof SkyBackgroundKind.photo; layers: PhotoLayers; horizon: number; width: number; height: number }

/** Draws a scene: the WebGL renderer, or the 2D canvas one where WebGL is missing. */
type SkyRenderer = {
  kind: "webgl" | "canvas"
  /**
   * Prepares a new weather state, over a newly traced street or photo or the background shown, off screen a short step
   * per `yield`, and shows it when the job ends. A job dropped halfway leaves the scene shown as it was.
   */
  show: (scene: SkyScene, background: SkyBackground | null) => IdleJob
  /** Takes new rain, snow or veil for the scene shown, without painting or lighting anything again. */
  setMotion: (motion: SceneMotion) => void
  /** Draws the frame at `seconds` since the scene started, with the glass drops and a lightning flash from 0 to 1. */
  draw: (seconds: number, drops: readonly GlassDrop[], flash: number) => void
  dispose: () => void
}

type SceneInput = {
  width: number
  height: number
  ratio: number
  conditions: SkyConditions
  palette: SkyPalette
  /** The share of particles a slow renderer can afford, from 0 to 1. */
  budget: number
  /** The camera to see through; the street's, looking up, without it. */
  camera?: SkyCamera | undefined
  /** The exact conditions for what moves, when `conditions` are stepped for the static layers. */
  moving?: SkyConditions | undefined
}

function canvasOf(width: number, height: number, ratio: number) {
  const canvas = createSurface(width * ratio, height * ratio)
  const context = context2d(canvas)
  context?.setTransform(ratio, 0, 0, ratio, 0, 0)
  return { canvas, context }
}

/** Paints the sky for a weather state at a size and works out its light; null where the browser has no 2D canvas. */
function composeScene({
  width,
  height,
  ratio,
  conditions,
  palette,
  budget,
  camera: given,
  moving = conditions,
}: SceneInput): SkyScene | null {
  const camera = given ?? cameraFor(width, height)
  const framing: Framing = given ? "facing" : "overhead"
  const light = lightFor(conditions, palette)
  const sky = canvasOf(width, height, ratio)
  if (!sky.context) return null
  paintSky(sky.context, camera, light, conditions, palette)
  return {
    width,
    height,
    ratio,
    camera,
    framing,
    conditions,
    light,
    palette,
    sky: sky.canvas,
    lighting: facadeLightingFor(conditions, light, palette),
    photoLighting: photoLightingFor(conditions, light, palette),
    deck: cloudDeckFor(conditions, light),
    ...sceneMotion({ camera, framing, light, palette }, moving, budget),
  }
}

/** The rain, snow and veil for some conditions over a scene's camera and light, cheap enough for every key press. */
function sceneMotion(
  scene: Pick<SkyScene, "camera" | "framing" | "light" | "palette">,
  conditions: SkyConditions,
  budget: number,
): SceneMotion {
  return {
    falls: fallsFor(scene.camera, conditions, scene.light, scene.palette, budget, scene.framing),
    atmosphere: atmosphereFor(conditions, scene.light, scene.framing),
  }
}

export { composeScene, sceneMotion }
export type { SceneInput, SceneMotion, SkyBackground, SkyRenderer, SkyScene, StreetFacades }
