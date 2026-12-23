import { describe, expect, test } from "vitest"

import { rangeScale, stepPast } from "@/components/ui/range-histogram-scale"
import type { HistogramBucket } from "@/lib/histogram-buckets"

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
}

const exact = (value: number) => Number(value.toPrecision(12))

function fromWidths(start: number, widths: readonly number[]): HistogramBucket[] {
  let from = start
  return widths.map((width, index) => {
    const to = exact(from + width)
    const bucket = { from, to, count: index + 1 }
    from = to
    return bucket
  })
}

const random = seeded(11)
const pick = (low: number, high: number) => exact(low + random() * (high - low))

const cases: { name: string; buckets: HistogramBucket[] }[] = [
  { name: "a wide last bucket", buckets: fromWidths(0, [850, 850, 46_300]) },
  { name: "round tail", buckets: fromWidths(0, [...Array.from({ length: 23 }, () => 100), 45_700]) },
  ...[1, 2, 3].map((round) => ({
    name: `uneven ${String(round)}`,
    buckets: fromWidths(
      pick(-50, 50),
      Array.from({ length: 3 + round * 5 }, () => pick(0.5, 400)),
    ),
  })),
  {
    name: "negative",
    buckets: fromWidths(
      -1000,
      Array.from({ length: 12 }, () => pick(10, 120)),
    ),
  },
  {
    name: "fractions under 1",
    buckets: fromWidths(
      0.013,
      Array.from({ length: 9 }, () => pick(0.001, 0.4)),
    ),
  },
  { name: "a single bucket", buckets: fromWidths(3, [7]) },
  {
    name: "200 buckets",
    buckets: fromWidths(
      0,
      Array.from({ length: 200 }, () => 10),
    ),
  },
]

const widthOf = (bucket: HistogramBucket) => bucket.to - bucket.from

describe.each(cases)("$name", ({ buckets }) => {
  const widest = Math.max(...buckets.map(widthOf))
  const narrowest = Math.min(...buckets.map(widthOf))
  const steps = [undefined, exact(narrowest / 3), exact(widest * 1.5)]
  const edges = [...buckets.map((bucket) => bucket.from), buckets.at(-1)?.to ?? 0]

  test.each(steps)("step %s: every edge is exact, both ways", (step) => {
    const scale = rangeScale(buckets, step)
    edges.forEach((edge, index) => {
      expect(scale.valueAt(index * scale.perBucket)).toBe(edge)
      expect(scale.valueAt(scale.positionOf(edge))).toBe(edge)
    })
  })

  test.each(steps)("step %s: a value never goes down, and stays inside its bucket", (step) => {
    const scale = rangeScale(buckets, step)
    let previous = -Infinity
    for (let position = 0; position <= scale.steps; position++) {
      const value = scale.valueAt(position)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
      const index = Math.floor(position / scale.perBucket)
      const bucket = buckets[index]
      if (!bucket || position % scale.perBucket === 0) continue
      expect(value).toBeGreaterThanOrEqual(bucket.from)
      const inside = index === buckets.length - 1 ? value <= bucket.to : value < bucket.to
      expect(inside, `${String(value)} at ${String(position)}`).toBe(true)
    }
  })

  test.each(steps)("step %s: a value's position gives that value back", (step) => {
    const scale = rangeScale(buckets, step)
    for (let position = 0; position <= scale.steps; position++) {
      const value = scale.valueAt(position)
      expect(scale.valueAt(scale.positionOf(value))).toBe(value)
    }
  })

  test("by default every slider step changes the value", () => {
    const scale = rangeScale(buckets, undefined)
    for (let position = 1; position <= scale.steps; position++)
      expect(scale.valueAt(position)).toBeGreaterThan(scale.valueAt(position - 1))
  })

  test.each(steps)("step %s: each arrow key changes the value until the end", (step) => {
    const scale = rangeScale(buckets, step)
    const values = (direction: number, thumb: number) => {
      let was = thumb === 0 ? edges[0]! : edges.at(-1)!
      let other = thumb === 0 ? scale.steps : 0
      const seen = [was]
      for (let press = 0; press <= scale.steps; press++) {
        const from = scale.positionOf(was)
        const target = from + direction
        if (target < 0 || target > scale.steps) break
        const next = thumb === 0 ? [target, other] : [other, target]
        const moved = stepPast(scale, next, thumb, was)[thumb]!
        was = scale.valueAt(moved)
        seen.push(was)
        other = thumb === 0 ? scale.steps : 0
      }
      return seen
    }
    const up = values(1, 0)
    const down = values(-1, 1)
    expect(up.at(-1)).toBe(edges.at(-1))
    expect(down.at(-1)).toBe(edges[0])
    for (let index = 1; index < up.length; index++) expect(up[index]).toBeGreaterThan(up[index - 1]!)
    for (let index = 1; index < down.length; index++) expect(down[index]).toBeLessThan(down[index - 1]!)
  })
})

test("past a wide bucket's edge, an end moves on from the edge, never back", () => {
  const scale = rangeScale(fromWidths(0, [850, 850, 46_300]), undefined)
  const edge = 2 * scale.perBucket
  expect(scale.valueAt(edge)).toBe(1700)
  expect(scale.valueAt(edge + 1)).toBeGreaterThan(1700)
  expect(scale.valueAt(edge + 2)).toBeGreaterThan(scale.valueAt(edge + 1))
})

test("a single value has nowhere to slide", () => {
  expect(rangeScale([{ from: 4, to: 4, count: 12 }], undefined).steps).toBe(0)
})
