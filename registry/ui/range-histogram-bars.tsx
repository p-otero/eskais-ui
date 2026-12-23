import { memo } from "react"

import type { RangeHistogramLabels } from "@/components/ui/range-histogram-labels"
import { axisClassName, barClassName } from "@/components/ui/range-histogram-layout"
import type { HistogramBucket } from "@/lib/histogram-buckets"
import { cn, cssVars } from "@/lib/utils"

const denseFrom = 60

type BarsProps = {
  buckets: readonly HistogramBucket[]
  ceiling: number
  className?: string
}

/** One layer of bars; the range draws the same layer twice and clips the upper one, so a drag repaints only the clip. */
const RangeHistogramBars = memo(function RangeHistogramBars({ buckets, ceiling, className }: BarsProps) {
  return (
    <div
      aria-hidden="true"
      data-dense={buckets.length >= denseFrom ? "" : undefined}
      data-single={buckets.length === 1 ? "" : undefined}
      className={cn(
        "flex h-full items-end justify-center gap-px data-dense:gap-0 data-single:[&>*]:max-w-6",
        className,
      )}
    >
      {buckets.map((bucket) => (
        <span
          key={bucket.from}
          data-slot="range-histogram-bar"
          data-filled={bucket.count > 0 ? "" : undefined}
          data-clipped={bucket.count > ceiling ? "" : undefined}
          style={cssVars({
            "--bar-height": `${String(Math.min(1, bucket.count / ceiling) * 100)}%`,
          })}
          className={barClassName}
        />
      ))}
    </div>
  )
})

const tickClassName = "absolute top-0 whitespace-nowrap"
const innerTickClassName = cn(tickClassName, "start-(--tick) -translate-x-1/2 rtl:translate-x-1/2")

type Tick = { index: number; className: string }

function ticksOf(count: number): Tick[] {
  const ticks: Tick[] = [
    { index: 0, className: cn(tickClassName, "start-0") },
    { index: count, className: cn(tickClassName, "end-0") },
    { index: Math.round(count / 2), className: cn(innerTickClassName, "hidden @3xs:block") },
    { index: Math.round(count / 4), className: cn(innerTickClassName, "hidden @sm:block") },
    { index: Math.round((count * 3) / 4), className: cn(innerTickClassName, "hidden @sm:block") },
  ]
  return ticks.filter((tick, at) => ticks.findIndex((other) => other.index === tick.index) === at)
}

/**
 * The values at a few bucket edges, under the bars. Every bucket takes the same width, so the scale bends where buckets
 * are uneven, and these say by how much: a tail bucket's edge reads 48,000 where a linear scale would read 1,000.
 */
const RangeHistogramAxis = memo(function RangeHistogramAxis({
  buckets,
  text,
}: {
  buckets: readonly HistogramBucket[]
  text: (value: number) => string
}) {
  const first = buckets[0]
  const single = buckets.length === 1 && first !== undefined && first.from === first.to
  return (
    <div aria-hidden="true" data-slot="range-histogram-axis" className={axisClassName}>
      {single ? (
        <span className={innerTickClassName} style={cssVars({ "--tick": "50%" })}>
          {text(first.from)}
        </span>
      ) : (
        buckets.length > 0 &&
        ticksOf(buckets.length).map(({ index, className }) => (
          <span
            key={index}
            data-slot="range-histogram-tick"
            className={className}
            style={cssVars({ "--tick": `${String((index / buckets.length) * 100)}%` })}
          >
            {text(index === 0 ? (first?.from ?? 0) : (buckets[index - 1]?.to ?? 0))}
          </span>
        ))
      )}
    </div>
  )
})

/** The distribution as a table, for screen readers: each bucket's range and count. */
const DistributionTable = memo(function DistributionTable({
  caption,
  buckets,
  labels,
  text,
  countText,
}: {
  caption: string
  buckets: readonly HistogramBucket[]
  labels: RangeHistogramLabels
  text: (value: number) => string
  countText: (count: number) => string
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{labels.range}</th>
          <th scope="col">{labels.count}</th>
        </tr>
      </thead>
      <tbody>
        {buckets.map((bucket) => (
          <tr key={bucket.from}>
            <th scope="row">{labels.between(text(bucket.from), text(bucket.to))}</th>
            <td>{countText(bucket.count)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
})

export { DistributionTable, RangeHistogramAxis, RangeHistogramBars }
