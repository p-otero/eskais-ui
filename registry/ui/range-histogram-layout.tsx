import { cn, cssVars } from "@/lib/utils"

const rootClassName = "flex min-w-0 flex-col gap-items"
const headerClassName = "flex items-baseline justify-between gap-inline text-body-sm"
const stackClassName = "flex flex-col items-stretch gap-inline"
const boxesClassName = "m-0 flex min-w-0 gap-items border-0 p-0"
const trackClassName = "h-1"

// oxlint-disable-next-line shadcn/no-arbitrary-values -- the bars and the scale are a thumb narrower than the track, so an edge-aligned thumb's centre meets a bar's edge
const insetClassName = "w-[calc(100%-1rem)] self-center"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- the bars take two control heights, so they follow the density
const chartClassName = cn("relative h-[calc(var(--control-height)*2)]", insetClassName)
const axisClassName = cn("@container relative h-lh text-caption text-muted-foreground tabular-nums", insetClassName)

const placeholderHeights = [
  0.22, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 0.96, 1, 0.94, 0.84, 0.72, 0.6, 0.5, 0.42, 0.35, 0.28, 0.22, 0.17, 0.13,
] as const

const barClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- bars round only their top corners, by at most 2px so 200 thin bars stay bars; a clipped bar breaks 3px under its top, the axis break of a bar taller than the scale
  "h-(--bar-height) min-w-0 flex-1 rounded-t-[min(var(--radius-sm),2px)] data-filled:min-h-0.5 data-clipped:[mask-image:linear-gradient(to_bottom,black_0_3px,transparent_3px_5px,black_5px)]"

/** Bars of a gentle made-up shape while the first buckets load. */
function RangeHistogramPlaceholder() {
  return (
    <div aria-hidden="true" className="flex h-full items-end gap-px">
      {placeholderHeights.map((height, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- a fixed decorative list that never reorders
          key={index}
          data-slot="range-histogram-placeholder"
          style={cssVars({ "--bar-height": `${String(height * 100)}%` })}
          className={cn(barClassName, "animate-pulse bg-skeleton")}
        />
      ))}
    </div>
  )
}

/** The range's frame, the same height as the range, while its module loads: a label, made-up bars, idle boxes. */
function RangeHistogramShell({
  label,
  minLabel,
  maxLabel,
  inputs = true,
  className,
}: {
  label: string
  minLabel: string
  maxLabel: string
  inputs?: boolean
  className?: string
}) {
  return (
    <div aria-hidden="true" data-slot="range-histogram-loading" className={cn(rootClassName, className)}>
      <div className={headerClassName}>
        <span className="font-medium">{label}</span>
      </div>
      <div className={stackClassName}>
        <div className={chartClassName}>
          <RangeHistogramPlaceholder />
        </div>
        <div className={trackClassName} />
        <div className={axisClassName} />
      </div>
      {inputs && (
        <div className={boxesClassName}>
          {[minLabel, maxLabel].map((end) => (
            <span key={end} className="flex min-w-0 flex-1 flex-col gap-inline">
              <span className="text-sm text-muted-foreground">{end}</span>
              <span className="h-field-control w-full rounded-control border border-input" />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export {
  axisClassName,
  barClassName,
  boxesClassName,
  chartClassName,
  headerClassName,
  RangeHistogramPlaceholder,
  RangeHistogramShell,
  rootClassName,
  stackClassName,
  trackClassName,
}
