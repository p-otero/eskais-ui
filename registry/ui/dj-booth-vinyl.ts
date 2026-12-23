import {
  LinearFilter,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector2,
  Vector4,
  type Texture,
  type IUniform,
} from "three"

import { drawGrooves, groovePixels, pressedLevels } from "@/components/ui/dj-booth-grooves"
import { finished, type SharedFinish } from "@/components/ui/dj-booth-finish"
import { roomGlsl, roomUniforms, type RoomLight } from "@/components/ui/dj-booth-room-light"
import {
  labelRadius,
  platterTop,
  recordPoint,
  recordRadius,
  turntable,
  type DeckId,
} from "@/components/ui/dj-booth-view"
import { canvasTexture } from "@/lib/three-textures"

type VinylUniforms = {
  grooveMap: IUniform<Texture>
  /** Radians the record turns while a frame is exposed. */
  turning: IUniform<number>
}

/** The arms as the records mirror them: a picture and the matrix that finds a point of the record in it. */
type MirrorUniforms = { mirrorMap: IUniform; mirrorMatrix: IUniform }

const pressedGrooves = (seed: number) =>
  grooveTexture(
    canvasTexture(
      { width: groovePixels, height: 1 },
      (context) => {
        drawGrooves(context, pressedLevels(seed), seed)
      },
      false,
    ),
  )

/** Reads a strip of grooves as they are, with no smaller copies that would blur one into the next. */
function grooveTexture(texture: Texture) {
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  return texture
}

const vinylDeclare = `
#define GROOVE_TAPS 22
${roomGlsl}
uniform sampler2D grooveMap;
uniform sampler2D mirrorMap;
uniform mat4 mirrorMatrix;
uniform float turning;
uniform vec2 recordMiddle;

vec3 vinylLight(vec3 at, vec3 seen, vec2 across, out vec3 flatNormal) {
  float r = length(vPart.xz);
  float reach = r / ${recordRadius.toFixed(2)};
  float footprint = fwidth(r);
  vec3 groove = texture2D(grooveMap, vec2(reach, 0.5)).rgb;
  float fine = 1.0 - smoothstep(0.012, 0.07, footprint);
  float ring = fract(sin(floor(r * 34.0) * 12.9898) * 43758.5453) - 0.5;
  float ringWide = fract(sin(floor(r * 7.0) * 78.233) * 43758.5453) - 0.5;
  float angle = atan(vPart.z, vPart.x);
  vec2 warp = vec2(sin(angle * 2.0 + 0.6), cos(angle * 3.0 - 1.1)) * 0.0035 * reach + (texture2D(wearMap, vPart.xz * 0.011).rg - 0.5) * vec2(0.006, 0.002);
  flatNormal = normalize(vec3(warp.x, 1.0, warp.y));
  vec3 radial = vec3(across.x, 0.0, across.y);

  float loud = groove.r;
  float width = mix(0.24, 0.62, loud);
  vec3 gathered = vec3(0.0);
  float total = 0.0;
  float taps = floor(float(GROOVE_TAPS) * detail + 0.5);
  float stepSize = 2.0 / taps;
  for (int index = 0; index < GROOVE_TAPS; index++) {
    if (float(index) >= taps) break;
    float slope = ((float(index) + 0.5) * stepSize - 1.0 + ring * stepSize * 1.6 * fine) * 0.95;
    float share = exp(-slope * slope / (2.0 * width * width));
    vec3 wall = normalize(flatNormal * cos(slope) + radial * sin(slope));
    vec3 bounce = reflect(seen, wall);
    float facing = clamp(-dot(seen, wall), 0.0, 1.0);
    float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
    gathered += share * fresnel * step(0.0, bounce.y) * roomStreak(at, normalize(bounce + vec3(0.0, 1e-4, 0.0)), 1.21 / taps);
    total += share;
  }
  gathered *= (0.85 + 0.3 * ring * fine + 0.16 * ringWide) / total;

  vec2 bend = flatNormal.xz * 0.6;
  vec4 look = mirrorMatrix * vec4(at, 1.0);
  vec2 where = look.xy / look.w + bend;
  vec4 mirrored = texture2D(mirrorMap, where);
  vec4 blurred = textureLod(mirrorMap, where, 3.5);
  float facing = clamp(-dot(seen, flatNormal), 0.0, 1.0);
  float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
  vec3 flatLight = roomLight(at, reflect(seen, flatNormal), 0.006);
  flatLight = mix(flatLight, mirrored.rgb / max(mirrored.a, 0.001), mirrored.a);
  float land = mix(1.0, mix(0.42, 0.16, loud), groove.g);
  return gathered * groove.g * mix(0.35, 1.1, loud) * (1.0 - 0.55 * blurred.a) + flatLight * fresnel * land;
}
`

const vinylSurface = `
diffuseColor.rgb = vec3(0.0045);
roughnessFactor = 0.5;
float speck = texture2D(wearMap, vPart.xz * 0.043).b * 0.55 + texture2D(wearMap, vPart.zx * 0.117 + 0.2).b * 0.35;
speck *= 1.0 - 0.75 * smoothstep(0.0, 0.05, abs(turning));
diffuseColor.rgb += vec3(0.11, 0.105, 0.1) * speck;
`

const vinylLight = `
vec3 vinylNormal;
vec3 vinylShine = vinylLight(vWorld, normalize(vWorld - cameraPosition), normalize(vWorld.xz - recordMiddle), vinylNormal);
float hairline = texture2D(wearMap, vPart.xz * 0.021 + 0.4).g * (1.0 - 0.8 * smoothstep(0.0, 0.05, abs(turning)));
vinylShine += hairline * hairline * 0.05 * roomTiles;
radiance = vec3(0.0);
clearcoatRadiance = vec3(0.0);
`

function vinylMaterial(shared: SharedFinish, light: RoomLight, mirror: MirrorUniforms, deck: DeckId) {
  const seed = deck === "a" ? 12 : 47
  const { x, z } = recordPoint(deck)
  const uniforms: VinylUniforms = {
    grooveMap: { value: pressedGrooves(seed) },
    turning: { value: 0 },
  }
  const material = finished(
    new MeshStandardMaterial({ color: 0x050505, roughness: 0.5 }),
    shared,
    "vinyl",
    { scale: 0.02, smudge: 0 },
    {
      declare: vinylDeclare,
      surface: vinylSurface,
      light: vinylLight,
      shade: "totalEmissiveRadiance += vinylShine;\nreflectedLight.directSpecular = vec3(0.0);",
      uniforms: { ...roomUniforms(light), ...mirror, ...uniforms, recordMiddle: { value: new Vector2(x, z) } },
    },
  )
  return { material, uniforms }
}

const labelDeclare = `
uniform float turning;
uniform sampler2D paperMap;
`

const labelSurface = `
vec3 paper = vec3(0.0);
for (int index = 0; index < 7; index++) {
  float swing = (float(index) / 6.0 - 0.5) * turning;
  vec2 at = mat2(cos(swing), sin(swing), -sin(swing), cos(swing)) * vPart.xz;
  paper += texture2D(paperMap, vec2(at.x, -at.y) / ${(labelRadius * 2).toFixed(2)} + 0.5).rgb;
}
float ridge = length(vPart.xz);
float pressed = smoothstep(0.05, 0.0, abs(ridge - 1.75)) + smoothstep(0.05, 0.0, abs(ridge - 4.62));
diffuseColor.rgb = paper / 7.0 * (0.93 + 0.1 * wornFine.r) * (1.0 - 0.16 * pressed);
roughnessFactor = 0.62;
`

function labelMaterial(shared: SharedFinish, turning: IUniform<number>) {
  const paper: IUniform = { value: canvasTexture(1, () => undefined, true) }
  const material = finished(
    new MeshStandardMaterial({ roughness: 0.62 }),
    shared,
    "label",
    { scale: 0.09, smudge: 0.1, dust: 0.03 },
    { declare: labelDeclare, surface: labelSurface, uniforms: { paperMap: paper, turning } },
  )
  return { material, paper }
}

const strobeDotsPerTurn = [170, 174, 180, 186] as const
const strobeFlashes = 100

const rimFrom = turntable.top + 0.1
const rimHeight = platterTop - 0.25 - rimFrom

const rimDeclare = `
uniform vec4 rimLook;
`

const rimSurface = `
float along = atan(vPart.z, vPart.x) / 6.2831853;
float up = (vPart.y - ${rimFrom.toFixed(3)}) / ${rimHeight.toFixed(3)};
float rimShine = 0.0;
float strobeNear = 0.0;
if (up > 0.02 && up < 0.98) {
  float row = floor(up * 4.0);
  float count = row < 0.5 ? ${String(strobeDotsPerTurn[0])}.0 : row < 1.5 ? ${String(strobeDotsPerTurn[1])}.0 : row < 2.5 ? ${String(strobeDotsPerTurn[2])}.0 : ${String(strobeDotsPerTurn[3])}.0;
  float soft = fwidth(up * 4.0) * 0.8 + 0.04;
  float softAlong = fwidth(vPart.x + vPart.z) * count / 98.0 * 0.8 + 0.05;
  float tall = 1.0 - smoothstep(0.32 - soft, 0.32 + soft, abs(fract(up * 4.0) - 0.5));
  float still = 1.0 - smoothstep(0.31 - softAlong, 0.31 + softAlong, abs(fract((along + rimLook.y) * count) - 0.5));
  float away = abs(fract(along - rimLook.x + 0.5) - 0.5);
  strobeNear = exp(-away * away * 900.0);
  rimShine = tall * mix(still, 0.62, rimLook.z);
  totalEmissiveRadiance += vec3(3.4, 0.24, 0.1) * strobeNear * (0.05 + tall * still) * rimLook.w;
}
diffuseColor.rgb = mix(diffuseColor.rgb * 0.16, vec3(0.86, 0.86, 0.85), rimShine);
if (up >= 0.98 || up <= 0.02) diffuseColor.rgb = vec3(0.8, 0.8, 0.79);
roughnessFactor = mix(roughnessFactor, 0.2, rimShine);
`

function rimMaterial(shared: SharedFinish) {
  const uniforms = { rimLook: { value: new Vector4(0, 0, 0, 1) } }
  const material = finished(
    new MeshPhysicalMaterial({ color: 0xb8bbbf, metalness: 0.95, roughness: 0.34 }),
    shared,
    "rim",
    { scale: 0.06, smudge: 0.12 },
    { declare: rimDeclare, surface: rimSurface, uniforms },
  )
  return { material, uniforms }
}

type VinylParts = {
  vinyl: ReturnType<typeof vinylMaterial>
  label: ReturnType<typeof labelMaterial>
  rim: ReturnType<typeof rimMaterial>
}

function recordMaterials(shared: SharedFinish, light: RoomLight, mirror: MirrorUniforms): Record<DeckId, VinylParts> {
  const made = (deck: DeckId): VinylParts => {
    const vinyl = vinylMaterial(shared, light, mirror, deck)
    return { vinyl, label: labelMaterial(shared, vinyl.uniforms.turning), rim: rimMaterial(shared) }
  }
  return { a: made("a"), b: made("b") }
}

const wrap = (value: number) => value - Math.floor(value)

/**
 * Turns a platter's dots, `turn` radians on at `seconds` and going at `speed`. They show where the strobe's last flash
 * caught them, so the row whose dots pass once a flash stands still and the others creep, as on a real deck.
 */
function turnRim({ uniforms }: VinylParts["rim"], turn: number, speed: number, seconds: number, strobeAt: number) {
  const sinceFlash = wrap(seconds * strobeFlashes) / strobeFlashes
  const caught = -(turn - speed * sinceFlash) / (Math.PI * 2)
  uniforms.rimLook.value.set(strobeAt, wrap(caught), Math.min(1, Math.abs(speed) / 1.5), 1)
}

export { grooveTexture, recordMaterials, turnRim }
export type { MirrorUniforms, VinylParts }
