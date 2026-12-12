import { memo, useMemo, type Ref } from "react"

import { addDays, formatDay, type PlainDay } from "@/components/ui/day-schedule-time"
import { GanttZoom, monthColumns, type GanttColumn } from "@/components/ui/schedule-gantt-model"
import { useGanttToday } from "@/components/ui/use-gantt-today"
import { cn, cssVars } from "@/lib/utils"

type ScheduleGanttTimeProps = {
  first: PlainDay
  days: number
  columns: readonly GanttColumn[]
  zoom: GanttZoom
  /** A day's width, in rem. */
  dayWidth: number
  /** Whether each day is a weekend's. */
  weekend: readonly boolean[]
  /** The day today is, counted from `first`, or null outside the range. */
  today: number | null
}

const spanOf = (days: number) => cssVars({ "--gantt-span": `calc(var(--gantt-day) * ${String(days)})` })

const MONTH_AND_YEAR_REM = 7.5
const SHORT_MONTH_REM = 2.25

function monthName(column: GanttColumn, dayWidth: number, locale?: string) {
  const width = column.days * dayWidth
  if (width >= MONTH_AND_YEAR_REM) return formatDay(column.day, locale, { month: "long", year: "numeric" })
  return width >= SHORT_MONTH_REM ? formatDay(column.day, locale, { month: "short" }) : null
}

function weekName(column: GanttColumn, locale?: string) {
  const first = formatDay(column.day, locale, { day: "numeric" })
  if (column.days < 4) return first
  return `${first}–${formatDay(addDays(column.day, column.days - 1), locale, { day: "numeric" })}`
}

const isIn = (column: GanttColumn, day: number | null) =>
  day !== null && column.from <= day && day < column.from + column.days

/** The months over the days or weeks; today's day is filled, where the today line starts. */
const ScheduleGanttHeader = memo(function ScheduleGanttHeader({
  first,
  days,
  columns,
  zoom,
  dayWidth,
  weekend,
  today,
  resource,
  locale,
  trackRef,
}: ScheduleGanttTimeProps & { resource: string; locale?: string; trackRef?: Ref<HTMLDivElement> }) {
  const months = useMemo(() => monthColumns(first, days), [first, days])
  const week = zoom === GanttZoom.week
  return (
    <div
      aria-hidden="true"
      data-slot="schedule-gantt-header"
      className="sticky top-0 z-sticky flex h-(--gantt-header) border-b border-border bg-card text-caption text-muted-foreground"
    >
      <div className="sticky start-0 z-10 flex w-(--gantt-resource) shrink-0 items-end border-e border-border bg-card px-inset-item py-inline font-medium">
        <span className="truncate">{resource}</span>
      </div>
      <div ref={trackRef} className="flex w-(--gantt-track-width) shrink-0 flex-col">
        <div className="flex h-7 shrink-0">
          {months.map((month) => (
            <div
              key={month.key}
              data-slot="schedule-gantt-month"
              style={spanOf(month.days)}
              className="flex w-(--gantt-span) shrink-0 items-center overflow-clip border-s border-border first:border-s-0"
            >
              <span className="sticky start-(--gantt-resource) truncate px-inset-chip font-medium text-foreground">
                {monthName(month, dayWidth, locale)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-1">
          {columns.map((column) => (
            <div
              key={column.key}
              data-slot="schedule-gantt-column"
              data-today={isIn(column, today) ? "" : undefined}
              style={spanOf(column.days)}
              className="group/column flex w-(--gantt-span) shrink-0 flex-col items-center justify-center overflow-clip whitespace-nowrap tabular-nums"
            >
              {week ? (
                <span className="group-data-today/column:font-semibold group-data-today/column:text-foreground">
                  {weekName(column, locale)}
                </span>
              ) : (
                <>
                  <span>{formatDay(column.day, locale, { weekday: "narrow" })}</span>
                  <span
                    className={cn(
                      "flex h-5 min-w-5 items-center justify-center rounded-full font-medium group-data-today/column:bg-primary group-data-today/column:text-primary-foreground",
                      !weekend[column.from] && "text-foreground",
                    )}
                  >
                    {formatDay(column.day, locale, { day: "numeric" })}
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
})

// oxlint-disable-next-line shadcn/no-arbitrary-values -- a line per column, a day or a week wide, from the first column's end
const gridLines = "bg-[repeating-linear-gradient(to_right,var(--border)_0_1px,transparent_1px_var(--gantt-grid))]"

const startOf = (day: number) => cssVars({ "--gantt-from": `calc(var(--gantt-day) * ${String(day)})` })

/** Drawn once behind every row: the weekends, the column lines and the today line, unbroken by the rows' borders. */
const ScheduleGanttBackdrop = memo(function ScheduleGanttBackdrop({
  columns,
  zoom,
  weekend,
  today,
}: Omit<ScheduleGanttTimeProps, "first" | "days" | "dayWidth">) {
  const week = zoom === GanttZoom.week
  const todayRef = useGanttToday()
  const offset = week ? (columns[0]?.days ?? 7) % 7 : 0
  return (
    <div
      aria-hidden="true"
      data-slot="schedule-gantt-backdrop"
      className="absolute inset-y-0 start-(--gantt-resource) w-(--gantt-track-width) overflow-clip border-e border-border"
    >
      {weekend.map(
        (free, day) =>
          free && (
            <div
              // oxlint-disable-next-line react/no-array-index-key -- the day's place in the range is what it draws
              key={day}
              data-slot="schedule-gantt-weekend"
              style={startOf(day)}
              className="absolute inset-y-0 start-(--gantt-from) w-(--gantt-day) bg-foreground/5"
            />
          ),
      )}
      <div
        style={cssVars({
          "--gantt-grid": `calc(var(--gantt-day) * ${week ? "7" : "1"})`,
          "--gantt-grid-offset": `calc(var(--gantt-day) * ${String(offset)}) 0`,
        })}
        className={cn("absolute inset-0 bg-position-(--gantt-grid-offset) opacity-60 rtl:-scale-x-100", gridLines)}
      />
      {today !== null && (
        <div
          ref={todayRef}
          data-slot="schedule-gantt-today"
          style={startOf(today + 0.5)}
          className="absolute inset-y-0 start-(--gantt-from) w-px bg-primary"
        >
          {week && <span className="absolute top-0 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-primary" />}
        </div>
      )}
    </div>
  )
})

export { ScheduleGanttBackdrop, ScheduleGanttHeader }
