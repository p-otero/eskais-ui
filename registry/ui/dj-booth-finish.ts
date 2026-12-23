import { MirroredRepeatWrapping, Vector4, type Texture, type IUniform, type MeshStandardMaterial } from "three"

import { table } from "@/components/ui/dj-booth-view"
import { canvasTexture, seededRandom, type Context2D } from "@/lib/three-textures"

type Uniforms = Record<string, IUniform>

/** What every surface of the booth shares: the wear on it and the light that reaches it. */
type SharedFinish = {
  wearMap: IUniform
  shadeMap: IUniform
  shaded: IUniform
  /** How many of its light samples a surface takes: 1 all of them, less on a slow GPU. */
  detail: IUniform<number>
}

/**
 * How used a surface looks: `scale` repeats of the wear per centimetre, `smudge` how much it dulls and shines the
 * gloss, `grain` its relief (a powder coat, leather) and `dust` how much of it sits on top.
 */
type Wear = { scale: number; smudge: number; grain?: number; grainScale?: number; dust?: number }

type Patch = {
  /** GLSL before `main`. */
  declare?: string
  /** GLSL once the colour, roughness and metalness are read, before the normal. */
  surface?: string
  /** GLSL that may bend `normal`. */
  normal?: string
  /** GLSL that may add to `radiance` and `clearcoatRadiance`. */
  light?: string
  /** GLSL over `reflectedLight`, after the room's shade. */
  shade?: string
  uniforms?: Uniforms
}

const wearSize = 1024

function clouds(context: Context2D, size: number, seed: number) {
  const random = seededRandom(seed)
  const octaves = [8, 20, 56, 160]
  const layers = octaves.map((cells) =>
    canvasTexture(
      cells,
      (tile) => {
        const image = tile.createImageData(cells, cells)
        for (let index = 0; index < cells * cells; index++) {
          image.data[index * 4] = random() * 255
          image.data[index * 4 + 3] = 255
        }
        tile.putImageData(image, 0, 0)
      },
      false,
    ),
  )
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  layers.forEach((layer, octave) => {
    context.globalAlpha = octave === 0 ? 1 : 0.5 / Math.sqrt(octave)
    context.drawImage(layer.image, 0, 0, size, size)
    layer.dispose()
  })
  context.globalAlpha = 1
}

function scratches(context: Context2D, size: number, seed: number) {
  const random = seededRandom(seed)
  context.lineCap = "round"
  for (let index = 0; index < 420; index++) {
    const x = random() * size
    const y = random() * size
    const angle = random() * Math.PI * 2
    const length = (0.02 + random() ** 3 * 0.35) * size
    const bend = (random() - 0.5) * length * 0.3
    context.strokeStyle = `rgb(0 ${String(Math.round(40 + random() ** 2 * 200))} 0)`
    context.lineWidth = 0.4 + random() * 0.9
    context.beginPath()
    context.moveTo(x, y)
    context.quadraticCurveTo(
      x + Math.cos(angle) * length * 0.5 - Math.sin(angle) * bend,
      y + Math.sin(angle) * length * 0.5 + Math.cos(angle) * bend,
      x + Math.cos(angle) * length,
      y + Math.sin(angle) * length,
    )
    context.stroke()
  }
}

function dust(context: Context2D, size: number, seed: number) {
  const random = seededRandom(seed)
  for (let index = 0; index < 2600; index++) {
    context.fillStyle = `rgb(0 0 ${String(Math.round(60 + random() ** 3 * 195))})`
    context.beginPath()
    context.arc(random() * size, random() * size, 0.35 + random() ** 6 * 1.6, 0, Math.PI * 2)
    context.fill()
  }
  context.lineWidth = 0.7
  for (let index = 0; index < 60; index++) {
    const x = random() * size
    const y = random() * size
    context.strokeStyle = `rgb(0 0 ${String(Math.round(90 + random() * 120))})`
    context.beginPath()
    context.moveTo(x, y)
    context.bezierCurveTo(x + random() * 12, y - 8, x + 14, y + random() * 14, x + random() * 24 - 6, y + 12)
    context.stroke()
  }
}

/** Wear for every surface, one kind per channel: smudges (red), scratches (green) and dust (blue). */
function wearTexture(): Texture {
  const texture = canvasTexture(
    wearSize,
    (context, size) => {
      clouds(context, size, 41)
      context.globalCompositeOperation = "lighter"
      scratches(context, size, 17)
      dust(context, size, 5)
      context.globalCompositeOperation = "source-over"
    },
    false,
  )
  texture.wrapS = MirroredRepeatWrapping
  texture.wrapT = MirroredRepeatWrapping
  return texture
}

const vertexPars = `
varying vec3 vPart;
varying vec3 vPartNormal;
varying vec3 vWorld;
varying vec3 vWorldNormal;
`

const vertexMain = `
#include <begin_vertex>
vPart = position;
vPartNormal = normal;
vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
vWorldNormal = mat3(modelMatrix) * normal;
`

const fragmentPars = `
varying vec3 vPart;
varying vec3 vPartNormal;
varying vec3 vWorld;
varying vec3 vWorldNormal;
uniform sampler2D wearMap;
uniform sampler2D shadeMap;
uniform float shaded;
uniform float detail;
uniform vec4 wear;
uniform float wearDust;

vec2 facing(vec3 at) {
  vec3 out3 = abs(vPartNormal);
  return out3.y >= max(out3.x, out3.z) ? at.xz : out3.x > out3.z ? at.zy : at.xy;
}

float shadeAt(vec2 at, float upper) {
  vec2 across = clamp((at - vec2(0.0, ${String(table.z)}.0)) / vec2(${String(table.width)}.0, ${String(table.depth)}.0) + 0.5, vec2(0.002), vec2(0.998));
  vec2 share = texture2D(shadeMap, vec2(across.x, (across.y + upper) * 0.5)).rg;
  return share.r / max(share.g, 0.001);
}

float roomShade(vec3 at, vec3 out3) {
  if (shaded < 0.5) return 1.0;
  float flatness = smoothstep(0.35, 0.8, out3.y);
  if (at.y < 11.7) {
    float under = mix(1.0, 0.42, smoothstep(0.1, 0.9, -out3.y));
    return under * mix(shadeAt(at.xz + out3.xz * 1.8, 0.0), 1.0, smoothstep(0.02, mix(9.0, 0.6, flatness), at.y));
  }
  return mix(shadeAt(at.xz + out3.xz * 1.1, 1.0), 1.0, smoothstep(0.08, mix(2.2, 0.4, flatness), at.y - 12.0));
}
`

const surfaceMain = `
#include <metalnessmap_fragment>
vec3 worn = texture2D(wearMap, facing(vPart) * wear.x).rgb;
vec3 wornFine = texture2D(wearMap, facing(vPart).yx * wear.x * 3.7 + 0.31).rgb;
roughnessFactor = clamp(roughnessFactor + (worn.r + wornFine.r * 0.5 - 0.72) * wear.y + worn.g * wear.y * 0.7, 0.04, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.4, 0.38), clamp((worn.b + wornFine.b * 0.6) * wearDust * max(0.0, vWorldNormal.y), 0.0, 1.0));
metalnessFactor *= 1.0 - clamp(worn.b * wearDust, 0.0, 1.0);
`

const normalMain = `
#include <normal_fragment_maps>
#ifdef GRAINED
{
  vec2 at = facing(vPart) * wear.w;
  float step1 = 1.5 / 1024.0;
  float here = texture2D(wearMap, at).r;
  vec2 rise = vec2(texture2D(wearMap, at + vec2(step1, 0.0)).r, texture2D(wearMap, at + vec2(0.0, step1)).r) - here;
  vec3 acrossU = normalize(dFdx(-vViewPosition));
  vec3 acrossV = normalize(cross(normal, acrossU));
  normal = normalize(normal - (acrossU * rise.x + acrossV * rise.y) * wear.z);
}
#endif
`

const shadeMain = `
#include <aomap_fragment>
{
  float open = roomShade(vWorld, normalize(vWorldNormal));
  reflectedLight.indirectDiffuse *= open;
  reflectedLight.directDiffuse *= open;
  float shine = clamp(pow(open, 1.0 + 1.5 * (1.0 - material.roughness)) + 0.08, 0.0, 1.0);
  reflectedLight.indirectSpecular *= shine;
  reflectedLight.directSpecular *= open;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= shine;
    clearcoatSpecularDirect *= open;
  #endif
}
`

const noWear: Wear = { scale: 0.05, smudge: 0 }

/**
 * Gives a material the booth's finish: its wear and the room's baked shade on it, with `patch`'s own GLSL around them.
 * `key` names the patch, as materials with the same key share a shader.
 */
function finished<M extends MeshStandardMaterial>(
  material: M,
  shared: SharedFinish,
  key: string,
  wear: Wear = noWear,
  patch: Patch = {},
): M {
  const grained = (wear.grain ?? 0) > 0
  if (grained) material.defines = { ...material.defines, GRAINED: "" }
  const uniforms: Uniforms = {
    ...shared,
    wear: { value: new Vector4(wear.scale, wear.smudge, wear.grain ?? 0, wear.grainScale ?? 0.6) },
    wearDust: { value: wear.dust ?? 0 },
    ...patch.uniforms,
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${vertexPars}`)
      .replace("#include <begin_vertex>", vertexMain)
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <clipping_planes_pars_fragment>", `${fragmentPars}\n${patch.declare ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `${surfaceMain}\n${patch.surface ?? ""}`)
      .replace("#include <normal_fragment_maps>", `${normalMain}\n${patch.normal ?? ""}`)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${patch.light ?? ""}`)
      .replace("#include <aomap_fragment>", `${shadeMain}\n${patch.shade ?? ""}`)
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight = min(outgoingLight, vec3(14.0));\n#include <opaque_fragment>",
      )
  }
  material.customProgramCacheKey = () => `dj-booth-${key}`
  return material
}

export { finished, wearTexture }
export type { Patch, SharedFinish, Wear }
