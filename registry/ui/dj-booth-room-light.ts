import { BackSide, BoxGeometry, Color, Mesh, PMREMGenerator, Scene, ShaderMaterial, type WebGLRenderer } from "three"

import { backWall, type BoothRoom } from "@/components/ui/dj-booth-room-wall"

/** A room as light: how bright its tiles are, and the colour its lamps shine at. */
type RoomLight = { tiles: Color; panel: Color; tube: Color }

const room = { side: 180, floor: -92, ceiling: 170, back: backWall.z, front: 230 }
const panels = { x: 74, z: 34, halfWidth: 60, halfDepth: 15 }
/** Two upright tubes on the back wall, and a long one lying above what the cameras show, for the records to catch. */
const tubes = { x: 96, y: 52, half: 75, radius: 1.6, out: 4.5 }
const strip = { y: 124, half: 128, radius: 2.4 }

const lightOf = {
  tiles: { tiles: new Color(0.62, 0.62, 0.6), panel: new Color(9.6, 9, 8.1), tube: new Color(13.5, 14.4, 15.4) },
  none: { tiles: new Color(0.024, 0.024, 0.028), panel: new Color(10.5, 9.6, 8.4), tube: new Color(9.5, 11, 14) },
} satisfies Record<BoothRoom, RoomLight>

const roomUniforms = ({ tiles, panel, tube }: RoomLight) => ({
  roomTiles: { value: tiles },
  roomPanel: { value: panel },
  roomTube: { value: tube },
})

const g = (value: number) => (Number.isInteger(value) ? `${String(value)}.` : String(value))

/**
 * The room as a function: `roomLight(from, along, spread)` is the light that reaches a point from a direction, blurred
 * by `spread` (the tangent of half the cone it gathers), and `roomStreak` a cheaper one where the lamps
 * outshine the walls, as in the walls of a groove.
 * Everything that reflects the room asks it from where it stands, so reflections slide as they do in a real one.
 */
const roomGlsl = `
uniform vec3 roomTiles;
uniform vec3 roomPanel;
uniform vec3 roomTube;

float roomOverlap(float p, float middle, float halfSize, float s) {
  vec2 ends = (middle + vec2(halfSize, -halfSize) - p) / s;
  vec2 within = smoothstep(-1.6, 1.6, ends);
  return within.x - within.y;
}

vec3 roomExit(vec3 from, vec3 along, out float t) {
  vec3 safe = along + vec3(1e-5);
  vec3 far = max((vec3(-${g(room.side)}, ${g(room.floor)}, ${g(room.back)}) - from) / safe, (vec3(${g(room.side)}, ${g(room.ceiling)}, ${g(room.front)}) - from) / safe);
  t = min(min(far.x, far.y), far.z);
  return vec3(step(far.x, t), step(far.y, t), step(far.z, t));
}

vec3 roomLamps(vec3 at, vec3 along, vec3 side, float s) {
  if (side.y > 0.5 && along.y > 0.0) {
    float across = roomOverlap(abs(at.x), ${g(panels.x)}, ${g(panels.halfWidth)}, s);
    float corner = smoothstep(0.0, 50.0, at.z - ${g(room.back)});
    return roomPanel * corner * across * roomOverlap(at.z, ${g(panels.z)}, ${g(panels.halfDepth)}, s);
  }
  if (side.z > 0.5 && along.z < 0.0) {
    float upright = roomOverlap(abs(at.x), ${g(tubes.x)}, ${g(tubes.radius)}, s) * roomOverlap(at.y, ${g(tubes.y)}, ${g(tubes.half)}, s);
    float lying = roomOverlap(at.y, ${g(strip.y)}, ${g(strip.radius)}, s) * roomOverlap(at.x, 0.0, ${g(strip.half)}, s);
    return roomTube * smoothstep(0.0, 36.0, ${g(room.ceiling)} - at.y) * max(upright, lying);
  }
  return vec3(0.0);
}

float roomTone(vec3 at, vec3 along, vec3 side) {
  if (side.y > 0.5) return along.y > 0.0 ? 1.0 : 0.12;
  float height = smoothstep(${g(room.floor)}, 120.0, at.y);
  float near = side.z > 0.5 && along.z < 0.0 ? 1.18 : 0.78;
  return mix(near * mix(0.42, 1.12, height), 1.0, smoothstep(96.0, 168.0, at.y));
}

vec3 roomStreak(vec3 from, vec3 along, float spread) {
  float t;
  vec3 side = roomExit(from, along, t);
  vec3 at = from + along * t;
  return roomTiles * 0.3 * roomTone(at, along, side) + roomLamps(at, along, side, max(0.4, spread * t));
}

float roomGrout(vec2 at, float s) {
  float row = floor(at.y / 7.5);
  vec2 cell = vec2(mod(at.x + mod(row, 2.0) * 7.5, 15.0), mod(at.y, 7.5));
  vec2 edge = min(cell, vec2(15.0, 7.5) - cell);
  return (1.0 - smoothstep(0.1, 0.35 + s, min(edge.x, edge.y))) * (1.0 - smoothstep(0.6, 3.0, s));
}

vec3 roomLight(vec3 from, vec3 along, float spread) {
  float t;
  vec3 side = roomExit(from, along, t);
  vec3 at = from + along * t;
  float s = max(0.25, spread * t);
  vec3 seen = roomTiles * roomTone(at, along, side);
  if (side.y < 0.5) {
    vec2 tile = side.x > 0.5 ? at.zy : at.xy;
    seen *= 1.0 - 0.45 * roomGrout(tile - vec2(0.0, ${g(room.floor)}), s);
    if (along.z > 0.0 && side.z > 0.5)
      seen *= 1.0 - 0.9 * roomOverlap(at.x, 96.0, 42.0, s) * roomOverlap(at.y, 6.0, 98.0, s);
  }
  seen += roomLamps(at, along, side, s);
  if (along.z > 0.02 && from.z < 74.0) {
    float reach = (76.0 - from.z) / along.z;
    vec3 person = from + along * reach;
    float soft = max(1.5, spread * reach);
    float body = roomOverlap(person.x, 0.0, 21.0, soft) * roomOverlap(person.y, -34.0, 82.0, soft);
    float head = 1.0 - smoothstep(9.0 - soft * 0.5, 9.0 + soft, length((person.xy - vec2(0.0, 61.0)) * vec2(1.0, 0.8)));
    seen = mix(seen, roomTiles * 0.05, max(body, head));
  }
  if (along.y < -0.01 && from.y > 0.0) {
    float reach = -from.y / along.y;
    vec3 below = from + along * reach;
    float soft = max(1.0, spread * reach);
    float table = roomOverlap(below.x, 0.0, 75.0, soft) * roomOverlap(below.z, 4.0, 44.0, soft);
    seen = mix(seen, roomTiles * vec3(0.09, 0.075, 0.065), table);
  }
  return seen;
}
`

const captureVertex = `
varying vec3 vAlong;
void main() {
  vAlong = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const captureFragment = `
${roomGlsl}
varying vec3 vAlong;
void main() {
  gl_FragColor = vec4(min(roomLight(vec3(0.0, 17.0, 2.0), normalize(vAlong), 0.004), vec3(16.0)), 1.0);
}
`

/** The room as seen from the booth, prefiltered for every material that reflects it. Dispose the result with the scene. */
function roomEnvironment(renderer: WebGLRenderer, light: RoomLight, size: number) {
  const inside = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: roomUniforms(light),
    vertexShader: captureVertex,
    fragmentShader: captureFragment,
  })
  const walls = new Mesh(new BoxGeometry(20, 20, 20), inside)
  const scene = new Scene()
  scene.add(walls)
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromScene(scene, 0, 0.1, 100, { size })
  walls.geometry.dispose()
  inside.dispose()
  pmrem.dispose()
  return environment
}

/** A point of the room the booth is lit from, and its share of the light. */
type LightSample = { x: number; y: number; z: number; weight: number }

const golden = Math.PI * (3 - Math.sqrt(5))

/** Points over the lamps and the bright walls, for the booth's soft shadows to be gathered from. */
function lightSamples(count: number, open: boolean): LightSample[] {
  const samples: LightSample[] = []
  const spread = (total: number, weight: number, at: (u: number, v: number) => Omit<LightSample, "weight">) => {
    for (let index = 0; index < total; index++) {
      const u = (index + 0.5) / total
      samples.push({ ...at(u, (index * 0.618034) % 1), weight: weight / total })
    }
  }
  const fromPanels = Math.round(count * 0.4)
  spread(fromPanels, 0.44, (u, v) => {
    const right = u >= 0.5
    const along = right ? u * 2 - 1 : u * 2
    return {
      x: (right ? 1 : -1) * panels.x + (along * 2 - 1) * panels.halfWidth,
      y: room.ceiling,
      z: panels.z + (v * 2 - 1) * panels.halfDepth,
    }
  })
  spread(Math.round(count * 0.15), 0.16, (u) => ({ x: (u * 2 - 1) * strip.half, y: strip.y, z: room.back + 3 }))
  spread(Math.round(count * 0.05), 0.04, (u) => ({
    x: u < 0.5 ? -tubes.x : tubes.x,
    y: 20 + ((u * 4) % 1) * 90,
    z: room.back + 4,
  }))
  const around = Math.round(count * 0.4)
  for (let index = 0; index < around; index++) {
    const up = Math.sqrt((index + 0.5) / around)
    const flat = Math.sqrt(1 - up * up)
    const angle = index * golden
    samples.push({
      x: Math.cos(angle) * flat * 170,
      y: 8 + up * 160,
      z: Math.sin(angle) * flat * 170,
      weight: (open ? 0.36 : 0.12) / around,
    })
  }
  return samples
}

export { lightOf, lightSamples, room, roomEnvironment, roomGlsl, roomUniforms, strip, tubes }
export type { LightSample, RoomLight }
