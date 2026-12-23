"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import {
  memo,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type ReactNode,
} from "react"

import { addDays, daysBetween, type PlainDay } from "@/components/ui/day-schedule-time"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import {
  ScheduleGanttBar,
  ScheduleGanttTooltip,
  createGanttTooltip,
  type GanttBarContext,
} from "@/components/ui/schedule-gantt-bar"
import { ScheduleGanttBackdrop, ScheduleGanttHeader } from "@/components/ui/schedule-gantt-header"
import {
  GanttZoom,
  dayWidth,
  formatDays,
  ganttLabels,
  layoutGantt,
  taskName,
  weekendDays,
  type GanttLabels,
  type GanttResource,
  type GanttRow,
  type GanttTask,
} from "@/components/ui/schedule-gantt-model"
import { scheduleGantt, type ScheduleGanttOptions } from "@/components/ui/schedule-gantt-primitive"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { useGanttReveal } from "@/components/ui/use-gantt-reveal"
import { useGanttDayWidth } from "@/components/ui/use-gantt-day-width"
import { useInstanceState } from "@/components/ui/use-instance-state"
import { SegmentType, useVirtualRows } from "@/components/ui/virtual-rows"
import { cn, cssVars } from "@/lib/utils"

// Perf: the lane is worked out in CSS, as tall as the scrollbar only when the days don't fit; measured, it would shift
// the chart after its first paint.
const chartSizes = (narrowest: number, days: number) =>
  cssVars({
    "--gantt-day": `max(${String(narrowest)}rem, (100cqi - var(--gantt-resource)) / ${String(days)})`,
    "--gantt-track-width": `calc(var(--gantt-day) * ${String(days)})`,
    "--gantt-scrollbar-lane": `clamp(0px, (var(--gantt-resource) + ${String(narrowest * days)}rem - 100cqi) * 999, 0.5rem)`,
  })

type ScheduleGanttProps = Omit<ComponentProps<"div">, "children" | "defaultValue" | "onChange"> & {
  /** Names the schedule, like "Release plan". */
  label: string
  resources: readonly GanttResource[]
  tasks: readonly GanttTask[]
  /** The first day shown. */
  start: PlainDay
  /** How many days it shows. @defaultValue 28 */
  days?: number
  /** Draws a line on this day, and opens the chart on it; pass it from the app so a server render matches. */
  today?: PlainDay
  zoom?: GanttZoom
  defaultZoom?: GanttZoom
  onZoomChange?: ScheduleGanttOptions["onZoomChange"]
  /** The day weeks start on in the week zoom: 0 Sunday … 6 Saturday. @defaultValue 1 */
  weekStart?: number
  /** The days shaded as time off, 0 Sunday … 6 Saturday; `[]` shades none. @defaultValue [0, 6] */
  weekend?: readonly number[]
  /** For the days' names; pass it when the page renders on a server too. */
  locale?: string
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: ScheduleGanttOptions["onSelectedChange"]
  /** Moves and resizes by drag, keyboard or agent; without it the chart is read-only. */
  onTaskChange?: ScheduleGanttOptions["onTaskChange"]
  onOpen?: ScheduleGanttOptions["onOpen"]
  /** What a bar shows; its title by default. */
  renderTask?: (task: GanttTask) => ReactNode
  /** More controls beside the zoom, like a Today button. */
  toolbar?: ReactNode
  labels?: Partial<GanttLabels>
}

const rowData = (index: number, resource: string) => ({ "data-index": index, "data-resource": resource })
const zoomData = (zoom: GanttZoom) => ({ "data-zoom": zoom })

const LANE_PX = 38
const ROW_PADDING_PX = 7
const WEEKEND: readonly number[] = [0, 6]

const sizes =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- the resource column's width, and a lane's height, a bar plus the gap to the next (a touch target on a coarse pointer)
  "[--gantt-resource:10rem] narrow:[--gantt-resource:7rem] [--gantt-header:4.5rem] data-[zoom=week]:[--gantt-header:3.5rem] [--gantt-inset:var(--gap-inline)] [--gantt-lane:calc(var(--control-height-sm)+var(--gap-inline))] pointer-coarse:[--gantt-lane:var(--control-height-touch)]"

const GanttRowView = memo(function GanttRowView({
  row,
  index,
  context,
  measure,
}: {
  row: GanttRow
  index: number
  context: GanttBarContext
  measure?: (el: HTMLElement | null) => (() => void) | undefined
}) {
  const header = usePart(
    context.handle,
    "rowHeader",
    { value: row.resource.id },
    {
      className:
        "sticky start-0 z-10 flex w-(--gantt-resource) shrink-0 flex-col justify-center border-e border-border bg-card px-inset-item text-body-sm",
      children: (
        <>
          <span className="truncate font-medium">{row.resource.label}</span>
          {row.resource.description && (
            <span className="truncate text-caption text-muted-foreground">{row.resource.description}</span>
          )}
        </>
      ),
    },
  )
  return usePart(
    context.handle,
    "row",
    { value: row.resource.id },
    {
      ref: measure,
      ...rowData(index, row.resource.id),
      "aria-rowindex": index + 1,
      style: cssVars({
        "--gantt-track-height": `calc(var(--gantt-lane) * ${String(row.lanes - 1)} + var(--control-height-sm) + 2 * var(--gantt-inset))`,
      }),
      className: "flex border-b border-border last:border-b-0",
      children: (
        <>
          {header}
          <div
            data-slot="schedule-gantt-track"
            className="relative h-(--gantt-track-height) w-(--gantt-track-width) shrink-0"
          >
            {row.bars.map((bar) => (
              <ScheduleGanttBar key={bar.task.id} bar={bar} context={context} />
            ))}
          </div>
        </>
      ),
    },
  )
})

/**
 * Several days of work by resource: a row per person or team, a bar per task from its first to its last day, lanes
 * where tasks overlap, a column per day or week under its month, weekends shaded and a line on today. A title reads
 * beside a bar too short for it. Bars drag to move (to another row too) and, from an edge, to resize; Alt and Shift with
 * the arrows do it from the keyboard. Rows render only in view.
 */
function ScheduleGantt({
  label,
  resources,
  tasks,
  start,
  days = 28,
  today,
  zoom,
  defaultZoom,
  onZoomChange,
  weekStart = 1,
  weekend = WEEKEND,
  locale,
  selected,
  defaultSelected,
  onSelectedChange,
  onTaskChange,
  onOpen,
  renderTask,
  toolbar,
  labels: labelOverrides,
  className,
  onFocus,
  ...props
}: ScheduleGanttProps) {
  const labels = useMemo(() => ({ ...ganttLabels, ...labelOverrides }), [labelOverrides])
  const hintId = useId()
  const [tooltip] = useState(createGanttTooltip)
  const names = useMemo(() => {
    const resourceNames = new Map(resources.map((resource) => [resource.id, resource.label]))
    return new Map(
      tasks.map((task) => [task.id, taskName(task, resourceNames.get(task.resource) ?? task.resource, labels, locale)]),
    )
  }, [tasks, resources, labels, locale])
  const taskLabel = useCallback((task: GanttTask) => names.get(task.id) ?? task.title, [names])
  const handle = usePrimitive(scheduleGantt, {
    resources,
    tasks,
    first: start,
    days,
    weekStart,
    zoom,
    defaultZoom,
    onZoomChange,
    selected,
    defaultSelected,
    onSelectedChange,
    onTaskChange,
    onOpen,
    taskLabel,
  })
  const state = useInstanceState(handle)
  const shown = useMemo(() => {
    const { drag } = state
    if (!drag) return tasks
    return tasks.map((task) => (task.id === drag.id ? { ...task, ...drag } : task))
  }, [tasks, state])
  const track = useGanttDayWidth(days, dayWidth[state.zoom])
  const layout = useMemo(
    () => layoutGantt({ resources, tasks: shown, first: start, days, zoom: state.zoom, weekStart, day: track.day }),
    [resources, shown, start, days, state.zoom, weekStart, track.day],
  )

  const keyAt = useCallback((at: number) => layout.rows[at]?.resource.id ?? String(at), [layout])
  const estimate = useCallback((at: number) => (layout.rows[at]?.lanes ?? 1) * LANE_PX + ROW_PADDING_PX, [layout])
  const { anchor, ...virtual } = useVirtualRows({ count: layout.rows.length, estimateSize: estimate, getKey: keyAt })
  const body = useRef<HTMLDivElement | null>(null)
  const setBody = useCallback(
    (node: HTMLDivElement | null) => {
      body.current = node
      anchor(node)
    },
    [anchor],
  )
  useGanttReveal(handle, (task, row) => {
    virtual.renderNow(row)
    const element = body.current?.querySelector(`[data-index="${String(row)}"]`)
    const bar = element?.querySelector(`[data-task="${CSS.escape(task)}"]`)
    ;(bar ?? element)?.scrollIntoView({ block: "nearest", inline: "nearest" })
  })

  const todayAt = today === undefined ? -1 : daysBetween(start, today)
  const time = {
    columns: layout.columns,
    zoom: state.zoom,
    dayWidth: track.day ?? dayWidth[state.zoom],
    weekend: useMemo(() => weekendDays(start, days, weekend), [start, days, weekend]),
    today: todayAt >= 0 && todayAt < days ? todayAt : null,
  }
  const editable = onTaskChange !== undefined
  const context = useMemo<GanttBarContext>(
    () => ({ handle, names, dayWidth: time.dayWidth, editable, hintId, tooltip, renderTask }),
    [handle, names, time.dayWidth, editable, hintId, tooltip, renderTask],
  )

  const grid = usePart(
    handle,
    "grid",
    {},
    {
      "aria-label": label,
      "aria-rowcount": layout.rows.length,
      className: cn("flex flex-col", state.dragging !== null && "cursor-grabbing"),
      children: virtual.segments.map((segment) => {
        if (segment.type === SegmentType.gap)
          return <div key={segment.key} aria-hidden="true" style={{ height: segment.size }} />
        const row = layout.rows[segment.index]
        if (!row) return null
        return (
          <GanttRowView
            key={row.resource.id}
            row={row}
            index={segment.index}
            context={context}
            measure={virtual.measureElement}
          />
        )
      }),
    },
  )
  const last = addDays(start, Math.max(0, days - 1))

  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      ...zoomData(state.zoom),
      className: cn("flex min-h-0 min-w-0 flex-col gap-items", sizes, className),
      onFocus: (event: FocusEvent<HTMLDivElement>) => {
        onFocus?.(event)
        if (!virtual.enabled || !(event.target instanceof Element)) return
        const at = Number(event.target.closest<HTMLElement>("[data-index]")?.dataset.index ?? Number.NaN)
        if (!Number.isNaN(at)) virtual.pin(at)
      },
      children: (
        <>
          <div data-slot="schedule-gantt-toolbar" className="flex flex-wrap items-center gap-items">
            <p data-slot="schedule-gantt-range" className="me-auto text-body-sm font-medium tabular-nums">
              {formatDays(start, last, locale, { month: "short", day: "numeric", year: "numeric" })}
              {time.today !== null && today !== undefined && (
                <span className="sr-only">
                  , {labels.today}: {formatDays(today, today, locale)}
                </span>
              )}
            </p>
            {toolbar}
            <SegmentedControl<GanttZoom>
              aria-label={labels.zoom}
              value={state.zoom}
              onValueChange={(next, details) => {
                if (next) handle.api.setZoom(next, details.event)
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value={GanttZoom.day}>{labels.day}</SegmentedControlItem>
              <SegmentedControlItem value={GanttZoom.week}>{labels.week}</SegmentedControlItem>
            </SegmentedControl>
          </div>
          <span id={hintId} className="sr-only">
            {labels.keyboard}
          </span>
          <ScrollArea className="@container flex max-h-128 min-h-0 flex-1 flex-col rounded-surface border border-border bg-card">
            <ScrollAreaViewport
              style={chartSizes(dayWidth[state.zoom], Math.max(1, days))}
              className="mb-(--gantt-scrollbar-lane) h-auto min-h-0 flex-1 scroll-ps-(--gantt-resource) scroll-pt-(--gantt-header)"
            >
              <div className="w-max min-w-full">
                <ScheduleGanttHeader
                  {...time}
                  trackRef={track.ref}
                  first={start}
                  days={days}
                  resource={labels.resource}
                  locale={locale}
                />
                {layout.rows.length === 0 ? (
                  // oxlint-disable-next-line shadcn/no-arbitrary-values -- as wide as what the chart shows, its container, rather than its scrolled content
                  <p className="sticky start-0 w-[100cqi] px-inset-item py-inset-surface text-center text-body-sm text-muted-foreground">
                    {labels.empty}
                  </p>
                ) : (
                  <div ref={setBody} className="relative">
                    <ScheduleGanttBackdrop
                      columns={time.columns}
                      zoom={time.zoom}
                      weekend={time.weekend}
                      today={time.today}
                    />
                    {grid}
                  </div>
                )}
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar data-agent-hidden="" className="top-(--gantt-header)! bottom-(--surface-radius)!" />
            <ScrollAreaScrollbar
              orientation="horizontal"
              data-agent-hidden=""
              className="start-(--gantt-resource)! end-(--surface-radius)!"
            />
          </ScrollArea>
          <ScheduleGanttTooltip controller={tooltip} tasks={shown} locale={locale} />
        </>
      ),
    },
  )
}

export { GanttZoom, ScheduleGantt, ganttLabels }
export type { GanttLabels, GanttResource, GanttTask, ScheduleGanttProps }
