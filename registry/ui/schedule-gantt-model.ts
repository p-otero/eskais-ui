import { addDays, daysBetween, formatDay, isPlainDay, type PlainDay } from "@/components/ui/day-schedule-time"
import { stringOf } from "@/lib/narrow"
import type { Tone } from "@/lib/tone"

/** A person, a team, a machine: one row. */
type GanttResource = { id: string; label: string; description?: string }

type GanttTask = {
  id: string
  title: string
  /** The resource's `id`. */
  resource: string
  /** The first day it takes. */
  start: PlainDay
  /** The last day it takes, the same as `start` for a one-day task. */
  end: PlainDay
  tone?: Tone
  /** Keeps it from moving or resizing, by hand or by an agent. */
  locked?: boolean
}

/** What a move or a resize asks for: the task's new days and resource. */
type GanttChange = { start: PlainDay; end: PlainDay; resource: string }

/** A column per day, or per week with each bar still placed by its days. */
const GanttZoom = { day: "day", week: "week" } as const
type GanttZoom = (typeof GanttZoom)[keyof typeof GanttZoom]

/** Where a bar's title reads: in the bar, or beside one too short for it. */
const GanttTitleSide = { inside: "inside", after: "after", before: "before" } as const
type GanttTitleSide = (typeof GanttTitleSide)[keyof typeof GanttTitleSide]

/** A bar in the visible range: `from` and `to` are day offsets from the range's first day, `to` exclusive. */
type GanttBar = {
  task: GanttTask
  from: number
  to: number
  /** Its lane in the row, where it overlaps others. */
  lane: number
  /** Whether it starts before the range or ends after it. */
  clippedStart: boolean
  clippedEnd: boolean
  title: GanttTitleSide
  /** How many days a title beside the bar can take before it reaches another bar. */
  room: number
  /** Whether the title is likely cut even there. */
  cut: boolean
}

type GanttRow = { resource: GanttResource; bars: GanttBar[]; lanes: number }

type GanttColumn = { key: string; day: PlainDay; from: number; days: number }

type GanttLayout = { first: PlainDay; days: number; rows: GanttRow[]; columns: GanttColumn[] }

/** The least a day takes at each zoom, in rem; days grow past it to fill the chart's width. */
const dayWidth: Record<GanttZoom, number> = { day: 2.75, week: 1 }

// Perf: estimates in rem at `text-body-sm`; measuring each title would force a layout per bar.
const NARROW_CHARACTER = 0.44
const WIDE_CHARACTER = 0.82
const BAR_PADDING = 1
const LOCK_WIDTH = 1.25
const TITLE_GAP = 0.5
const READABLE_WHEN_CUT = 8

const titleWidth = (title: string) =>
  [...title].reduce(
    (width, character) => width + ((character.codePointAt(0) ?? 0) >= 0x11_00 ? WIDE_CHARACTER : NARROW_CHARACTER),
    0,
  )

const daysOf = (task: Pick<GanttTask, "start" | "end">) => daysBetween(task.start, task.end) + 1

function placeTitlesWhereTheyReadWhole(bars: readonly GanttBar[], days: number, day: number): GanttBar[] {
  const taken = new Map<number, number>()
  return bars.map((bar, at) => {
    const width = titleWidth(bar.task.title)
    const inside = (bar.to - bar.from) * day - BAR_PADDING - (bar.task.locked ? LOCK_WIDTH : 0)
    const next = bars.slice(at + 1).find((other) => other.lane === bar.lane)?.from ?? days
    const after = next - bar.to
    const before = bar.from - (taken.get(bar.lane) ?? 0)
    const needed = (width + TITLE_GAP) / day
    const place = (title: GanttTitleSide, room: number, cut: boolean): GanttBar => {
      taken.set(bar.lane, bar.to + (title === GanttTitleSide.after ? Math.min(room, needed) : 0))
      return { ...bar, title, room, cut }
    }
    if (width <= inside || inside >= READABLE_WHEN_CUT) return place(GanttTitleSide.inside, 0, width > inside)
    if (after >= needed) return place(GanttTitleSide.after, after, false)
    if (before >= needed) return place(GanttTitleSide.before, before, false)
    const widest = Math.max(after, before)
    if (widest * day - TITLE_GAP <= inside) return place(GanttTitleSide.inside, 0, true)
    return place(after === widest ? GanttTitleSide.after : GanttTitleSide.before, widest, true)
  })
}

function placeBars(
  tasks: readonly GanttTask[],
  first: PlainDay,
  days: number,
  day: number,
): { bars: GanttBar[]; lanes: number } {
  const visible = tasks
    .map((task) => ({ task, from: daysBetween(first, task.start), to: daysBetween(first, task.end) + 1 }))
    .filter((bar) => bar.to > 0 && bar.from < days && bar.to > bar.from)
    .toSorted((a, b) => a.from - b.from || b.to - a.to || a.task.id.localeCompare(b.task.id))
  const laneEnds: number[] = []
  const bars = visible.map((bar): GanttBar => {
    let lane = laneEnds.findIndex((end) => end <= bar.from)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = bar.to
    return {
      task: bar.task,
      from: Math.max(0, bar.from),
      to: Math.min(days, bar.to),
      lane,
      clippedStart: bar.from < 0,
      clippedEnd: bar.to > days,
      title: GanttTitleSide.inside,
      room: 0,
      cut: false,
    }
  })
  return { bars: placeTitlesWhereTheyReadWhole(bars, days, day), lanes: Math.max(1, laneEnds.length) }
}

function weekColumns(first: PlainDay, days: number, weekStart: number): GanttColumn[] {
  const columns: GanttColumn[] = []
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay()
  let from = 0
  let length = (weekStart - weekday + 7) % 7 || 7
  while (from < days) {
    const span = Math.min(length, days - from)
    const day = addDays(first, from)
    columns.push({ key: day, day, from, days: span })
    from += span
    length = 7
  }
  return columns
}

/** A column per month, cut at the range's ends. */
function monthColumns(first: PlainDay, days: number): GanttColumn[] {
  const columns: GanttColumn[] = []
  let from = 0
  while (from < days) {
    const day = addDays(first, from)
    const nextMonth = new Date(`${day.slice(0, 7)}-01T00:00:00Z`)
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
    const span = Math.min(daysBetween(day, nextMonth.toISOString().slice(0, 10)), days - from)
    columns.push({ key: day, day, from, days: span })
    from += span
  }
  return columns
}

/** Whether each day of the range is one of `weekend` (0 Sunday … 6 Saturday). */
function weekendDays(first: PlainDay, days: number, weekend: readonly number[]): boolean[] {
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay()
  return Array.from({ length: days }, (_, from) => weekend.includes((weekday + from) % 7))
}

/** The rows, lanes and columns of `days` days from `first`. */
function layoutGantt({
  resources,
  tasks,
  first,
  days,
  zoom,
  weekStart = 1,
  day = dayWidth[zoom],
}: {
  resources: readonly GanttResource[]
  tasks: readonly GanttTask[]
  first: PlainDay
  days: number
  zoom: GanttZoom
  weekStart?: number
  /** A day's width in rem, for where the titles fit. */
  day?: number
}): GanttLayout {
  if (!isPlainDay(first)) throw new RangeError(`"${stringOf(first)}" isn't a day like 2026-12-10.`)
  const byResource = new Map<string, GanttTask[]>()
  for (const task of tasks) {
    const list = byResource.get(task.resource)
    if (list) list.push(task)
    else byResource.set(task.resource, [task])
  }
  const rows = resources.map((resource) => ({
    resource,
    ...placeBars(byResource.get(resource.id) ?? [], first, days, day),
  }))
  const columns =
    zoom === GanttZoom.week
      ? weekColumns(first, days, weekStart)
      : Array.from({ length: days }, (_, from) => {
          const date = addDays(first, from)
          return { key: date, day: date, from, days: 1 }
        })
  return { first, days, rows, columns }
}

/** Moves a task by `days`, keeping its length. */
const shifted = (task: GanttTask, days: number, resource = task.resource): GanttChange => ({
  start: addDays(task.start, days),
  end: addDays(task.end, days),
  resource,
})

type GanttLabels = {
  /** Names the column of resources. */
  resource: string
  zoom: string
  day: string
  week: string
  /** A bar's name: "Kickoff, Rosa Díaz, Dec 10 to Dec 12". */
  task: (task: { title: string; resource: string; start: string; end: string; days: number }) => string
  /** Read after a locked task's name. */
  locked: string
  /** How to move and resize a bar from the keyboard, read once on each bar. */
  keyboard: string
  /** Names today's date beside the range. */
  today: string
  /** Shown when there are no resources. */
  empty: string
}

const ganttLabels: GanttLabels = {
  resource: "Resource",
  zoom: "Zoom",
  day: "Day",
  week: "Week",
  task: ({ title, resource, start, end, days }) =>
    days === 1 ? `${title}, ${resource}, ${start}` : `${title}, ${resource}, ${start} to ${end}`,
  locked: "Locked",
  keyboard: "Alt with arrows moves, Shift with Left or Right changes the end, Enter opens.",
  today: "Today",
  empty: "Nothing to schedule yet",
}

const shortDay: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }

/** The days from `start` to `end` in `locale`: "Dec 7 – 9". */
function formatDays(
  start: PlainDay,
  end: PlainDay,
  locale?: string,
  options: Intl.DateTimeFormatOptions = shortDay,
): string {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" })
  // Workaround: Node writes thin spaces around a range's dash and Chrome plain ones, so a server's text wouldn't hydrate.
  return format
    .formatRange(new Date(`${start}T00:00:00Z`), new Date(`${end}T00:00:00Z`))
    .replaceAll(/[\u2009\u202f]/g, " ")
}

/** A bar's name, with its days in `locale`. */
function taskName(task: GanttTask, resource: string, labels: GanttLabels, locale?: string) {
  const name = labels.task({
    title: task.title,
    resource,
    start: formatDay(task.start, locale, shortDay),
    end: formatDay(task.end, locale, shortDay),
    days: daysOf(task),
  })
  return task.locked ? `${name}, ${labels.locked}` : name
}

export {
  GanttTitleSide,
  GanttZoom,
  dayWidth,
  daysOf,
  formatDays,
  ganttLabels,
  layoutGantt,
  monthColumns,
  shifted,
  taskName,
  weekendDays,
}
export type { GanttBar, GanttChange, GanttColumn, GanttLabels, GanttLayout, GanttResource, GanttRow, GanttTask }
