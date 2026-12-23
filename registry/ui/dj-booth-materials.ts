import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type IUniform,
  type Material,
} from "three"

import { finished, wearTexture, type SharedFinish, type Wear } from "@/components/ui/dj-booth-finish"
import { roomGlsl, roomUniforms, type RoomLight } from "@/components/ui/dj-booth-room-light"
import { recordMaterials, type MirrorUniforms } from "@/components/ui/dj-booth-vinyl"
import { canvasTexture, surface, type Context2D } from "@/lib/three-textures"

function glow(context: Context2D, size: number) {
  const center = size / 2
  const fill = context.createRadialGradient(center, center, 0, center, center, center)
  fill.addColorStop(0, "rgb(255 255 255 / 0.9)")
  fill.addColorStop(0.35, "rgb(255 255 255 / 0.3)")
  fill.addColorStop(1, "rgb(255 255 255 / 0)")
  context.fillStyle = fill
  context.fillRect(0, 0, size, size)
}

const woodSurface = `
if (vPartNormal.y > 0.5) {
  float board = floor((vPart.z + 48.0) / 22.0);
  float inBoard = fract((vPart.z + 48.0) / 22.0);
  vec2 at = vPart.xz + vec2(board * 61.0, board * 17.0);
  float drift = texture2D(wearMap, at * vec2(0.0016, 0.012)).r - 0.5;
  float rings = 0.5 + 0.5 * sin((at.y + drift * 16.0) * 2.4);
  float fibre = texture2D(wearMap, at * vec2(0.0042, 0.11) + drift * 0.02).r;
  float pore = smoothstep(0.62, 0.86, texture2D(wearMap, at * vec2(0.02, 0.74)).r);
  float tone = clamp(0.2 + fibre * 0.75 + rings * 0.2 - 0.35 + (fract(sin(board * 91.7) * 437.5) - 0.5) * 0.16, 0.0, 1.0);
  diffuseColor.rgb = mix(vec3(0.011, 0.0075, 0.0055), vec3(0.082, 0.05, 0.031), tone * tone * 1.25);
  diffuseColor.rgb *= 1.0 - 0.55 * pore;
  float seam = 1.0 - smoothstep(0.0025, 0.006, min(inBoard, 1.0 - inBoard));
  diffuseColor.rgb *= 1.0 - 0.9 * seam;
  roughnessFactor = clamp(roughnessFactor + pore * 0.25 + seam * 0.4 - fibre * 0.08, 0.05, 1.0);
}
`

const feltSurface = `
diffuseColor.rgb *= 0.6 + 0.8 * texture2D(wearMap, vPart.xz * 0.5).r;
`

const plateLight = `
{
  vec3 flatter = normalize(mix(nonPerturbedNormal, normal, 0.4));
  vec3 bounce = inverseTransformDirection(reflect(-geometryViewDir, flatter), viewMatrix);
  float rough = mix(roughness, material.roughness, 0.45);
  float spread = rough * rough;
  vec3 near = roomLight(vWorld, bounce, 0.02 + spread * 1.3);
  radiance = mix(radiance, near, smoothstep(0.6, 0.95, vWorldNormal.y));
}
`

const bright = (hex: number, power: number) => new Color(hex).multiplyScalar(power)
const lamp = (hex: number, power: number) => new MeshBasicMaterial({ color: bright(hex, power) })

/** Every material of the booth; a lit part swaps between its `on` and `off` material. */
function materials(light: RoomLight, mirror: MirrorUniforms) {
  const shadeMap: IUniform = { value: null }
  const shaded: IUniform<number> = { value: 0 }
  const detail = { value: 1 }
  const shared: SharedFinish = { wearMap: { value: wearTexture() }, shadeMap, shaded, detail }
  const glowMap = canvasTexture(128, glow, true)
  const haloOf = (hex: number) =>
    new MeshBasicMaterial({
      color: bright(hex, 0.34),
      map: glowMap,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    })
  const solid = (key: string, color: number, metalness: number, roughness: number, wear: Wear) =>
    finished(new MeshStandardMaterial({ color, metalness, roughness }), shared, key, wear)
  const coated = (color: number, roughness: number, clearcoat: number, wear: Wear) =>
    finished(
      new MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness: 0.12 }),
      shared,
      "coated",
      wear,
    )
  const plate = (material: MeshStandardMaterial, key: string, wear: Wear, surfacePatch?: string) =>
    finished(material, shared, key, wear, {
      declare: roomGlsl,
      light: plateLight,
      uniforms: roomUniforms(light),
      ...(surfacePatch === undefined ? {} : { surface: surfacePatch }),
    })
  const button = (hex: number) => {
    const wear = { scale: 0.2, smudge: 0.2 }
    const off = solid("solid", new Color(hex).multiplyScalar(0.05).getHex(), 0, 0.34, wear)
    const on = solid("solid", new Color(hex).multiplyScalar(0.3).getHex(), 0, 0.34, wear)
    on.emissive = new Color(hex)
    on.emissiveIntensity = 3.2
    return { on, off, halo: haloOf(hex) }
  }
  const led = (hex: number) => ({
    on: lamp(hex, 2.3),
    off: solid("solid", new Color(hex).multiplyScalar(0.07).getHex(), 0, 0.25, { scale: 0.2, smudge: 0.1 }),
  })
  return {
    wearMap: shared.wearMap,
    shadeMap,
    shaded,
    detail,
    records: recordMaterials(shared, light, mirror),
    table: plate(
      new MeshStandardMaterial({ color: 0x1a120d, roughness: 0.42 }),
      "wood",
      { scale: 0.016, smudge: 0.13, dust: 0.03 },
      woodSurface,
    ),
    silver: plate(new MeshStandardMaterial({ color: 0xa8abaf, metalness: 0.94, roughness: 0.4 }), "silver", {
      scale: 0.022,
      smudge: 0.08,
      grain: 0.05,
      grainScale: 0.55,
      dust: 0.025,
    }),
    satin: solid("solid", 0xd0d2d5, 1, 0.24, { scale: 0.05, smudge: 0.16 }),
    chrome: solid("solid", 0xe9ebee, 1, 0.07, { scale: 0.06, smudge: 0.08 }),
    steel: solid("solid", 0x8b8e93, 1, 0.3, { scale: 0.08, smudge: 0.2 }),
    gunmetal: solid("solid", 0x1c1d20, 0.7, 0.38, { scale: 0.04, smudge: 0.2 }),
    body: solid("grained", 0x141417, 0, 0.5, {
      scale: 0.02,
      smudge: 0.24,
      grain: 0.32,
      grainScale: 0.42,
      dust: 0.05,
    }),
    gloss: coated(0x08080a, 0.4, 0.8, { scale: 0.05, smudge: 0.2, dust: 0.05 }),
    rubber: solid("grained", 0x101012, 0, 0.78, { scale: 0.06, smudge: 0.2, grain: 0.22, grainScale: 0.5, dust: 0.07 }),
    leather: solid("grained", 0x0c0c0d, 0, 0.46, {
      scale: 0.05,
      smudge: 0.2,
      grain: 0.9,
      grainScale: 0.16,
      dust: 0.03,
    }),
    felt: finished(
      new MeshStandardMaterial({ color: 0x17171a, roughness: 1 }),
      shared,
      "felt",
      { scale: 0.3, smudge: 0, dust: 0.05 },
      { surface: feltSurface },
    ),
    dark: new MeshBasicMaterial({ color: 0x020203 }),
    white: solid("solid", 0xe8e6e0, 0, 0.5, { scale: 0.2, smudge: 0.1 }),
    red: coated(0xb01a12, 0.35, 0.6, { scale: 0.2, smudge: 0.1 }),
    window: coated(0x0a0a0c, 0.2, 1, { scale: 0.06, smudge: 0.2, dust: 0.04 }),
    card: solid("solid", 0xd9d3c6, 0, 0.8, { scale: 0.03, smudge: 0.1, dust: 0.02 }),
    faceplate: plate(
      new MeshStandardMaterial({ map: new CanvasTexture(surface(1)), metalness: 0.2, roughness: 0.44 }),
      "print",
      { scale: 0.024, smudge: 0.1, grain: 0.14, grainScale: 0.5, dust: 0.04 },
    ),
    deckPrint: finished(
      new MeshStandardMaterial({ map: new CanvasTexture(surface(1)), roughness: 0.5, transparent: true }),
      shared,
      "print-clear",
      { scale: 0.024, smudge: 0.1 },
    ),
    led: { signal: led(0x2bff74), hot: led(0xffb52b), peak: led(0xff2a1c) },
    cue: button(0xff9412),
    kill: button(0xff2f1e),
    lamp: lamp(0xffe2b8, 5),
    strobe: lamp(0xff2412, 3),
    ring: new MeshBasicMaterial({
      color: new Color(0x6f9dff).multiplyScalar(1.8),
      transparent: true,
      opacity: 0.9,
    }),
  }
}

type Materials = ReturnType<typeof materials>
/** A lit part's two looks, and the glow around it while it's on. */
type Lit = { on: Material; off: Material; halo?: Material }

export { materials }
export type { Lit, Materials }
