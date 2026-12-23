import { bucketPosition, valueAtPosition, type HistogramBucket, type NumberRange } from "@/lib/histogram-buckets"
import type { NumberUnit } from "@/lib/filter-schema"

const stepsAcross = 240

const exact = (value: number) => Number(value.toPrecision(12))

const roundSteps = [5, 2.5, 2, 1] as const

function roundStepWithin(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw))
  return exact((roundSteps.find((candidate) => exact(candidate * power) <= raw) ?? 1) * power)
}

function roundedIn(raw: number, rounding: number, bucket: HistogramBucket, last: boolean): number {
  let multiple = Math.round(raw / rounding)
  const valueOf = (times: number) => exact(times * rounding)
  if (last) return Math.min(Math.max(valueOf(multiple), bucket.from), bucket.to)
  while (valueOf(multiple) >= bucket.to) multiple--
  return Math.max(valueOf(multiple), bucket.from)
}

/** Writes a value: a function as given, the unit's text, or `Intl.NumberFormat` with these options. */
function valueWriter(
  locale: string | undefined,
  format: Intl.NumberFormatOptions | ((value: number) => string) | undefined,
  unit: NumberUnit | undefined,
) {
  if (typeof format === "function") return format
  if (format === undefined && unit) return unit.text
  const numbers = new Intl.NumberFormat(locale, format ?? { maximumFractionDigits: 2 })
  return (value: number) => numbers.format(value)
}

/** The slider's steps over the buckets: each bucket takes the same share of the track, whatever its width. */
type RangeScale = {
  domain: NumberRange | null
  steps: number
  perBucket: number
  valueAt: (position: number) => number
  positionOf: (value: number) => number
}

function rangeScale(buckets: readonly HistogramBucket[], step: number | undefined): RangeScale {
  const first = buckets[0]
  const last = buckets.at(-1)
  const domain = first && last ? { min: first.from, max: last.to } : null
  const perBucket = Math.max(1, Math.round(stepsAcross / Math.max(1, buckets.length)))
  const steps = domain && domain.max > domain.min ? buckets.length * perBucket : 0
  const valueAt = (position: number) => {
    if (!domain || position <= 0) return domain?.min ?? 0
    if (position >= steps) return domain.max
    const index = Math.floor(position / perBucket)
    const bucket = buckets[index]
    if (!bucket || position === index * perBucket) return bucket?.from ?? domain.max
    const width = bucket.to - bucket.from
    if (width <= 0) return bucket.from
    const raw = valueAtPosition(buckets, position / perBucket)
    return roundedIn(raw, step ?? roundStepWithin(width / perBucket), bucket, index === buckets.length - 1)
  }
  const positionOf = (value: number) => {
    let position = Math.round(bucketPosition(buckets, value) * perBucket)
    const direction = valueAt(position) < value ? 1 : -1
    const fits = (next: number) =>
      next >= 0 && next <= steps && (direction > 0 ? valueAt(next) <= value : valueAt(next) >= value)
    while (valueAt(position) !== value && fits(position + direction)) position += direction
    return position
  }
  return { domain, steps, perBucket, valueAt, positionOf }
}

/**
 * The thumbs after a key moved one of them: on past positions that give the same value, which a `step` wider than a
 * slider step leaves, so each key changes the value. It stops at the other thumb and at the ends.
 */
function stepPast(scale: RangeScale, next: readonly number[], thumb: number, was: number): number[] {
  const position = next[thumb]
  if (position === undefined) return [...next]
  const direction = Math.sign(position - scale.positionOf(was))
  if (direction === 0) return [...next]
  const low = thumb === 0 ? 0 : (next[0] ?? 0)
  const high = thumb === 0 ? (next[1] ?? scale.steps) : scale.steps
  const beyond = (value: number) => (direction > 0 ? value > was : value < was)
  let at = position
  while (!beyond(scale.valueAt(at)) && at + direction >= low && at + direction <= high) at += direction
  return next.map((other, index) => (index === thumb ? at : other))
}

export { rangeScale, stepPast, valueWriter }
export type { RangeScale }
