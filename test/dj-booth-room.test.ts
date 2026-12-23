import { Mesh, Texture } from "three"
import { expect, test } from "vitest"

import { buildRoom } from "@/components/ui/dj-booth-room"
import { boothWall, shownWall } from "@/components/ui/dj-booth-room-wall"

test("the wall's picture covers the band the cameras show, at most 1536 pixels wide", () => {
  expect(boothWall.width).toBe(1536)
  expect(boothWall.x(0)).toBe(boothWall.width / 2)
  expect(boothWall.y(shownWall.top)).toBe(0)
  expect(boothWall.y(shownWall.bottom)).toBeCloseTo(boothWall.height, 0)
  expect(boothWall.width * boothWall.height).toBeLessThan(2048 * 1366 * 0.5)
})

test("the tiled room is five meshes: the wall, the floor, the counter, the tubes and their rails", () => {
  const room = buildRoom({ value: new Texture() })
  const meshes: Mesh[] = []
  room.group.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object)
  })
  expect(meshes).toHaveLength(5)
})
