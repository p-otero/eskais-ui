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
}

type GanttRow = { resource: GanttResource; bars: GanttBar[]; lanes: number }

type GanttColumn = { key: string; day: PlainDay; from: number; days: number }

type GanttLayout = { first: PlainDay; days: number; rows: GanttRow[]; columns: GanttColumn[] }

const daysOf = (task: Pick<GanttTask, "start" | "end">) => daysBetween(task.start, task.end) + 1

function placeBars(tasks: readonly GanttTask[], first: PlainDay, days: number): { bars: GanttBar[]; lanes: number } {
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
    }
  })
  return { bars, lanes: Math.max(1, laneEnds.length) }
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

/** The rows, lanes and columns of `days` days from `first`. */
function layoutGantt({
  resources,
  tasks,
  first,
  days,
  zoom,
  weekStart = 1,
}: {
  resources: readonly GanttResource[]
  tasks: readonly GanttTask[]
  first: PlainDay
  days: number
  zoom: GanttZoom
  weekStart?: number
}): GanttLayout {
  if (!isPlainDay(first)) throw new RangeError(`"${stringOf(first)}" isn't a day like 2026-12-10.`)
  const byResource = new Map<string, GanttTask[]>()
  for (const task of tasks) {
    const list = byResource.get(task.resource)
    if (list) list.push(task)
    else byResource.set(task.resource, [task])
  }
  const rows = resources.map((resource) => ({ resource, ...placeBars(byResource.get(resource.id) ?? [], first, days) }))
  const columns =
    zoom === GanttZoom.week
      ? weekColumns(first, days, weekStart)
      : Array.from({ length: days }, (_, from) => {
          const day = addDays(first, from)
          return { key: day, day, from, days: 1 }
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
  /** Names the today line. */
  today: string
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
}

const shortDay: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }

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

export { GanttZoom, daysOf, ganttLabels, layoutGantt, shifted, taskName }
export type { GanttBar, GanttChange, GanttColumn, GanttLabels, GanttLayout, GanttResource, GanttRow, GanttTask }
