import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  type IUniform,
} from "three"

import { lightOf, room, roomGlsl, roomUniforms, tubes } from "@/components/ui/dj-booth-room-light"
import { backWall, shownWall } from "@/components/ui/dj-booth-room-wall"
import { joined } from "@/components/ui/dj-booth-shapes"
import { isBitmap, type Surface } from "@/lib/three-textures"

/** A room built around the booth. */
type BuiltRoom = {
  group: Group
  /** Lays `marks` (a picture of the back wall's shown band, drawn upside down or not as `flipY`) on the tiles. */
  setMarks: (marks: Surface | ImageBitmap) => void
}

const wallVertex = `
varying vec3 vWorld;
varying vec3 vOut;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vOut = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const g = (value: number) => (Number.isInteger(value) ? `${String(value)}.` : String(value))

const wallFragment = `
${roomGlsl}
uniform sampler2D wearMap;
uniform sampler2D marksMap;
uniform float marked;
uniform vec3 body;
uniform vec2 tileSize;
varying vec3 vWorld;
varying vec3 vOut;

float hash(vec2 at) {
  return fract(sin(dot(at, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 out3 = normalize(vOut);
  bool upright = abs(out3.y) < 0.5;
  vec2 at = upright ? vec2(vWorld.x, vWorld.y - ${g(room.floor)}) : vWorld.xz;
  vec3 across = vec3(1.0, 0.0, 0.0);
  vec3 above = upright ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);

  float row = floor(at.y / tileSize.y);
  float shift = upright ? mod(row, 2.0) * tileSize.x * 0.5 : 0.0;
  vec2 cell = vec2(at.x + shift, at.y);
  vec2 id = floor(cell / tileSize);
  vec2 inside = cell - id * tileSize;
  vec2 edge = min(inside, tileSize - inside);
  float pixel = max(fwidth(at.x), fwidth(at.y));
  float grout = 0.13 + 0.05 * hash(id + 3.0);
  float tile = smoothstep(grout - pixel * 0.7, grout + pixel * 0.7 + 0.03, min(edge.x, edge.y));

  vec2 lean = (vec2(hash(id), hash(id + 17.0)) - 0.5) * 0.034;
  vec2 pillow = sign(inside - tileSize * 0.5) * exp(-edge / 0.26) * 0.62;
  vec2 ripple = (vec2(texture2D(wearMap, at * 0.021).r, texture2D(wearMap, at.yx * 0.019 + 0.4).r) - 0.5) * 0.02;
  vec2 tilt = (lean + pillow + (upright ? ripple : ripple * 0.2)) * tile;
  vec3 normal = normalize(out3 + across * tilt.x + above * tilt.y);

  vec4 grime = texture2D(wearMap, at * 0.0052);
  float drip = texture2D(wearMap, vec2(at.x * 0.034, at.y * 0.0016)).r;
  float fine = texture2D(wearMap, at * 0.05).r;
  float shade = 1.0 + (hash(id + 5.0) - 0.5) * 0.1;
  vec3 colour = body * shade * (1.0 - 0.1 * smoothstep(0.5, 0.85, drip) - 0.07 * smoothstep(0.45, 0.8, grime.r));
  colour = mix(colour, colour * vec3(0.93, 0.88, 0.78), 0.5 * smoothstep(0.55, 0.9, grime.r) * smoothstep(0.9, 0.0, min(edge.x, edge.y)));
  vec3 joint = body * vec3(0.5, 0.485, 0.455) * (0.7 + 0.5 * fine);
  colour = mix(joint, colour, tile);
  float gloss = 1.0;
  if (marked > 0.5 && upright && vWorld.y > ${g(shownWall.bottom)} && vWorld.y < ${g(shownWall.top)}) {
    vec2 spot = vec2(vWorld.x / ${g(backWall.width)} + 0.5, (${g(shownWall.top)} - vWorld.y) / ${g(shownWall.top - shownWall.bottom)});
    vec4 mark = texture2D(marksMap, spot);
    float cover = mark.a * mix(0.82, 1.0, tile);
    colour = mix(colour, mark.rgb / max(mark.a, 0.001) * (0.86 + 0.28 * fine), cover);
    gloss = 1.0 - 0.6 * cover;
  }

  vec3 light = roomTiles * 0.86;
  for (int index = 0; index < 6; index++) {
    vec3 from = vec3(float(index) * 42.0 - 105.0, ${g(room.ceiling)}, 34.0) - vWorld;
    float far = dot(from, from);
    from /= sqrt(far);
    light += roomPanel * 760.0 * max(dot(normal, from), 0.0) * from.y / far * 0.3183;
  }
  if (upright) {
    for (int index = 0; index < 2; index++) {
      vec3 tube = vec3(index == 0 ? -${g(tubes.x)} : ${g(tubes.x)}, clamp(vWorld.y, ${g(tubes.y - tubes.half)}, ${g(tubes.y + tubes.half)}), ${g(room.back + tubes.out)});
      vec3 from = tube - vWorld;
      float far = dot(from, from) + 3.0;
      light += roomTube * ${g(tubes.radius)} * max(dot(normal, from), 0.0) / far * 0.9;
    }
  }
  float booth = 1.0 - smoothstep(60.0, 95.0, abs(vWorld.x));
  float shadow = upright ? mix(1.0, smoothstep(-34.0, 30.0, vWorld.y) * 0.62 + 0.38, booth) : 1.0 - 0.85 * booth * (1.0 - smoothstep(20.0, 90.0, abs(vWorld.z)));
  vec3 seen = colour * light * shadow * mix(0.82, 1.0, tile);

  vec3 along = normalize(vWorld - cameraPosition);
  float facing = clamp(-dot(along, normal), 0.0, 1.0);
  float fresnel = 0.05 + 0.95 * pow(1.0 - facing, 5.0);
  float rough = mix(0.34, upright ? 0.035 + 0.06 * grime.r : 0.13 + 0.05 * grime.r, tile) + (1.0 - gloss) * 0.3;
  vec3 bounce = reflect(along, normal);
  vec3 mirrored = roomLight(vWorld + normal * 0.1, bounce, rough);
  if (upright) {
    for (int index = 0; index < 2; index++) {
      vec2 tube = vec2(index == 0 ? -${g(tubes.x)} : ${g(tubes.x)}, ${g(room.back + tubes.out)}) - vWorld.xz;
      float reach = max(dot(tube, normalize(bounce.xz)), 0.0);
      float miss = length(tube - normalize(bounce.xz) * reach);
      float wide = ${g(tubes.radius)} + rough * reach;
      mirrored += roomTube * (${g(tubes.radius)} / wide) * (1.0 - smoothstep(wide * 0.6, wide * 1.4, miss)) * step(0.001, reach);
    }
  }
  seen += mirrored * fresnel * mix(0.25, 1.0, tile) * mix(0.55, 1.0, shadow) * gloss;
  if (upright) {
    float lip = (tileSize.y - inside.y - grout - 0.1) / max(0.09, pixel);
    seen += (roomPanel * 0.045 + roomTiles * 0.1) * exp(-lip * lip) * (0.09 / max(0.09, pixel)) * (0.5 + 0.5 * hash(id + 9.0)) * shadow * gloss;
  }
  gl_FragColor = vec4(min(seen, vec3(14.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function tiled(wearMap: IUniform, body: number, tileSize: readonly [number, number]) {
  const uniforms = {
    ...roomUniforms(lightOf.tiles),
    wearMap,
    marksMap: { value: new Texture() },
    marked: { value: 0 },
    body: { value: new Color(body) },
    tileSize: { value: [...tileSize] },
  }
  return new ShaderMaterial({ uniforms, vertexShader: wallVertex, fragmentShader: wallFragment })
}

function lampGlass() {
  const glass = tubes.x
  const shapes = [-glass, glass].map((x) =>
    new CylinderGeometry(tubes.radius, tubes.radius, tubes.half * 2, 20).translate(x, tubes.y, room.back + tubes.out),
  )
  return new Mesh(joined(shapes), new MeshBasicMaterial({ color: lightOf.tiles.tube.clone().multiplyScalar(0.6) }))
}

function lampRails() {
  const rails = [-tubes.x, tubes.x].flatMap((x) => [
    new BoxGeometry(4.2, tubes.half * 2 + 6, 1.8).translate(x, tubes.y, room.back + 0.9),
    new BoxGeometry(3.6, 2.6, 5.4).translate(x, tubes.y - tubes.half - 1.4, room.back + 3),
  ])
  return new Mesh(joined(rails), new MeshBasicMaterial({ color: new Color(0.5, 0.5, 0.49) }))
}

/** A room of white tiles around the booth: the back wall, a dark tiled floor, two tube lights and a counter. */
function buildRoom(wearMap: IUniform): BuiltRoom {
  const group = new Group()
  const wall = tiled(wearMap, 0xe4e4e0, [15, 7.5])
  const height = room.ceiling - room.floor
  group.add(
    new Mesh(new PlaneGeometry(room.side * 2, height).translate(0, room.floor + height / 2, room.back), wall),
    new Mesh(
      new PlaneGeometry(room.side * 2, room.front - room.back)
        .rotateX(-Math.PI / 2)
        .translate(0, room.floor, (room.front + room.back) / 2),
      tiled(wearMap, 0x3a3a3b, [30, 30]),
    ),
    new Mesh(
      new BoxGeometry(144, -room.floor - 4, 80).translate(0, (room.floor - 4) / 2, 4),
      tiled(wearMap, 0xc9c9c5, [15, 7.5]),
    ),
    lampGlass(),
    lampRails(),
  )
  return {
    group,
    setMarks(marks) {
      const uniforms = wall.uniforms
      const previous: unknown = uniforms.marksMap?.value
      const texture = isBitmap(marks) ? new Texture(marks) : new CanvasTexture(marks)
      texture.flipY = false
      texture.colorSpace = SRGBColorSpace
      texture.premultiplyAlpha = true
      texture.anisotropy = 8
      texture.generateMipmaps = true
      texture.minFilter = LinearMipmapLinearFilter
      texture.needsUpdate = true
      if (uniforms.marksMap) uniforms.marksMap.value = texture
      if (uniforms.marked) uniforms.marked.value = 1
      if (previous instanceof Texture) previous.dispose()
    },
  }
}

export { buildRoom }
export type { BuiltRoom }
