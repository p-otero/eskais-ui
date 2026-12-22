import { createChange, definePrimitive, type ChangeDetails } from "@ui-sdk/core"

import { readLines, linesOf, seriesStartOf, skipTime } from "@/components/ui/recurrence-field-model"
import { settled, unavailable } from "@/lib/action-refusal"
import { isStringArray, stringOf } from "@/lib/narrow"
import { dayOfIso, minutesPerDay, wallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import { parseRecurrence } from "@/lib/recurrence-rule"
import { keepOccurrence } from "@/lib/recurrence-series"
import { ChangeReason } from "@/lib/change-reason"

type RecurrenceValueChangeReason = typeof ChangeReason.inputChange | typeof ChangeReason.imperative

type RecurrenceFieldOptions = {
  /** RFC 5545 lines: `RRULE:…`, then `EXDATE…`; empty when it doesn't repeat. */
  value?: readonly string[]
  defaultValue?: readonly string[]
  onValueChange?: (value: readonly string[], details: ChangeDetails<RecurrenceValueChangeReason>) => void
  /** The series' first date: a day, a wall time on `timeZone`, or an instant. */
  start: unknown
  timeZone?: string | undefined
  disabled?: boolean | undefined
}

type RecurrenceFieldState = { value: readonly string[]; disabled: boolean }

type Call = { reason: RecurrenceValueChangeReason; event?: Event | undefined }

const none: readonly string[] = []
const imperative: Call = { reason: "imperative" }

const sameLines = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((line, index) => line === b[index])

/**
 * A repeat rule as RFC 5545 lines. Agents set the lines (`setValue("RRULE:FREQ=WEEKLY;BYDAY=TU")`), skip a date or
 * keep it again (`skip("2026-12-22")`), and `clear` the repeat; lines that don't read fail with why.
 */
const recurrenceField = definePrimitive({
  name: "recurrence-field",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    start: "value",
    timeZone: "string",
    disabled: "boolean",
  },
  controlled: ["value"],
  state: (options: RecurrenceFieldOptions): RecurrenceFieldState => ({
    value: options.value ?? options.defaultValue ?? none,
    disabled: options.disabled ?? false,
  }),
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    disabled: options.disabled ?? false,
  }),
  api: (context) => {
    const change = createChange(context)
    const write = (value: readonly string[], action: string, call: Call) => {
      if (context.store.get().disabled) return unavailable(action, "isn't available: the field is disabled", call)
      if (sameLines(value, context.store.get().value)) return true
      return settled(change("value", value, call), action, call)
    }
    const series = (action: string, date: unknown) => {
      const zone = wallZone(context.options().timeZone)
      const start = seriesStartOf(context.options().start, zone)
      const { set, error } = readLines(context.store.get().value)
      if (!start || !set.rule) {
        throw new RangeError(`\`${action}\` needs a repeat${error ? `: ${error}` : ""}.`)
      }
      const day = typeof date === "string" ? dayOfIso(date.slice(0, 10)) : undefined
      if (day === undefined) throw new RangeError(`\`${action}\` takes a day like 2026-12-22, not "${stringOf(date)}".`)
      const bare = { ...set, exdates: [] }
      const [wall] = occurrencesOf(bare, start.wall, {
        from: day * minutesPerDay,
        to: (day + 1) * minutesPerDay,
        zone,
        limit: 1,
      })
      if (wall === undefined) throw new RangeError(`\`${action}\`: the repeat has no date on ${stringOf(date)}.`)
      return { set, start, zone, wall }
    }

    return {
      /** Sets the lines, as text (one per line) or a list; an empty one stops the repeat. */
      setValue(lines: unknown, event?: Event) {
        const call = event ? { reason: "input-change" as const, event } : imperative
        const list = isStringArray(lines) ? lines : [stringOf(lines)]
        const kept = list.flatMap((text) => text.split(/\r?\n/u).map((line) => line.trim())).filter(Boolean)
        if (kept.length > 0) parseRecurrence(kept)
        return write(kept, "setValue", call)
      },
      /** Leaves a date out of the repeat: the day it falls on, like `2026-12-22`. */
      skip(date: unknown, event?: Event) {
        const { set, start, zone, wall } = series("skip", date)
        const time = skipTime(wall, start, zone)
        return write(
          linesOf({ ...set, exdates: [...set.exdates, time] }),
          "skip",
          event ? { reason: "input-change", event } : imperative,
        )
      },
      /** Brings back a date the repeat left out. */
      keep(date: unknown, event?: Event) {
        const { set, start, zone, wall } = series("keep", date)
        const kept = keepOccurrence(set, wall, { zone, allDay: start.allDay })
        return write(linesOf(kept), "keep", event ? { reason: "input-change", event } : imperative)
      },
      /** Stops the repeat. */
      clear(event?: Event) {
        return write(none, "clear", event ? { reason: "input-change", event } : imperative)
      },
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group", attrs: (state) => ({ "data-disabled": state.disabled ? "" : undefined }) }),
  }),
  agent: { actions: ["setValue", "skip", "keep", "clear"] },
})

export { recurrenceField }
export type { RecurrenceFieldOptions, RecurrenceFieldState, RecurrenceValueChangeReason }
