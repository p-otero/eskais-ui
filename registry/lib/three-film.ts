import {
  AgXToneMapping,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NoToneMapping,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from "three"
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js"

import {
  vertex,
  contactFragment,
  smoothFragment,
  halfFragment,
  blurFragment,
  downFragment,
  upFragment,
  developFragment,
} from "@/lib/three-film-shaders"

/** How a frame is exposed: the distance in focus and the lens's opening (0 keeps everything sharp). */
type Exposure = { focus: number; aperture: number }

type FilmOptions = {
  /** Brightness before the tone curve. */
  exposure: number
  /** How much lamps glow, 0 to 1. */
  bloom?: number
  /** How dark contact and corners get, 0 to 1. */
  contact?: number
  /** Film grain, 0 to 1. */
  grain?: number
  /** How much the corners darken, 0 to 1. */
  vignette?: number
}

type Film = {
  setSize: (width: number, height: number, pixelRatio: number) => void
  /** Leaves out the costly parts for a slow GPU: 0 draws them all, 1 no contact shade, 2 no lens blur either. */
  setThrift: (level: number) => void
  /** Points the renderer at the film, so shaders compile for it rather than for the canvas. */
  aim: () => void
  /** Compiles the film's own shaders beside what `scenePrepared` compiles, off the GPU's main thread. */
  prepare: (camera: PerspectiveCamera, scenePrepared: () => Promise<void>) => Promise<void>
  render: (scene: Scene, camera: PerspectiveCamera, exposure: Exposure) => void
  dispose: () => void
}

const bloomSteps = 6
const contactReach = 3.2
const widestBlurShare = 0.022

function pass(fragmentShader: string, uniforms: Record<string, IUniform>) {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new FullScreenQuad(material)
  return {
    uniforms,
    mesh: new Mesh(new PlaneGeometry(1, 1), material),
    draw(renderer: WebGLRenderer, target: WebGLRenderTarget | null) {
      renderer.setRenderTarget(target)
      quad.render(renderer)
    },
    dispose() {
      this.mesh.geometry.dispose()
      material.dispose()
      quad.dispose()
    },
  }
}

const target = (width: number, height: number, samples = 0, depthTexture: DepthTexture | null = null) =>
  new WebGLRenderTarget(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    colorSpace: LinearSRGBColorSpace,
    samples,
    depthBuffer: depthTexture !== null,
    ...(depthTexture ? { depthTexture } : {}),
  })

/** The tone curve for a scene drawn straight to its canvas, without a film. */
function developDirectly(renderer: WebGLRenderer, exposure: number) {
  renderer.toneMapping = AgXToneMapping
  renderer.toneMappingExposure = exposure * 1.15
}

function makeTargets(width: number, height: number) {
  const depthTexture = new DepthTexture(width, height, UnsignedIntType)
  const steps = Array.from({ length: bloomSteps }, (_, index) => ({
    down: target(width / 2 ** (index + 2), height / 2 ** (index + 2)),
    up: target(width / 2 ** (index + 2), height / 2 ** (index + 2)),
  }))
  return {
    size: new Vector2(width, height),
    scene: target(width, height, 4, depthTexture),
    depthTexture,
    shade: target(width / 2, height / 2),
    smooth: target(width / 2, height / 2),
    half: target(width / 2, height / 2),
    lens: target(width / 2, height / 2),
    steps,
  }
}

/**
 * Draws a scene as a camera photographs it: antialiased in high dynamic range, with contact shade, a lens that blurs
 * what's out of focus, lamps that glow, a film's tone curve, corners a little darker and a trace of grain. It keeps the
 * scene's alpha.
 */
function createFilm(renderer: WebGLRenderer, options: FilmOptions): Film {
  renderer.toneMapping = NoToneMapping
  const { exposure, bloom = 0.05, contact = 0.7, grain = 0.02, vignette = 0.3 } = options
  const range = { value: new Vector2(1, 1000) }
  const depthMap: IUniform<Texture | null> = { value: null }
  const map: IUniform<Texture | null> = { value: null }
  const focus = { value: 100 }
  const aperture = { value: 0 }
  const texel = { value: new Vector2(1, 1) }
  const halfTexel = { value: new Vector2(1, 1) }
  const spread = { value: new Vector2(0.01, 0.01) }
  const slope = { value: new Vector2(1, 1) }
  const contactMap: IUniform<Texture | null> = { value: null }
  const lensMap: IUniform<Texture | null> = { value: null }
  const bloomMap: IUniform<Texture | null> = { value: null }
  const look = { value: [bloom, contact, grain, vignette] }
  const seed = { value: 0 }
  const taps = { value: 44 }
  const spreadPixels = { value: new Vector2(1, 1) }

  const passes = {
    contact: pass(contactFragment, { depthMap, range, texel, slope, reach: { value: contactReach } }),
    smooth: pass(smoothFragment, { map: contactMap, depthMap, range, texel: halfTexel }),
    half: pass(halfFragment, { map, depthMap, range, texel, focus, aperture }),
    blur: pass(blurFragment, { map: { value: null }, spread, taps }),
    down: pass(downFragment, { map: { value: null }, texel: { value: new Vector2() }, threshold: { value: 0 } }),
    up: pass(upFragment, { map: { value: null }, wide: { value: null }, texel: { value: new Vector2() } }),
    develop: pass(developFragment, {
      map,
      lensMap,
      contactMap: { value: null },
      bloomMap,
      depthMap,
      range,
      texel,
      look,
      seed,
      focus,
      aperture,
      spread: spreadPixels,
      toneMappingExposure: { value: exposure },
    }),
  }

  let targets: ReturnType<typeof makeTargets> | null = null
  let thrift = 0
  let white: WebGLRenderTarget | null = null

  const freeTargets = () => {
    if (!targets) return
    for (const each of [targets.scene, targets.shade, targets.smooth, targets.half, targets.lens]) each.dispose()
    for (const { down, up } of targets.steps) {
      down.dispose()
      up.dispose()
    }
    targets.depthTexture.dispose()
    targets = null
  }

  const drawBloom = (made: NonNullable<typeof targets>) => {
    let source: WebGLRenderTarget = made.half
    const { down, up } = passes
    made.steps.forEach((step, index) => {
      down.uniforms.map!.value = source.texture
      down.uniforms.texel!.value = new Vector2(1 / source.width, 1 / source.height)
      down.uniforms.threshold!.value = index === 0 ? 1.1 / exposure : 0
      down.draw(renderer, step.down)
      source = step.down
    })
    let wide = source
    for (const step of made.steps.toReversed().slice(1)) {
      up.uniforms.map!.value = step.down.texture
      up.uniforms.wide!.value = wide.texture
      up.uniforms.texel!.value = new Vector2(1 / wide.width, 1 / wide.height)
      up.draw(renderer, step.up)
      wide = step.up
    }
    bloomMap.value = wide.texture
  }

  return {
    setSize(width, height, pixelRatio) {
      const w = Math.max(1, Math.round(width * pixelRatio))
      const h = Math.max(1, Math.round(height * pixelRatio))
      if (targets?.size.x === w && targets.size.y === h) return
      freeTargets()
      targets = makeTargets(w, h)
      map.value = targets.scene.texture
      depthMap.value = targets.depthTexture
      texel.value.set(1 / w, 1 / h)
      halfTexel.value.set(2 / w, 2 / h)
      spread.value.set((widestBlurShare * h) / w, widestBlurShare)
      spreadPixels.value.set(widestBlurShare * h, widestBlurShare * h)
    },
    setThrift(level) {
      thrift = level
      taps.value = level === 0 ? 44 : 20
    },
    aim() {
      renderer.setRenderTarget(targets?.scene ?? null)
    },
    async prepare(camera, scenePrepared) {
      const { develop, ...inside } = passes
      const between = new Scene()
      between.add(...Object.values(inside).map(({ mesh }) => mesh))
      const last = new Scene()
      last.add(develop.mesh)
      renderer.setRenderTarget(null)
      const developed = renderer.compileAsync(last, camera)
      renderer.setRenderTarget(targets?.scene ?? null)
      const passed = renderer.compileAsync(between, camera)
      const drawn = scenePrepared()
      renderer.setRenderTarget(null)
      await Promise.all([developed, passed, drawn])
    },
    render(scene, camera, { focus: distance, aperture: opening }) {
      const made = targets
      if (!made) return
      range.value.set(camera.near, camera.far)
      focus.value = distance
      aperture.value = thrift > 1 ? 0 : opening
      const half = Math.tan((camera.fov * Math.PI) / 360)
      slope.value.set(half * camera.aspect, half)
      seed.value = (seed.value + 17.31) % 613
      renderer.setRenderTarget(made.scene)
      renderer.clear()
      renderer.render(scene, camera)
      if (thrift < 1) {
        passes.contact.draw(renderer, made.shade)
        contactMap.value = made.shade.texture
        passes.smooth.draw(renderer, made.smooth)
        passes.develop.uniforms.contactMap!.value = made.smooth.texture
      } else {
        white ??= target(1, 1)
        renderer.setRenderTarget(white)
        renderer.setClearColor(0xffffff, 1)
        renderer.clear()
        renderer.setClearColor(0x000000, 0)
        passes.develop.uniforms.contactMap!.value = white.texture
      }
      passes.half.draw(renderer, made.half)
      if (aperture.value > 0) {
        passes.blur.uniforms.map!.value = made.half.texture
        passes.blur.draw(renderer, made.lens)
        lensMap.value = made.lens.texture
      } else lensMap.value = made.half.texture
      drawBloom(made)
      passes.develop.draw(renderer, null)
    },
    dispose() {
      freeTargets()
      white?.dispose()
      for (const each of Object.values(passes)) each.dispose()
    },
  }
}

export { createFilm, developDirectly }
export type { Exposure, Film, FilmOptions }
