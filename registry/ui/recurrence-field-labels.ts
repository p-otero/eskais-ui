import { recurrenceTextEnglish, type RecurrenceTextLabels, type RecurrenceUnit } from "@/lib/recurrence-text"

/**
 * Every word the recurrence field writes, in English by default: its controls, and the sentence's (`RecurrenceTextLabels`),
 * which also name the presets, so a language that rewrites the sentence gets its presets in the same words.
 */
type RecurrenceFieldLabels = RecurrenceTextLabels & {
  /** The field's name, and its choice of repeat. */
  label: string
  custom: string
  /** "Every 2 weeks": the interval's name and each unit, by count. */
  interval: string
  unit: (unit: RecurrenceUnit, count: number) => string
  frequency: string
  /** The weekdays of a weekly repeat, and the day of a monthly or yearly one. */
  weekdays: string
  monthlyOn: string
  /** The months a repeat leaves out. */
  skipMonths: string
  ends: string
  endNever: string
  endOn: string
  endAfter: string
  untilDate: string
  count: string
  /** After the number of dates: "10 times". */
  countUnit: (count: number) => string
  /** The dates the rule makes, and a date's skip toggle. */
  nextDates: string
  skip: (date: string) => string
  skipDate: string
  /** A date picker's words. */
  openCalendar: string
  /** Lines it can't read, with why. */
  unreadable: (reason: string) => string
}

const recurrenceFieldEnglish: RecurrenceFieldLabels = {
  ...recurrenceTextEnglish,
  label: "Repeats",
  custom: "Custom…",
  interval: "Every",
  unit: (unit, count) => (count === 1 ? unit : `${unit}s`),
  frequency: "Repeat unit",
  weekdays: "On these days",
  monthlyOn: "On",
  skipMonths: "Skip months",
  ends: "Ends",
  endNever: "Never",
  endOn: "On a date",
  endAfter: "After",
  untilDate: "Last date",
  count: "Number of dates",
  countUnit: (count) => (count === 1 ? "time" : "times"),
  nextDates: "Next dates",
  skip: (date) => `Skip ${date}`,
  skipDate: "Skip",
  openCalendar: "Choose the last date",
  unreadable: (reason) => `This repeat can't be read: ${reason}`,
}

export { recurrenceFieldEnglish }
export type { RecurrenceFieldLabels }
