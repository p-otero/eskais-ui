import { isPlainDay } from "@/components/ui/day-schedule-time"
import type { ZoneClock } from "@/components/ui/event-calendar-clock"
import {
  instantOfTime,
  type CalendarTime,
  type EventIndex,
  type IndexedEvent,
} from "@/components/ui/event-calendar-index"
import { isOneOf, stringOf } from "@/lib/narrow"
import { seriesScopes, type SeriesScope } from "@/lib/recurrence-series"

const fold = (text: string) => text.trim().toLocaleLowerCase()
const namesListed = 10

/** The event an agent names by its id, or by its title when only one has it. */
function eventArgument(action: string, wanted: unknown, index: EventIndex): IndexedEvent {
  const name = stringOf(wanted)
  const byId = index.find(name)
  if (byId) return byId
  const all = [...index.allDay, ...index.timed]
  const byTitle = all.filter(({ event }) => fold(event.title) === fold(name))
  if (byTitle.length === 1 && byTitle[0]) return byTitle[0]
  const listed = (byTitle.length > 1 ? byTitle : all).slice(0, namesListed).map(({ event }) => event)
  const known = listed.map(({ id, title }) => `${title} (${id})`).join(", ")
  const rest = (byTitle.length > 1 ? byTitle : all).length - listed.length
  const list = rest > 0 ? `${known} and ${String(rest)} more` : known || "none"
  throw new RangeError(
    byTitle.length > 1
      ? `\`${action}\`: "${name}" names ${String(byTitle.length)} events; pass its id: ${list}.`
      : `\`${action}\` found no event "${name}". Events: ${list}.`,
  )
}

/** A day like `2026-12-16`, from an agent. */
function dayArgument(action: string, value: unknown) {
  if (!isPlainDay(value)) throw new RangeError(`\`${action}\` takes a day like 2026-12-16, not "${stringOf(value)}".`)
  return value
}

const isTime = (value: unknown): value is CalendarTime =>
  typeof value === "string" || typeof value === "number" || value instanceof Date

/** A day or a time, from an agent: `2026-12-16`, `2026-12-16T10:00` on the calendar's clock, or an ISO instant. */
function timeArgument(action: string, value: unknown, clock: ZoneClock): CalendarTime {
  if (isPlainDay(value)) return value
  if (isTime(value) && instantOfTime(value, clock) !== undefined) return value
  throw new RangeError(
    `\`${action}\` takes a day like 2026-12-16 or a time like 2026-12-16T10:00, not "${stringOf(value)}".`,
  )
}

/** Which dates of a series an agent's change reaches: `single`, `following` or `all`; nothing for one that isn't. */
function scopeArgument(action: string, value: unknown): SeriesScope | undefined {
  if (value === undefined || value === null || value === "") return undefined
  if (isOneOf(seriesScopes, value)) return value
  throw new RangeError(
    `\`${action}\` takes which dates of a series it reaches: ${seriesScopes.join(", ")}, not "${stringOf(value)}".`,
  )
}

export { dayArgument, eventArgument, scopeArgument, timeArgument }
