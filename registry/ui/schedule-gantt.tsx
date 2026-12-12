"use client"

import { usePart, usePrimitive, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { memo, useCallback, useId, useMemo, type ComponentProps, type FocusEvent, type ReactNode } from "react"

import { daysBetween, formatDay, type PlainDay } from "@/components/ui/day-schedule-time"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import {
  GanttZoom,
  ganttLabels,
  layoutGantt,
  taskName,
  type GanttBar,
  type GanttLabels,
  type GanttResource,
  type GanttRow,
  type GanttTask,
} from "@/components/ui/schedule-gantt-model"
import { scheduleGantt, type ScheduleGanttOptions } from "@/components/ui/schedule-gantt-primitive"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { useInstanceState } from "@/components/ui/use-instance-state"
import { useVirtualRows } from "@/components/ui/virtual-rows"
import type { Tone } from "@/lib/tone"
import { cn, cssVars } from "@/lib/utils"

type ScheduleGanttHandle = PrimitiveHandle<typeof scheduleGantt>

type ScheduleGanttProps = Omit<ComponentProps<"div">, "children" | "defaultValue" | "onChange"> & {
  /** Names the schedule, like "Release plan". */
  label: string
  resources: readonly GanttResource[]
  tasks: readonly GanttTask[]
  /** The first day shown. */
  start: PlainDay
  /** How many days it shows. @defaultValue 28 */
  days?: number
  /** Draws a line on this day; pass it from the app so a server render matches. */
  today?: PlainDay
  zoom?: GanttZoom
  defaultZoom?: GanttZoom
  onZoomChange?: ScheduleGanttOptions["onZoomChange"]
  /** The day weeks start on in the week zoom: 0 Sunday … 6 Saturday. @defaultValue 1 */
  weekStart?: number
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

const toneClassName: Record<Tone, string> = {
  neutral: "border-neutral-border bg-neutral-soft text-neutral-soft-foreground",
  info: "border-info-border bg-info-soft text-info-soft-foreground",
  success: "border-success-border bg-success-soft text-success-soft-foreground",
  warning: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  destructive: "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
  violet: "border-violet-border bg-violet-soft text-violet-soft-foreground",
}

const rowData = (index: number, resource: string) => ({ "data-index": index, "data-resource": resource })
const zoomData = (zoom: GanttZoom) => ({ "data-zoom": zoom })

const LANE_PX = 32
const ROW_PADDING_PX = 8

// oxlint-disable-next-line shadcn/no-arbitrary-values -- a day's width at each zoom, the resource column's, and a lane's height
const sizes = "[--gantt-day:2.75rem] data-[zoom=week]:[--gantt-day:1rem] [--gantt-resource:10rem] [--gantt-lane:2rem]"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- a line per column, a day or a week wide, from the first column's end
const gridLines = "bg-[repeating-linear-gradient(to_right,var(--border)_0_1px,transparent_1px_var(--gantt-grid))]"

type RowContext = {
  handle: ScheduleGanttHandle
  names: ReadonlyMap<string, string>
  editable: boolean
  hintId: string
  today: number | null
  days: number
  gridStep: number
  gridOffset: number
  renderTask?: (task: GanttTask) => ReactNode
  todayLabel: string
}

function Bar({ bar, context }: { bar: GanttBar; context: RowContext }) {
  const { task } = bar
  const movable = context.editable && !task.locked
  return usePart(
    context.handle,
    "bar",
    { value: task.id, locked: task.locked === true },
    {
      "aria-label": context.names.get(task.id) ?? task.title,
      "aria-describedby": movable ? context.hintId : undefined,
      style: cssVars({
        "--bar-start": `calc(var(--gantt-day) * ${String(bar.from)})`,
        "--bar-width": `calc(var(--gantt-day) * ${String(bar.to - bar.from)})`,
        "--bar-top": `calc(var(--gantt-lane) * ${String(bar.lane)} + 4px)`,
      }),
      className: cn(
        "group/bar absolute start-(--bar-start) top-(--bar-top) flex h-control-sm w-(--bar-width) min-w-0 items-center rounded-control border px-inset-chip text-body-sm outline-none select-none transition-shadow duration-micro ease-standard focus-visible:item-highlight data-selected:ring-2 data-selected:ring-ring data-dragging:shadow-floating data-dragging:z-10",
        toneClassName[task.tone ?? "info"],
        movable ? "cursor-grab data-dragging:cursor-grabbing" : "cursor-default",
        bar.clippedStart && "rounded-s-none border-s-0",
        bar.clippedEnd && "rounded-e-none border-e-0",
      ),
      children: (
        <>
          {movable && !bar.clippedStart && (
            <span
              aria-hidden="true"
              data-gantt-handle="start"
              className="absolute inset-y-0 start-0 w-2 cursor-ew-resize rounded-s-control opacity-0 group-hover/bar:opacity-100 group-hover/bar:bg-current/20"
            />
          )}
          <span className="min-w-0 truncate">{context.renderTask ? context.renderTask(task) : task.title}</span>
          {movable && !bar.clippedEnd && (
            <span
              aria-hidden="true"
              data-gantt-handle="end"
              className="absolute inset-y-0 end-0 w-2 cursor-ew-resize rounded-e-control opacity-0 group-hover/bar:opacity-100 group-hover/bar:bg-current/20"
            />
          )}
        </>
      ),
    },
  )
}

const GanttRowView = memo(function GanttRowView({
  row,
  index,
  context,
  measure,
}: {
  row: GanttRow
  index: number
  context: RowContext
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
      style: cssVars({ "--gantt-track-height": `calc(var(--gantt-lane) * ${String(row.lanes)} + 8px)` }),
      className: "flex border-b border-border last:border-b-0",
      children: (
        <>
          {header}
          <div
            data-slot="schedule-gantt-track"
            className="relative h-(--gantt-track-height) w-(--gantt-track-width) shrink-0"
          >
            <div
              aria-hidden="true"
              style={cssVars({
                "--gantt-grid": `calc(var(--gantt-day) * ${String(context.gridStep)})`,
                "--gantt-grid-offset": `calc(var(--gantt-day) * ${String(context.gridOffset)}) 0`,
              })}
              className={cn("absolute inset-0 bg-position-(--gantt-grid-offset) rtl:-scale-x-100", gridLines)}
            />
            {context.today !== null && (
              <div
                aria-hidden="true"
                style={cssVars({ "--gantt-today": `calc(var(--gantt-day) * ${String(context.today)})` })}
                className="absolute inset-y-0 start-(--gantt-today) w-0.5 bg-primary"
              />
            )}
            {row.bars.map((bar) => (
              <Bar key={bar.task.id} bar={bar} context={context} />
            ))}
          </div>
        </>
      ),
    },
  )
})

/**
 * Several days of work by resource: a row per person or team, a bar per task from its first to its last day, lanes
 * where tasks overlap, a column per day or week and a line on today. Bars drag to move (to another row too) and, from
 * an edge, to resize; Alt and Shift with the arrows do it from the keyboard. Rows render only in view.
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
  const layout = useMemo(
    () => layoutGantt({ resources, tasks: shown, first: start, days, zoom: state.zoom, weekStart }),
    [resources, shown, start, days, state.zoom, weekStart],
  )

  const keyAt = useCallback((at: number) => layout.rows[at]?.resource.id ?? String(at), [layout])
  const estimate = useCallback((at: number) => (layout.rows[at]?.lanes ?? 1) * LANE_PX + ROW_PADDING_PX, [layout])
  const { anchor, ...virtual } = useVirtualRows({ count: layout.rows.length, estimateSize: estimate, getKey: keyAt })

  const todayAt = today === undefined ? null : daysBetween(start, today)
  const week = state.zoom === GanttZoom.week
  const firstWeek = layout.columns[0]?.days ?? 7
  const context = useMemo<RowContext>(
    () => ({
      handle,
      names,
      editable: onTaskChange !== undefined,
      hintId,
      today: todayAt !== null && todayAt >= 0 && todayAt < days ? todayAt : null,
      days,
      gridStep: week ? 7 : 1,
      gridOffset: week ? firstWeek % 7 : 0,
      renderTask,
      todayLabel: labels.today,
    }),
    [handle, names, onTaskChange, hintId, todayAt, days, week, firstWeek, renderTask, labels.today],
  )

  const grid = usePart(
    handle,
    "grid",
    {},
    {
      "aria-label": label,
      "aria-rowcount": layout.rows.length,
      className: "flex flex-col",
      children: virtual.segments.map((segment) => {
        if (segment.type === "gap") return <div key={segment.key} aria-hidden="true" style={{ height: segment.size }} />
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
          <div data-slot="schedule-gantt-toolbar" className="flex flex-wrap items-center justify-end gap-items">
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
          <ScrollArea className="flex max-h-128 min-h-0 flex-1 flex-col rounded-surface border border-border bg-card">
            <ScrollAreaViewport className="h-auto min-h-0 flex-1">
              <div
                style={cssVars({ "--gantt-track-width": `calc(var(--gantt-day) * ${String(days)})` })}
                className="w-max min-w-full"
              >
                <div
                  aria-hidden="true"
                  data-slot="schedule-gantt-header"
                  className="sticky top-0 z-sticky flex border-b border-border bg-card text-caption text-muted-foreground"
                >
                  <div className="sticky start-0 z-10 flex w-(--gantt-resource) shrink-0 items-end border-e border-border bg-card px-inset-item py-inset-chip font-medium">
                    {labels.resource}
                  </div>
                  {layout.columns.map((column) => (
                    <div
                      key={column.key}
                      style={cssVars({ "--gantt-span": `calc(var(--gantt-day) * ${String(column.days)})` })}
                      data-today={
                        context.today !== null &&
                        column.from <= context.today &&
                        context.today < column.from + column.days
                          ? ""
                          : undefined
                      }
                      className="flex w-(--gantt-span) shrink-0 flex-col items-center justify-end overflow-hidden border-s border-border py-inset-chip text-center whitespace-nowrap first:border-s-0 data-today:font-semibold data-today:text-foreground"
                    >
                      {week ? (
                        formatDay(column.day, locale, { month: "short", day: "numeric" })
                      ) : (
                        <>
                          <span>{formatDay(column.day, locale, { weekday: "narrow" })}</span>
                          <span className="tabular-nums">{formatDay(column.day, locale, { day: "numeric" })}</span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                <div ref={anchor}>{grid}</div>
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar data-agent-hidden="" />
            <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
          </ScrollArea>
        </>
      ),
    },
  )
}

export { GanttZoom, ScheduleGantt, ganttLabels }
export type { GanttLabels, GanttResource, GanttTask, ScheduleGanttProps }
