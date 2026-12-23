import type { FilterControlProps } from "@/components/ui/filter-field"
import { RangeHistogram } from "@/components/ui/range-histogram"
import { FilterFieldKind, isNumberFilter, type NumberFilter } from "@/lib/filter-schema"
import { FilterOp } from "@/lib/filter-ast"
import type { HistogramBucket, NumberRange } from "@/lib/histogram-buckets"

function rangeOf(value: NumberFilter | undefined, buckets: readonly HistogramBucket[]): NumberRange | null {
  if (!value) return null
  if (value.op === "between") return { min: value.min, max: value.max }
  const low = buckets[0]?.from ?? value.value
  const high = buckets.at(-1)?.to ?? value.value
  if (value.op === FilterOp.eq) return { min: value.value, max: value.value }
  if (value.op === FilterOp.gt || value.op === FilterOp.gte)
    return { min: value.value, max: Math.max(high, value.value) }
  if (value.op === FilterOp.lt || value.op === FilterOp.lte)
    return { min: Math.min(low, value.value), max: value.value }
  return null
}

/** A number field over its distribution: two thumbs over a histogram, and a `between` filter for its value. */
function RangeControl({ field, value, onValueChange, labels, className, locale, distribution }: FilterControlProps) {
  if (field.kind !== FilterFieldKind.number || !distribution) return null
  return (
    <RangeHistogram
      label={field.label}
      buckets={distribution.buckets}
      loading={distribution.loading}
      value={rangeOf(isNumberFilter(value) ? value : undefined, distribution.buckets)}
      onValueChange={(range) => {
        onValueChange(range ? { op: "between", min: range.min, max: range.max } : undefined)
      }}
      unit={field.unit}
      labels={{ min: labels.min, max: labels.max, ...labels.range }}
      locale={locale}
      className={className}
    />
  )
}

export default RangeControl
