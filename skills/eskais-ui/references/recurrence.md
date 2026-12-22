# Recurrence

Repeating things (a meeting, a shift, a payment) are stored as RFC 5545 lines, the `recurrence` list Google Calendar uses and Outlook and iCal read: `["RRULE:FREQ=WEEKLY;BYDAY=TU", "EXDATE;TZID=Europe/Madrid:20261222T090000"]`. Keep them as they are in your data; don't invent a JSON shape.

## The field

```tsx
import { RecurrenceRuleField } from "@/components/ui/recurrence-field"

const [lines, setLines] = useState<readonly string[]>([])

<RecurrenceRuleField start="2026-12-15T09:00" timeZone="Europe/Madrid" value={lines} onValueChange={setLines} />
```

- `start` is the series' first date: a day (`2026-12-15`) for an all-day series, a wall time on `timeZone`, or an instant. The presets are named for it ("Weekly on Tuesday", "Monthly on the third Tuesday", "Monthly on the last Tuesday" when it is one).
- "Custom…" opens the builder: every how many days, weeks, months or years, the weekdays, the date or the nth weekday, the months it skips. Then the end (never, a last date, a number of dates), the sentence and the next dates, each with a Skip toggle that writes an `EXDATE`.
- `locale`, `weekStart`, `previewCount` (5), `disabled`. Lines it can't read (an `HOURLY` rule) stay as they are and say why.
- `labels` is every word, in English by default. The sentence is built from parts (`every`, `on`, `months`, `at`, `end`, `skipped`) that `sentence` joins, so a language changes their order and agreement; weekday and month names, times, dates and lists come from `Intl` in `locale`.
- Agents: `setValue` (lines as text or a list), `skip` and `keep` (a day, `2026-12-22`), `clear`.

## The rules without the field

`@/lib/recurrence-rule`, `-expand`, `-text` and `-series` (the `recurrence` item, no dependencies):

- `parseRecurrence(lines)` / `formatRecurrence(set)` read and write RRULE, EXDATE and RDATE; an RRULE it doesn't support (`HOURLY` and finer, `BYSECOND`, `COUNT` with `UNTIL`) throws a `RangeError` with why.
- `occurrencesOf(set, start, { from, to, limit, zone })` gives the dates as wall minutes (`wallZone(timeZone).instantOf(wall)` for the instant). It works on wall time, so 9:00 stays 9:00 across daylight saving; a 2:30 the clocks skip happens at 3:30, one they repeat at its first. It starts at the first period that can reach `from`, so a series from years ago costs the same as a new one.
- `describeRecurrence(set, start, { locale, labels, allDay, zone })` is the sentence.
- `skipOccurrence`, `keepOccurrence`, `splitSeries` (ends a series before a date with `UNTIL`, or splits its `COUNT`) and `shiftSeries` (moves weekdays, month days, times and skipped dates).

## A calendar of series

Give an `EventCalendar` event `recurrence` and it repeats, expanded for the days on screen only. Each date is its own event, id `<id>@20261216T0900` (`@20261216` all day), with the repeat mark. Pass `onSeriesChange` to let people change one:

```tsx
<EventCalendar
  events={events}
  onEventChange={…}
  onSeriesChange={(change) => {
    setEvents((list) => applySeriesChange(list, change))
  }}
/>
```

- A move, a new length or a delete of a date asks "This event / This and following events / All events". `single` adds an `EXDATE` to the series and the date as an event of its own (`seriesId`, `originalStart`); `following` ends the series with `UNTIL` and starts a new one at that date; `all` changes the series. The change gives `next` (the series after, `null` when none is left), `added`, `removed` and `to`; save them, or return a promise. Undo sends the reverse change.
- Deleting carries `data-agent-confirm`. Agents pass `scope` (`single`, `following`, `all`) to `move`, `resize` and `remove`; without it the step fails and lists them.
- `ResourceCalendar seriesActions={{ change, remove }}` does it for a resource's records with a `recurrence` field: App SDK actions with a `scope` field, run on the record with `{ scope, date, start, end }` (`{ scope, date }` to remove).
