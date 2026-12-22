import { minutesPerDay, wallMinutes, type ZoneDay } from "@/components/ui/event-calendar-clock"
import { spansDays, type IndexedEvent } from "@/components/ui/event-calendar-index"

/** A day's hour is this many rows of a busy stretch's list tall, whatever the density. */
const rowsPerHour = 2.8
const rowMinutes = 60 / rowsPerHour
/** The least an event takes, so its title fits: shorter ones are laid out as if they lasted this long. */
const leastMinutes = 24
const maxDepth = 2

const DayBlockKind = { event: "event", busy: "busy" } as const
type DayBlockKind = (typeof DayBlockKind)[keyof typeof DayBlockKind]

type Stretch = {
  key: string
  /** Minutes past midnight on the wall, cut at the day's edges. */
  from: number
  to: number
  /** How many longer events it sits on top of, each leaving its own title in sight. */
  depth: number
}

type EventBlock = Stretch & {
  kind: typeof DayBlockKind.event
  entry: IndexedEvent
  /** Its lane, the lanes side by side there, and how many it spans. */
  lane: number
  lanes: number
  span: number
  startsHere: boolean
  endsHere: boolean
}

/** More events at once than lanes wide enough to read: a list of their names, and how many more there are. */
type BusyBlock = Stretch & {
  kind: typeof DayBlockKind.busy
  entries: readonly IndexedEvent[]
  shown: readonly IndexedEvent[]
  hidden: number
  /** Its lines, and how many stand side by side where the day is wide. */
  rows: number
  columns: number
}

type DayBlock = EventBlock | BusyBlock

type ClusterOptions = {
  day: ZoneDay
  maxLanes: number
  /** How many lists fit side by side. */
  columns: number
  /** Where the next event starts, so a list knows how far it can reach. */
  room: number
  depth: number
}

type Placed = { entry: IndexedEvent; from: number; to: number; lane: number; span: number }

function placeOn(day: ZoneDay, entry: IndexedEvent): Placed {
  const from = entry.start <= day.start ? 0 : wallMinutes(day, entry.start)
  const end = entry.end >= day.end ? minutesPerDay : wallMinutes(day, entry.end)
  const to = Math.min(minutesPerDay, Math.max(end, from + leastMinutes))
  return { entry, from: Math.min(from, minutesPerDay - leastMinutes), to, lane: 0, span: 1 }
}

function clustersOf(placed: readonly Placed[]): Placed[][] {
  const clusters: Placed[][] = []
  let end = Number.NEGATIVE_INFINITY
  for (const item of placed) {
    if (item.from >= end) clusters.push([item])
    else clusters.at(-1)!.push(item)
    end = Math.max(end, item.to)
  }
  return clusters
}

function assignLanes(cluster: readonly Placed[]): number {
  const ends: number[] = []
  for (const item of cluster) {
    let lane = ends.findIndex((end) => end <= item.from)
    if (lane === -1) lane = ends.length
    ends[lane] = item.to
    item.lane = lane
  }
  return ends.length
}

const widestToWiden = 6

function widen(cluster: readonly Placed[], lanes: number) {
  if (lanes > widestToWiden) return
  for (const item of cluster) {
    const blocked = (lane: number) =>
      cluster.some((other) => other.lane === lane && other.from < item.to && item.from < other.to)
    while (item.lane + item.span < lanes && !blocked(item.lane + item.span)) item.span += 1
  }
}

const rowsIn = (minutes: number) => Math.max(1, Math.floor(minutes / rowMinutes + 0.1))

function busyBlock(items: readonly Placed[], from: number, to: number, depth: number, columns: number): BusyBlock {
  const entries = items.map(({ entry }) => entry)
  const rows = rowsIn(to - from)
  const room = rows * columns
  const shown = entries.length <= room ? entries : entries.slice(0, Math.max(1, room - 1))
  return {
    kind: DayBlockKind.busy,
    key: `busy:${entries[0]!.event.id}`,
    from,
    to,
    depth,
    entries,
    shown,
    hidden: entries.length - shown.length,
    rows,
    columns: Math.min(columns, Math.ceil(entries.length / rows)),
  }
}

const listMinutes = 120

function splitBusy(cluster: readonly Placed[], end: number, { room, depth, columns }: ClusterOptions): BusyBlock[] {
  const groups: { from: number; items: Placed[] }[] = []
  for (const item of cluster) {
    const group = groups.at(-1)
    const from = Math.max(Math.floor(item.from / 60) * 60, cluster[0]!.from)
    if (group && (from < group.from + listMinutes || end - from < 2 * rowMinutes)) group.items.push(item)
    else groups.push({ from, items: [item] })
  }
  return groups.map(({ from, items }, index) => {
    const next = groups[index + 1]
    const to = next ? next.from : Math.min(room, Math.max(end, from + 2 * rowMinutes))
    return busyBlock(items, from, to, depth, columns)
  })
}

const titleMinutes = leastMinutes

function layoutCluster(cluster: readonly Placed[], options: ClusterOptions): DayBlock[] {
  const { day, maxLanes, depth } = options
  const end = cluster.reduce((latest, { to }) => Math.max(latest, to), 0)
  const lanes = assignLanes(cluster)
  const blockOf = (item: Placed, shared: number): EventBlock => ({
    kind: DayBlockKind.event,
    key: item.entry.event.id,
    entry: item.entry,
    from: item.from,
    to: item.to,
    depth,
    lane: item.lane,
    lanes: shared,
    span: item.span,
    startsHere: item.entry.start >= day.start,
    endsHere: item.entry.end <= day.end,
  })
  if (lanes <= maxLanes) {
    widen(cluster, lanes)
    return cluster.map((item) => blockOf(item, lanes))
  }
  const [first, ...rest] = cluster
  if (first && depth < maxDepth && rest[0]!.from >= first.from + titleMinutes) {
    first.lane = 0
    return [blockOf(first, 1), ...layoutClusters(rest, { ...options, depth: depth + 1 })]
  }
  return splitBusy(cluster, end, options)
}

function layoutClusters(placed: readonly Placed[], options: ClusterOptions): DayBlock[] {
  const clusters = clustersOf(placed)
  return clusters.flatMap((cluster, index) =>
    layoutCluster(cluster, { ...options, room: clusters[index + 1]?.[0]?.from ?? options.room }),
  )
}

/**
 * Where a day's timed events go. Events at the same time share the column in up to `maxLanes` lanes; with more, one
 * that starts earlier lies behind the rest with its title in sight, and what's left becomes a list of names.
 */
function layoutDayColumn(day: ZoneDay, entries: readonly IndexedEvent[], maxLanes: number, columns = 1): DayBlock[] {
  const placed = entries.filter((entry) => !spansDays(entry)).map((entry) => placeOn(day, entry))
  placed.sort((a, b) => a.from - b.from || b.to - a.to)
  return layoutClusters(placed, { day, maxLanes: Math.max(1, maxLanes), columns, room: minutesPerDay, depth: 0 })
}

/** An event that takes whole days, as a bar over the days of one week it touches. */
type WeekBar = {
  key: string
  entry: IndexedEvent
  /** The first day's place in the week, and how many days it covers there. */
  from: number
  days: number
  lane: number
  startsHere: boolean
  endsHere: boolean
}

/** A day of a week's row: the bars that start in it, its timed events that fit, and how many don't. */
type WeekCell = {
  bars: readonly WeekBar[]
  /** The rows bars take over this day. */
  lanes: number
  shown: readonly IndexedEvent[]
  hidden: number
}

type WeekInput = {
  days: readonly ZoneDay[]
  spanning: readonly IndexedEvent[]
  /** Each day's timed events, in time order. */
  timed: readonly (readonly IndexedEvent[])[]
  /** How many rows a day has room for. */
  rows: number
}

/** The first and last places in the week an event covers, or `null` when it misses it. */
function daysCovered(
  days: readonly ZoneDay[],
  { allDay, start, end }: Omit<IndexedEvent, "event">,
): [number, number] | null {
  const first = days[0]!
  const last = days.at(-1)!
  if (allDay) {
    if (end < first.day || start > last.day) return null
    return [Math.max(0, start - first.day), Math.min(days.length - 1, end - first.day)]
  }
  if (end <= first.start || start >= last.end) return null
  const from = days.findIndex((day) => start < day.end)
  const to = days.findLastIndex((day) => end > day.start)
  return [from, Math.max(from, to)]
}

function weekBars(days: readonly ZoneDay[], spanning: readonly IndexedEvent[]): WeekBar[] {
  const ends: number[] = []
  return spanning
    .flatMap((entry): WeekBar[] => {
      const covered = daysCovered(days, entry)
      if (!covered) return []
      const [from, to] = covered
      const [first, last] = entry.allDay ? [days[0]!.day, days.at(-1)!.day] : [days[0]!.start, days.at(-1)!.end]
      return [
        {
          key: entry.event.id,
          entry,
          from,
          days: to - from + 1,
          lane: 0,
          startsHere: entry.start >= first,
          endsHere: entry.end <= last,
        },
      ]
    })
    .toSorted((a, b) => a.from - b.from || b.days - a.days)
    .map((bar) => {
      let lane = ends.findIndex((end) => end <= bar.from)
      if (lane === -1) lane = ends.length
      ends[lane] = bar.from + bar.days
      return { ...bar, lane }
    })
}

/** A week as seven cells of rows: bars on top, then timed events, then a count of what didn't fit. */
function layoutWeekRow({ days, spanning, timed, rows }: WeekInput): WeekCell[] {
  const bars = weekBars(days, spanning)
  const over = days.map((_, at) => bars.filter((bar) => bar.from <= at && at < bar.from + bar.days))
  const lanesAt = (at: number, limit: number) =>
    over[at]!.reduce((most, bar) => (bar.lane < limit ? Math.max(most, bar.lane + 1) : most), 0)
  const fits = days.every((_, at) => lanesAt(at, Number.POSITIVE_INFINITY) + timed[at]!.length <= rows)
  const limit = fits ? Number.POSITIVE_INFINITY : Math.max(0, rows - 1)
  return days.map((_, at) => {
    const lanes = lanesAt(at, limit)
    const hiddenBars = over[at]!.filter((bar) => bar.lane >= limit).length
    const free = Math.max(0, rows - lanes)
    const events = timed[at]!
    const all = fits || (hiddenBars === 0 && events.length <= free)
    const shown = all ? events : events.slice(0, Math.max(0, free - 1))
    return {
      bars: over[at]!.filter((bar) => bar.from === at && bar.lane < limit),
      lanes,
      shown,
      hidden: hiddenBars + events.length - shown.length,
    }
  })
}

export { DayBlockKind, daysCovered, layoutDayColumn, layoutWeekRow, leastMinutes, rowsPerHour }
export type { BusyBlock, DayBlock, EventBlock, WeekBar, WeekCell }
