"use client"

import { usePart, usePrimitive, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent } from "react"

import { NumberBox } from "@/components/ui/filter-field-number-box"
import { DistributionTable, RangeHistogramAxis, RangeHistogramBars } from "@/components/ui/range-histogram-bars"
import {
  rangeHistogramLabels,
  type RangeHistogramCount,
  type RangeHistogramLabels,
} from "@/components/ui/range-histogram-labels"
import {
  normalizeRange,
  rangeHistogram,
  type RangeHistogramChangeReason,
  type RangeHistogramOptions,
} from "@/components/ui/range-histogram-primitive"
import {
  axisClassName,
  boxesClassName,
  chartClassName,
  headerClassName,
  RangeHistogramPlaceholder,
  rootClassName,
} from "@/components/ui/range-histogram-layout"
import { rangeScale, stepPast, valueWriter } from "@/components/ui/range-histogram-scale"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider"
import { ChangeReason } from "@/lib/change-reason"
import { FilterFieldKind, type NumberField, type NumberUnit } from "@/lib/filter-schema"
import { countInRange, histogramScale, type HistogramBucket, type NumberRange } from "@/lib/histogram-buckets"
import { useLocale } from "@/lib/locale"
import { cn } from "@/lib/utils"

type RangeHistogramProps = Omit<RangeHistogramOptions, "domain"> & {
  /** Names the range for people, screen readers and agents: "Price". */
  label: string
  /** The bars, in order, each `{ from, to, count }`; `histogramBuckets` makes them from loaded rows. */
  buckets: readonly HistogramBucket[]
  /** New buckets are on their way: the bars dim, or show a placeholder before the first ones. */
  loading?: boolean
  /** Writes a value: `Intl.NumberFormat` options or a function. The unit's `text`, or a plain number, by default. */
  format?: Intl.NumberFormatOptions | ((value: number) => string)
  /** How people read and type the values when the buckets hold another unit, like cents shown as euros. */
  unit?: NumberUnit
  /** Rounds the ends a drag picks, in the values' unit; by default a tenth of the bucket an end is in, on a round number. */
  step?: number
  /** The number boxes under the bars, for exact ends. Default true. */
  inputs?: boolean
  labels?: Partial<RangeHistogramLabels>
  /** Writes numbers; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  className?: string
}

type Handle = PrimitiveHandle<typeof rangeHistogram>

// Perf: the clip is written on these layers alone, not as custom properties: those reach every bar below, and a drag
// over 200 buckets restyled 400 of them a move. Spec: a clip has no inline start, so there's one per direction, and each
// is off in the other.
const clipLtrClassName = "absolute inset-0 rtl:[clip-path:none]!"
const clipRtlClassName = "h-full not-rtl:[clip-path:none]!"
const litClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- forced colours paint backgrounds as the canvas, so the bars take a system colour there
  "[&>*]:bg-chart-1 forced-colors:[&>*]:bg-[Highlight] forced-color-adjust-none"

const restClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- forced colours paint backgrounds as the canvas, so the bars take a system colour there
  "[&>*]:bg-series-remaining forced-colors:[&>*]:bg-[GrayText] forced-color-adjust-none"

function useCommitted({ instance }: Handle) {
  const read = useCallback(() => instance.get().value, [instance])
  return useSyncExternalStore(instance.subscribe, read, read)
}

/**
 * Two thumbs over a histogram of the values: the bars inside the range light up, and the count beside the label says
 * how many values it holds. A drag shows the range as it moves and changes the value once, when it's let go; the
 * number boxes take exact ends, committed on Enter or when focus leaves them.
 */
function RangeHistogram({
  label,
  buckets,
  loading = false,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  format,
  unit,
  step,
  inputs = true,
  labels: labelsProp,
  locale: localeProp,
  className,
}: RangeHistogramProps) {
  const locale = useLocale(localeProp)
  const labels = useMemo(() => ({ ...rangeHistogramLabels, ...labelsProp }), [labelsProp])
  const text = useMemo(() => valueWriter(locale, format, unit), [locale, format, unit])
  const countText = useMemo(() => {
    const numbers = new Intl.NumberFormat(locale)
    return (count: number) => numbers.format(count)
  }, [locale])
  const scale = useMemo(() => rangeScale(buckets, step), [buckets, step])
  const { ceiling } = useMemo(() => histogramScale(buckets), [buckets])
  const total = useMemo(() => buckets.reduce((sum, bucket) => sum + bucket.count, 0), [buckets])
  const { domain, steps } = scale
  const handle = usePrimitive(rangeHistogram, {
    value,
    defaultValue,
    onValueChange,
    domain,
    disabled,
  })
  const committed = useCommitted(handle)
  const [draft, setDraft] = useState<{
    from: NumberRange | null
    range: NumberRange | null
  }>({
    from: committed,
    range: committed,
  })
  const shown = draft.from === committed ? draft.range : committed
  const lastEdit = useRef<{ range: NumberRange | null }>(undefined)
  const edit = (range: NumberRange | null) => {
    lastEdit.current = { range }
    setDraft({ from: committed, range })
  }
  const commit = (
    range: NumberRange | null,
    call: { reason: RangeHistogramChangeReason; event?: Event | undefined },
  ) => {
    const done = range ? handle.api.setRange(range.min, range.max, call) : handle.api.clear(call)
    if (!done) setDraft({ from: committed, range: committed })
  }
  const countOf = (range: NumberRange | null): RangeHistogramCount => {
    const counted = range ? countInRange(buckets, range) : { count: total, exact: true }
    return { ...counted, text: countText(counted.count) }
  }
  const slidable = steps > 0 && !disabled
  const span = steps > 0 ? steps : 1
  const positions = shown && slidable ? [scale.positionOf(shown.min), scale.positionOf(shown.max)] : [0, span]
  const [low = 0, high = span] = positions
  const before = `${String((low / span) * 100)}%`
  const after = `${String((1 - high / span) * 100)}%`
  const valueAtThumb = (position: number) => {
    if (shown && position === positions[0]) return shown.min
    if (shown && position === positions[1]) return shown.max
    return scale.valueAt(position)
  }
  const rangeFrom = (next: readonly number[]) =>
    normalizeRange(scale.valueAt(next[0] ?? 0), scale.valueAt(next[1] ?? steps), domain)
  const results = labels.results(countOf(shown))
  const field: NumberField = {
    kind: FilterFieldKind.number,
    label,
    ...(unit ? { unit } : {}),
  }
  const typedText = (end: number) => countText(unit ? unit.shown(end) : end)
  const typedEnds = (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return
    if (shown !== committed)
      commit(shown, {
        reason: ChangeReason.inputCommit,
        event: event.nativeEvent,
      })
  }
  const setEnd = (end: keyof NumberRange, typed: number | undefined) => {
    const ends = {
      min: shown?.min ?? domain?.min,
      max: shown?.max ?? domain?.max,
      [end]: typed ?? domain?.[end],
    }
    edit(ends.min === undefined || ends.max === undefined ? null : normalizeRange(ends.min, ends.max, domain))
  }
  const empty = buckets.length === 0
  const ends = shown ?? domain
  const endsText =
    !ends || inputs
      ? undefined
      : ends.min === ends.max
        ? text(ends.min)
        : labels.between(text(ends.min), text(ends.max))
  return usePart(
    handle,
    "root",
    {},
    {
      "aria-label": label,
      "aria-busy": loading || undefined,
      className: cn(rootClassName, className),
      children: (
        <>
          <div aria-hidden="true" data-slot="range-histogram-header" className={headerClassName}>
            <span className="flex min-w-0 items-baseline gap-inline">
              <span className="font-medium">{label}</span>
              {endsText !== undefined && (
                <span data-slot="range-histogram-ends" className="truncate text-muted-foreground tabular-nums">
                  {endsText}
                </span>
              )}
            </span>
            {!empty && <span className="shrink-0 text-muted-foreground tabular-nums">{results}</span>}
          </div>
          <Slider
            data-agent-hidden
            value={positions}
            min={0}
            max={span}
            step={1}
            largeStep={scale.perBucket}
            thumbAlignment="edge"
            disabled={!slidable}
            format={(position) => text(valueAtThumb(position))}
            locale={locale}
            onValueChange={(next, { reason, thumb }) => {
              const keyed = reason === ChangeReason.stepKey || reason === ChangeReason.accessibilityAdjust
              const end = thumb === 0 ? shown?.min : shown?.max
              const was = end ?? (thumb === 0 ? domain?.min : domain?.max)
              edit(rangeFrom(keyed && thumb !== null && was !== undefined ? stepPast(scale, next, thumb, was) : next))
            }}
            onValueCommit={(next, details) => {
              const range = lastEdit.current ? lastEdit.current.range : rangeFrom(next)
              lastEdit.current = undefined
              commit(range, { reason: details.reason, event: details.event })
            }}
            className={cn("gap-0", !disabled && "data-disabled:opacity-100")}
          >
            <SliderControl className="h-auto flex-col items-stretch gap-inline data-[orientation=horizontal]:h-auto">
              <div
                data-slot="range-histogram-chart"
                data-loading={loading ? "" : undefined}
                className={cn(
                  chartClassName,
                  "transition-opacity duration-micro ease-standard data-loading:opacity-60",
                )}
              >
                {empty ? (
                  loading ? (
                    <RangeHistogramPlaceholder />
                  ) : (
                    <p className="flex h-full items-center justify-center text-body-sm text-muted-foreground">
                      {labels.empty}
                    </p>
                  )
                ) : (
                  <>
                    <RangeHistogramBars buckets={buckets} ceiling={ceiling} className={restClassName} />
                    <div className={clipLtrClassName} style={{ clipPath: `inset(0 ${after} 0 ${before})` }}>
                      <div className={clipRtlClassName} style={{ clipPath: `inset(0 ${before} 0 ${after})` }}>
                        <RangeHistogramBars buckets={buckets} ceiling={ceiling} className={litClassName} />
                      </div>
                    </div>
                  </>
                )}
              </div>
              <SliderTrack className={cn("h-1 data-[orientation=horizontal]:h-1", empty && "invisible")}>
                <SliderIndicator className="bg-chart-1" />
                <SliderThumb index={0} aria-label={labels.min} className="touch-target" />
                <SliderThumb index={1} aria-label={labels.max} className="touch-target" />
              </SliderTrack>
              {empty ? <div className={axisClassName} /> : <RangeHistogramAxis buckets={buckets} text={text} />}
            </SliderControl>
          </Slider>
          {inputs && (
            <div onBlur={typedEnds}>
              <fieldset disabled={disabled} className={boxesClassName}>
                <NumberBox
                  locale={locale}
                  label={labels.min}
                  field={field}
                  value={shown?.min}
                  placeholder={domain ? typedText(domain.min) : undefined}
                  onChange={(typed) => {
                    setEnd("min", typed)
                  }}
                  onSubmit={(event) => {
                    commit(shown, { reason: ChangeReason.inputCommit, event })
                  }}
                />
                <NumberBox
                  locale={locale}
                  label={labels.max}
                  field={field}
                  value={shown?.max}
                  placeholder={domain ? typedText(domain.max) : undefined}
                  onChange={(typed) => {
                    setEnd("max", typed)
                  }}
                  onSubmit={(event) => {
                    commit(shown, { reason: ChangeReason.inputCommit, event })
                  }}
                />
              </fieldset>
            </div>
          )}
          <output className="sr-only">
            {empty || loading
              ? ""
              : `${committed ? `${labels.between(text(committed.min), text(committed.max))}, ` : ""}${labels.results(countOf(committed))}`}
          </output>
          {!empty && (
            <DistributionTable
              caption={labels.distribution(label)}
              buckets={buckets}
              labels={labels}
              text={text}
              countText={countText}
            />
          )}
        </>
      ),
    },
    "div",
  )
}

export { RangeHistogram }
export type { RangeHistogramProps }
