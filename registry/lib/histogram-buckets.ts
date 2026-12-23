/** One bar of a histogram: how many values hold `from <= value < to`, with `to` included only in the last bucket. */
type HistogramBucket = { from: number; to: number; count: number }

/** A closed range of numbers, both ends included. */
type NumberRange = { min: number; max: number }

type HistogramOptions = {
  /** About how many buckets. Edges fall on round numbers, so the count can differ by one or two. Default 24. */
  count?: number
  /** The first edge; the lowest value by default. Values below it are left out. */
  min?: number
  /** The last edge; the highest value by default. Values above it are left out. */
  max?: number
  /**
   * The share of values the even buckets cover; the rest go to one last, wider bucket, so a few far values don't
   * squeeze the others into one bar. Default 0.98; 1 keeps every bucket the same width.
   */
  tail?: number
}

const defaultCount = 24
const defaultTail = 0.98
const roundSteps = [1, 2, 2.5, 5, 10] as const

const exact = (value: number) => Number(value.toPrecision(12))

function roundStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = roundSteps.find((candidate) => candidate * power >= raw) ?? 10
  return exact(step * power)
}

function finiteSorted<Row>(rows: Iterable<Row>, valueOf: (row: Row) => number | null | undefined): number[] {
  const values: number[] = []
  for (const row of rows) {
    const value = valueOf(row)
    if (typeof value === "number" && Number.isFinite(value)) values.push(value)
  }
  return values.toSorted((a, b) => a - b)
}

function evenEnd(values: readonly number[], low: number, high: number, tail: number): number {
  if (tail >= 1 || values.length < 20) return high
  const cut = values[Math.floor((values.length - 1) * tail)] ?? high
  return cut > low && high - cut > (cut - low) * 0.5 ? cut : high
}

/**
 * Buckets for a histogram from rows already loaded: `histogramBuckets(orders, (order) => order.total)`. Edges fall
 * on round numbers; values that aren't finite numbers are skipped. No values give no buckets, and one distinct value
 * gives one bucket from that value to itself.
 */
function histogramBuckets<Row>(
  rows: Iterable<Row>,
  valueOf: (row: Row) => number | null | undefined,
  options: HistogramOptions = {},
): HistogramBucket[] {
  const values = finiteSorted(rows, valueOf).filter(
    (value) =>
      (options.min === undefined || value >= options.min) && (options.max === undefined || value <= options.max),
  )
  const low = options.min ?? values[0]
  const high = options.max ?? values.at(-1)
  if (low === undefined || high === undefined) return []
  if (high <= low) return [{ from: low, to: high, count: values.length }]
  const end = evenEnd(values, low, high, options.tail ?? defaultTail)
  const step = roundStep((end - low) / Math.max(1, options.count ?? defaultCount))
  const start = options.min ?? exact(Math.floor(low / step) * step)
  const edges = [start]
  while ((edges.at(-1) ?? end) < end) edges.push(exact(start + edges.length * step))
  if ((edges.at(-1) ?? high) < high) edges.push(high)
  else if (options.max !== undefined) edges[edges.length - 1] = high
  const buckets = edges.slice(1).map((to, index) => ({ from: edges[index] ?? start, to, count: 0 }))
  let index = 0
  for (const value of values) {
    while (index < buckets.length - 1 && value >= (buckets[index]?.to ?? value)) index++
    const bucket = buckets[index]
    if (bucket) bucket.count++
  }
  return buckets
}

/** The highest count, and the height the bars scale to: below the highest when one bar would flatten the rest. */
function histogramScale(buckets: readonly HistogramBucket[]): {
  highest: number
  ceiling: number
} {
  const counts = buckets.map((bucket) => bucket.count).toSorted((a, b) => b - a)
  const highest = counts[0] ?? 0
  const next = counts[1] ?? 0
  const ceiling = counts.length >= 4 && next > 0 && highest > next * 2.5 ? Math.ceil(next * 1.25) : highest
  return { highest, ceiling: Math.max(ceiling, 1) }
}

/** Where `value` falls in bucket units: 0 at the first bucket's `from`, 1 at its `to`, `buckets.length` at the end. */
function bucketPosition(buckets: readonly HistogramBucket[], value: number): number {
  const first = buckets[0]
  const last = buckets.at(-1)
  if (!first || !last || value <= first.from) return 0
  if (value >= last.to) return buckets.length
  let low = 0
  let high = buckets.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if ((buckets[middle]?.to ?? value) <= value) low = middle + 1
    else high = middle
  }
  const bucket = buckets[low] ?? last
  const width = bucket.to - bucket.from
  return low + (width > 0 ? Math.min(1, Math.max(0, (value - bucket.from) / width)) : 0)
}

/** The value at a position in bucket units, the inverse of `bucketPosition`. */
function valueAtPosition(buckets: readonly HistogramBucket[], position: number): number {
  const last = buckets.at(-1)
  if (!last) return 0
  if (position >= buckets.length) return last.to
  const index = Math.max(0, Math.floor(position))
  const bucket = buckets[index] ?? last
  return exact(bucket.from + (position - index) * (bucket.to - bucket.from))
}

/**
 * How many values a range holds, from the buckets: whole buckets inside it, and a share of each bucket it cuts, as if
 * its values were spread evenly. `exact` is false when it cuts one, or when an end of the range touches a bucket that
 * holds that end's value as well as values outside the range: an upper end on the `from` of a bucket with values, or
 * a lower end on the last bucket's `to`, since the buckets can't say how many values sit exactly on it.
 */
function countInRange(buckets: readonly HistogramBucket[], range: NumberRange): { count: number; exact: boolean } {
  let count = 0
  let isExact = true
  const last = buckets.at(-1)
  for (const bucket of buckets) {
    if (bucket.count === 0 || bucket.to < range.min || bucket.from > range.max) continue
    const width = bucket.to - bucket.from
    const covered = width > 0 ? (Math.min(bucket.to, range.max) - Math.max(bucket.from, range.min)) / width : 1
    if (covered >= 1 - 1e-9) count += bucket.count
    else if (covered > 0) {
      count += bucket.count * covered
      isExact = false
    } else if (bucket.from === range.max || (bucket === last && bucket.to === range.min)) isExact = false
  }
  return { count: Math.round(count), exact: isExact }
}

export { bucketPosition, countInRange, histogramBuckets, histogramScale, valueAtPosition }
export type { HistogramBucket, HistogramOptions, NumberRange }
