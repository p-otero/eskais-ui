import { expect, test } from "vitest"

import {
  bucketPosition,
  countInRange,
  histogramBuckets,
  histogramScale,
  valueAtPosition,
  type HistogramBucket,
} from "@/lib/histogram-buckets"

const identity = (value: number) => value
const total = (buckets: readonly HistogramBucket[]) => buckets.reduce((sum, bucket) => sum + bucket.count, 0)

test("buckets fall on round edges and count every value once", () => {
  const values = Array.from({ length: 1000 }, (_, index) => (index * 7919) % 1000)
  const buckets = histogramBuckets(values, identity, { count: 10, tail: 1 })
  expect(buckets.map((bucket) => bucket.from)).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800, 900])
  expect(buckets.at(-1)?.to).toBe(1000)
  expect(total(buckets)).toBe(1000)
  expect(buckets.every((bucket) => bucket.count === 100)).toBe(true)
})

test("rows are read through valueOf, and values that aren't finite numbers are skipped", () => {
  const rows = [{ total: 5 }, { total: null }, { total: Number.NaN }, { total: 15 }, { total: undefined }]
  const buckets = histogramBuckets(rows, (row) => row.total, { count: 2 })
  expect(total(buckets)).toBe(2)
})

test("a few far values go to one last, wider bucket instead of squeezing the rest", () => {
  const values = [...Array.from({ length: 200 }, (_, index) => index % 100), 50_000]
  const buckets = histogramBuckets(values, identity, { count: 10 })
  const last = buckets.at(-1)
  expect(last).toMatchObject({ to: 50_000, count: 1 })
  expect(buckets.length).toBeGreaterThan(5)
  expect(total(buckets)).toBe(201)
  expect(histogramBuckets(values, identity, { count: 10, tail: 1 })[0]?.count).toBe(200)
})

test("no values give no buckets, and one value gives one", () => {
  expect(histogramBuckets([], identity)).toEqual([])
  expect(histogramBuckets([7, 7, 7], identity)).toEqual([{ from: 7, to: 7, count: 3 }])
})

test("min and max set the edges and leave out what falls outside", () => {
  const buckets = histogramBuckets([-5, 0, 3, 9.5, 10, 12], identity, { min: 0, max: 10, count: 5 })
  expect(buckets[0]?.from).toBe(0)
  expect(buckets.at(-1)?.to).toBe(10)
  expect(total(buckets)).toBe(4)
})

test("decimal edges don't drift", () => {
  const buckets = histogramBuckets([0, 0.3, 0.7, 1], identity, { count: 10, tail: 1 })
  expect(buckets.map((bucket) => bucket.from)).toContain(0.3)
})

test("the scale stops below one bar that would flatten the rest", () => {
  const buckets = [5, 6, 4, 200, 5].map((count, index) => ({ from: index, to: index + 1, count }))
  const { highest, ceiling } = histogramScale(buckets)
  expect(highest).toBe(200)
  expect(ceiling).toBe(8)
  expect(histogramScale([{ from: 0, to: 1, count: 3 }]).ceiling).toBe(3)
  expect(histogramScale([]).ceiling).toBe(1)
})

test("positions run one per bucket, whatever its width, and map back to values", () => {
  const buckets = [
    { from: 0, to: 10, count: 1 },
    { from: 10, to: 20, count: 1 },
    { from: 20, to: 1000, count: 1 },
  ]
  expect(bucketPosition(buckets, 15)).toBe(1.5)
  expect(bucketPosition(buckets, 510)).toBe(2.5)
  expect(bucketPosition(buckets, -4)).toBe(0)
  expect(bucketPosition(buckets, 5000)).toBe(3)
  expect(valueAtPosition(buckets, 2.5)).toBe(510)
  expect(valueAtPosition(buckets, 3)).toBe(1000)
})

test("a range counts whole buckets and a share of the ones it cuts", () => {
  const buckets = [
    { from: 0, to: 10, count: 10 },
    { from: 10, to: 20, count: 20 },
    { from: 20, to: 30, count: 30 },
  ]
  expect(countInRange(buckets, { min: 10, max: 19 })).toEqual({ count: 18, exact: false })
  expect(countInRange(buckets, { min: 0, max: 30 })).toEqual({ count: 60, exact: true })
  expect(countInRange(buckets, { min: 15, max: 25 })).toEqual({ count: 25, exact: false })
})

test("a bucket holds from <= value < to, the last one its to as well, and a count is exact only when that settles it", () => {
  const values = [2, 4, 10, 12, 20]
  const buckets = histogramBuckets(values, (value) => value, { min: 0, max: 20, count: 2, tail: 1 })
  expect(buckets).toEqual([
    { from: 0, to: 10, count: 2 },
    { from: 10, to: 20, count: 3 },
  ])
  const held = (min: number, max: number) => values.filter((value) => value >= min && value <= max).length
  // Spec: an upper end on an inner edge also takes the values on it, which sit in the next bucket: 916 counted, 917 shown.
  expect(held(0, 10)).toBe(3)
  expect(countInRange(buckets, { min: 0, max: 10 })).toEqual({ count: 2, exact: false })
  expect(held(10, 20)).toBe(3)
  expect(countInRange(buckets, { min: 10, max: 20 })).toEqual({ count: 3, exact: true })
  expect(countInRange(buckets, { min: 20, max: 20 }).exact).toBe(false)
  const nextEmpty = [
    { from: 0, to: 10, count: 2 },
    { from: 10, to: 20, count: 0 },
  ]
  expect(countInRange(nextEmpty, { min: 0, max: 10 })).toEqual({ count: 2, exact: true })
})
