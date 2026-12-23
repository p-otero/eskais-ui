import {
  BackSide,
  BoxGeometry,
  Color,
  CubeUVReflectionMapping,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Texture,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type Object3D,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three"

/** The stage's size in CSS pixels and the device pixels per CSS pixel. */
type StageSize = { width: number; height: number; pixelRatio: number }

/** A light panel of the studio: its size, brightness, where it hangs (it faces the middle) and its tint. */
type Softbox = {
  width: number
  height: number
  intensity: number
  at: readonly [number, number, number]
  tint?: number
}

const maxPixelRatio = 2
const softwarePixelRatio = 0.75
// Perf: without a GPU, prefiltering a studio of 256 pixels takes a second, nearly half of the first frame.
const softwareCubeSize = 64
const softwareRenderers = /swiftshader|llvmpipe|softpipe|basic render|warp/i

function rendererName(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const debug = gl.getExtension("WEBGL_debug_renderer_info")
  return String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
}

/** Whether WebGL runs on the CPU (SwiftShader, llvmpipe, WARP), where every frame is costly. */
const isSoftwareRenderer = (renderer: WebGLRenderer) => softwareRenderers.test(rendererName(renderer.getContext()))

/** Device pixels per CSS pixel to draw at: at most 2, and below 1 on a software renderer. */
const stagePixelRatio = (software: boolean, pixelRatio: number) =>
  software ? softwarePixelRatio : Math.min(maxPixelRatio, pixelRatio)

const darkStudio: readonly Softbox[] = [
  { width: 40, height: 14, intensity: 6, at: [0, 45, 10] },
  { width: 10, height: 60, intensity: 4, at: [-45, 10, 10], tint: 0xfff1e0 },
  { width: 8, height: 50, intensity: 3, at: [45, 15, -10], tint: 0xdfe8ff },
  { width: 60, height: 6, intensity: 1.2, at: [0, 6, 46] },
]

function softboxStudio(softboxes: readonly Softbox[]) {
  const room = new Scene()
  room.add(new Mesh(new BoxGeometry(100, 100, 100), new MeshBasicMaterial({ color: 0x0a0a0c, side: BackSide })))
  for (const { width, height, intensity, at, tint = 0xffffff } of softboxes) {
    const material = new MeshBasicMaterial({
      color: new Color(tint).multiplyScalar(intensity),
      side: DoubleSide,
    })
    const panel = new Mesh(new PlaneGeometry(width, height), material)
    panel.position.copy(new Vector3(...at))
    panel.lookAt(0, 0, 0)
    room.add(panel)
  }
  return room
}

// Perf: three's own flags, rather than `instanceof`, which types a generic class's parameters as `any`.
const isMesh = (object: Object3D): object is Mesh => "isMesh" in object && object.isMesh === true
const isTexture = (value: unknown): value is Texture =>
  typeof value === "object" && value !== null && "isTexture" in value && value.isTexture === true

function texturesOf(root: Object3D) {
  const textures = new Set<Texture>()
  root.traverse((object) => {
    if (!isMesh(object)) return
    for (const material of [object.material].flat()) {
      const values: unknown[] = Object.values(material)
      for (const value of values) if (isTexture(value)) textures.add(value)
    }
  })
  return textures
}

/** Frees the geometries, materials and textures of every mesh under `root`. */
function disposeAll(root: Object3D) {
  const used = new Set<Material>()
  const geometries = new Set<BufferGeometry>()
  for (const texture of texturesOf(root)) texture.dispose()
  root.traverse((object) => {
    if (!isMesh(object)) return
    geometries.add(object.geometry)
    for (const material of [object.material].flat()) used.add(material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of used) material.dispose()
}

/**
 * A dark studio lit by softboxes, prefiltered for reflections. A room environment washes dark materials grey; this
 * keeps them dark with bright edges. `cubeSize` (256 by default) sets its resolution and memory. Dispose the returned
 * texture with the scene.
 */
function studioEnvironment(renderer: WebGLRenderer, softboxes: readonly Softbox[] = darkStudio, cubeSize?: number) {
  const pmrem = new PMREMGenerator(renderer)
  const studio = softboxStudio(softboxes)
  const environment = pmrem.fromScene(studio, 0, 0.1, 100, cubeSize === undefined ? {} : { size: cubeSize })
  disposeAll(studio)
  pmrem.dispose()
  return environment
}

const pmremFaces = { across: 3, down: 4, smallest: 16 * 7 }

function environmentStandIn(cubeSize: number) {
  const texture = new Texture()
  texture.mapping = CubeUVReflectionMapping
  texture.image = {
    width: pmremFaces.across * Math.max(cubeSize, pmremFaces.smallest),
    height: pmremFaces.down * cubeSize,
  }
  return texture
}

// Perf: prefiltering the studio stalls on its own shader (about 400 ms on a cold D3D cache), so the scene's shaders
// start compiling first, against a stand-in of the same size, and the two overlap.
/**
 * Lights `scene` with a studio, as `studioEnvironment`, of 64 pixels at most without a GPU. Call it once the meshes, the
 * lights and the camera are in.
 */
function lightWithStudio(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  softboxes: readonly Softbox[] = darkStudio,
  cubeSize = 256,
) {
  const size = isSoftwareRenderer(renderer) ? Math.min(softwareCubeSize, cubeSize) : cubeSize
  return lightWith(renderer, scene, camera, size, () => studioEnvironment(renderer, softboxes, size))
}

/** Lights `scene` with the environment `make` prefilters, as `lightWithStudio` does with a studio. */
function lightWith(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  cubeSize: number,
  make: () => WebGLRenderTarget,
) {
  scene.environment = environmentStandIn(cubeSize)
  renderer.compile(scene, camera)
  const environment = make()
  scene.environment = environment.texture
  return environment
}

const nextFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(() => {
        resolve()
      })
    else setTimeout(resolve, 16)
  })

const frameForThePage = () => (typeof document === "undefined" ? Promise.resolve() : nextFrame())

/**
 * Compiles the scene's shaders off the GPU's main thread, then uploads its textures: one per frame on the page, so the
 * first frame doesn't stall it, and at once in a worker.
 */
async function prepareScene(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  await renderer.compileAsync(scene, camera)
  await [...texturesOf(scene)].reduce(
    (uploaded, texture) =>
      uploaded.then(frameForThePage).then(() => {
        renderer.initTexture(texture)
      }),
    Promise.resolve(),
  )
  await frameForThePage()
}

export {
  darkStudio,
  disposeAll,
  isSoftwareRenderer,
  lightWith,
  lightWithStudio,
  prepareScene,
  stagePixelRatio,
  studioEnvironment,
  texturesOf,
}
export type { Softbox, StageSize }
