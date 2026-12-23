import {
  BoxGeometry,
  BufferAttribute,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Mesh,
  Path,
  Shape,
  Vector2,
  type BufferGeometry,
  type Group,
  type Material,
} from "three"
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js"

import { stillLayer } from "@/components/ui/dj-booth-bake"

type At = { x: number; z: number }
type Profile = readonly (readonly [radius: number, y: number])[]

function rounded<T extends Path>(path: T, x: number, y: number, width: number, depth: number, corner: number) {
  const [w, d, c] = [width / 2, depth / 2, Math.min(corner, width / 2, depth / 2)]
  path.moveTo(x - w + c, y - d)
  path.lineTo(x + w - c, y - d)
  path.absarc(x + w - c, y - d + c, c, -Math.PI / 2, 0, false)
  path.lineTo(x + w, y + d - c)
  path.absarc(x + w - c, y + d - c, c, 0, Math.PI / 2, false)
  path.lineTo(x - w + c, y + d)
  path.absarc(x - w + c, y + d - c, c, Math.PI / 2, Math.PI, false)
  path.lineTo(x - w, y - d + c)
  path.absarc(x - w + c, y - d + c, c, Math.PI, Math.PI * 1.5, false)
  return path
}

const roundHole = ({ x, z }: At, radius: number) => new Path().absarc(x, -z, radius, 0, Math.PI * 2, true)
const slotHole = ({ x, z }: At, width: number, depth: number, corner: number) =>
  rounded(new Path(), x, -z, width, depth, corner)

type Slab = {
  width: number
  depth: number
  height: number
  corner: number
  bevel: number
  holes?: Path[]
  steps?: number
}

const crease = 0.5

/** A flat body with rounded corners, softened edges and holes through it, standing on y 0. */
function slab({ width, depth, height, corner, bevel, holes = [], steps = 10 }: Slab): BufferGeometry {
  const shape = rounded(new Shape(), 0, 0, width - bevel * 2, depth - bevel * 2, Math.max(0.01, corner - bevel))
  shape.holes = holes
  const extruded = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, height - bevel * 2),
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: steps,
  })
  extruded.rotateX(-Math.PI / 2).translate(0, bevel, 0)
  const smooth = toCreasedNormals(extruded, crease)
  extruded.dispose()
  return smooth
}

function facingOut(profile: Profile) {
  let area = 0
  profile.forEach(([radius, y], index) => {
    const [nextRadius, nextY] = profile[(index + 1) % profile.length] ?? [radius, y]
    area += radius * nextY - nextRadius * y
  })
  const points = profile.map(([radius, y]) => new Vector2(Math.max(radius, 0.0001), y))
  return area < 0 ? points.toReversed() : points
}

/** A round body turned from a profile of radius and height; a corner sharper than about 30° stays sharp. */
function turned(profile: Profile, segments = 64): BufferGeometry {
  const lathe = new LatheGeometry(facingOut(profile), segments)
  const smooth = toCreasedNormals(lathe, crease)
  lathe.dispose()
  return smooth
}

/** A turned body with ridges around it between two heights, as on a rubber knob or a knurled ring. */
function ridged(profile: Profile, ridges: number, deep: number, from: number, to: number, segments = ridges * 6) {
  const lathe = new LatheGeometry(facingOut(profile), segments)
  const position = lathe.getAttribute("position")
  for (let index = 0; index < position.count; index++) {
    const y = position.getY(index)
    if (y < from || y > to) continue
    const [x, z] = [position.getX(index), position.getZ(index)]
    const wave = 0.5 + 0.5 * Math.cos(Math.atan2(z, x) * ridges)
    const radius = Math.hypot(x, z)
    const scale = (radius - deep * wave ** 3) / Math.max(radius, 0.0001)
    position.setX(index, x * scale)
    position.setZ(index, z * scale)
  }
  const smooth = toCreasedNormals(lathe, 0.7)
  lathe.dispose()
  return smooth
}

/** A body cut from a side view (`outline`, in z and y) and drawn out along x, with softened edges. */
function drawnOut(outline: readonly (readonly [z: number, y: number])[], width: number, bevel: number): BufferGeometry {
  const shape = new Shape(outline.map(([z, y]) => new Vector2(-z, y)))
  const extruded = new ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
  })
  extruded.translate(0, 0, -(width - bevel * 2) / 2).rotateY(Math.PI / 2)
  const smooth = toCreasedNormals(extruded, 0.6)
  extruded.dispose()
  return smooth
}

const rod = (radius: number, length: number, segments = 24): BufferGeometry =>
  new CylinderGeometry(radius, radius, length, segments)

const brick = (width: number, height: number, depth: number): BufferGeometry => new BoxGeometry(width, height, depth)

const mergedAttributes = ["position", "normal", "uv"] as const

function plain(geometry: BufferGeometry) {
  const open = geometry.index ? geometry.toNonIndexed() : geometry
  if (open !== geometry) geometry.dispose()
  for (const name of Object.keys(open.attributes))
    if (!mergedAttributes.some((kept) => kept === name)) open.deleteAttribute(name)
  if (!open.hasAttribute("uv"))
    open.setAttribute("uv", new BufferAttribute(new Float32Array(open.getAttribute("position").count * 2), 2))
  return open
}

/** Joins geometries into one, freeing them. */
function joined(geometries: readonly BufferGeometry[]): BufferGeometry {
  const parts = geometries.map(plain)
  const [only] = parts
  if (only && parts.length === 1) return only
  const geometry = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return geometry
}

type Batch = {
  /** Adds a still body in `material`. */
  add: (material: Material, geometry: BufferGeometry, x?: number, y?: number, z?: number) => void
  /** Puts what was added in `group`, one mesh per material; `still` bodies cast the room's baked shade. */
  into: (group: Group, still?: boolean) => void
}

// Perf: the booth has hundreds of still bodies and a dozen materials, so each material is one mesh and one draw call.
function createBatch(): Batch {
  const bodies = new Map<Material, BufferGeometry[]>()
  return {
    add(material, geometry, x = 0, y = 0, z = 0) {
      const moved = geometry.translate(x, y, z)
      const list = bodies.get(material)
      if (list) list.push(moved)
      else bodies.set(material, [moved])
    },
    into(group, still = true) {
      for (const [material, geometries] of bodies) {
        const mesh = new Mesh(joined(geometries), material)
        mesh.receiveShadow = true
        if (still) mesh.layers.enable(stillLayer)
        else mesh.castShadow = true
        group.add(mesh)
      }
      bodies.clear()
    },
  }
}

const flat = (geometry: BufferGeometry) => geometry.rotateX(-Math.PI / 2)

export { brick, createBatch, drawnOut, flat, joined, ridged, rod, rounded, roundHole, slab, slotHole, turned }
export type { Batch, Profile }
