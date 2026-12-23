import {
  AdditiveBlending,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  MeshBasicMaterial,
  NearestFilter,
  PerspectiveCamera,
  RGFormat,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from "three"
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js"

import type { LightSample } from "@/components/ui/dj-booth-room-light"
import { table, turntable } from "@/components/ui/dj-booth-view"

/** The layer of what stands still, which the bake gathers its shadows from. */
const stillLayer = 1

const heights = { table: table.top + 0.02, tops: turntable.top + 0.05 }

const bakeVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const bakeFragment = `
uniform sampler2D depthMap;
uniform mat4 lightMatrix;
uniform vec3 lightAt;
uniform float weight;
uniform vec2 texel;
varying vec2 vUv;

void main() {
  float upper = step(0.5, vUv.y);
  vec2 at = vec2(vUv.x, fract(vUv.y * 2.0)) - 0.5;
  vec3 point = vec3(at.x * ${String(table.width)}.0, mix(${String(heights.table)}, ${String(heights.tops)}, upper), at.y * ${String(table.depth)}.0 + ${String(table.z)}.0);
  vec4 clip = lightMatrix * vec4(point, 1.0);
  vec3 seen = clip.xyz / clip.w * 0.5 + 0.5;
  float open = 0.0;
  for (int index = 0; index < 4; index++) {
    vec2 shift = (vec2(float(index & 1), float(index >> 1)) - 0.5) * texel;
    open += step(seen.z - 0.00012, textureLod(depthMap, seen.xy + shift, 0.0).r) * 0.25;
  }
  float share = weight * normalize(lightAt - point).y;
  gl_FragColor = vec4(share * open, share, 0.0, 1.0);
}
`

type BakeSize = {
  /** The baked picture's width, in pixels. */
  width: number
  /** The side of the depth map each light sample draws, in pixels. */
  depthSize: number
}

/**
 * How much of the room's light reaches the table and the tops of the decks and the mixer, gathered once from many
 * points of its lamps and walls: soft shadows and contact shade that cost a texture read per pixel. The lower half of
 * the picture is the table, the upper one the tops.
 */
function bakeShade(
  renderer: WebGLRenderer,
  scene: Scene,
  samples: readonly LightSample[],
  { width, depthSize }: BakeSize,
): WebGLRenderTarget {
  const depthMap = new DepthTexture(depthSize, depthSize)
  depthMap.minFilter = NearestFilter
  depthMap.magFilter = NearestFilter
  const depth = new WebGLRenderTarget(depthSize, depthSize, { depthTexture: depthMap })
  const height = Math.round((width * table.depth) / table.width) * 2
  const shade = new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    format: RGFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
  const caster = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
  const gather = new ShaderMaterial({
    vertexShader: bakeVertex,
    fragmentShader: bakeFragment,
    uniforms: {
      depthMap: { value: depthMap },
      lightMatrix: { value: null },
      lightAt: { value: null },
      weight: { value: 0 },
      texel: { value: new Vector2(1.2 / depthSize, 1.2 / depthSize) },
    },
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  })
  const quad = new FullScreenQuad(gather)
  const camera = new PerspectiveCamera(60, 1, 20, 420)
  camera.layers.set(stillLayer)
  const { autoClear } = renderer
  const shadows = renderer.shadowMap.enabled
  const target = renderer.getRenderTarget()
  renderer.shadowMap.enabled = false
  renderer.setRenderTarget(shade)
  renderer.setClearColor(0x000000, 0)
  renderer.clear()
  scene.overrideMaterial = caster
  for (const { x, y, z, weight } of samples) {
    camera.position.set(x, y, z)
    camera.up.set(0, Math.abs(x) + Math.abs(z) < 1 ? 0 : 1, Math.abs(x) + Math.abs(z) < 1 ? 1 : 0)
    camera.fov = (Math.atan(88 / Math.hypot(x, y, z)) * 360) / Math.PI
    camera.lookAt(0, 4, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    renderer.autoClear = true
    renderer.setRenderTarget(depth)
    renderer.render(scene, camera)
    gather.uniforms.lightMatrix!.value = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
    gather.uniforms.lightAt!.value = camera.position
    gather.uniforms.weight!.value = weight
    renderer.autoClear = false
    renderer.setRenderTarget(shade)
    quad.render(renderer)
  }
  scene.overrideMaterial = null
  renderer.autoClear = autoClear
  renderer.shadowMap.enabled = shadows
  renderer.setRenderTarget(target)
  quad.dispose()
  gather.dispose()
  caster.dispose()
  depth.dispose()
  depthMap.dispose()
  return shade
}

export { bakeShade, stillLayer }
