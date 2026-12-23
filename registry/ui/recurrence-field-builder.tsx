"use client"

import { firstDayOfWeek } from "@ui-sdk/core/date"

import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import type { RecurrenceFieldLabels } from "@/components/ui/recurrence-field-labels"
import { nthOf, type SeriesStart } from "@/components/ui/recurrence-field-model"
import { Select } from "@/components/ui/select"
import { Toggle, ToggleGroup } from "@/components/ui/toggle-group"
import { isOneOf } from "@/lib/narrow"
import { civilOf, minutesPerDay, weekdayOf } from "@/lib/recurrence-days"
import { RecurrenceFrequency, type RecurrenceRule } from "@/lib/recurrence-rule"
import { localeWords, RecurrenceUnit } from "@/lib/recurrence-text"

type BuilderProps = {
  rule: RecurrenceRule
  start: SeriesStart
  labels: RecurrenceFieldLabels
  locale: string | undefined
  weekStart: number | undefined
  disabled: boolean
  onRuleChange: (rule: RecurrenceRule, event: Event | undefined) => void
}

const units = [
  [RecurrenceFrequency.daily, RecurrenceUnit.day],
  [RecurrenceFrequency.weekly, RecurrenceUnit.week],
  [RecurrenceFrequency.monthly, RecurrenceUnit.month],
  [RecurrenceFrequency.yearly, RecurrenceUnit.year],
] as const
const frequencies = units.map(([frequency]) => frequency)

const MonthlyDay = { date: "date", nth: "nth", last: "last" } as const
type MonthlyDay = (typeof MonthlyDay)[keyof typeof MonthlyDay]
const monthlyDays = Object.values(MonthlyDay)

const allMonths = Array.from({ length: 12 }, (_, index) => index + 1)
const monthKeys = allMonths.map(String)

function monthlyDayOf(rule: RecurrenceRule): MonthlyDay {
  const nth = rule.byDay?.[0]?.nth
  if (nth === undefined) return MonthlyDay.date
  return nth < 0 ? MonthlyDay.last : MonthlyDay.nth
}

function inUnit(rule: RecurrenceRule, frequency: RecurrenceFrequency, weekday: number): RecurrenceRule {
  const { interval, count, until, weekStart } = rule
  const kept = { interval, count, until, weekStart }
  if (frequency === RecurrenceFrequency.weekly) return { ...kept, frequency, byDay: [{ weekday }] }
  return { ...kept, frequency, ...(frequency === RecurrenceFrequency.yearly ? {} : { byMonth: rule.byMonth }) }
}

/**
 * Writes a repeat of its own: every how many days, weeks, months or years, on which weekdays or which day of the
 * month, and the months it skips. Each control is a UI SDK part, so agents reach every one.
 */
function RecurrenceBuilder({ rule, start, labels, locale, weekStart, disabled, onRuleChange }: BuilderProps) {
  const words = localeWords(locale)
  const startDay = Math.floor(start.wall / minutesPerDay)
  const weekday = weekdayOf(startDay)
  const { nth, last } = nthOf(startDay)
  const { month, date } = civilOf(startDay)
  const firstDay = weekStart ?? firstDayOfWeek(locale ?? "en")
  const week = Array.from({ length: 7 }, (_, index) => (firstDay + index) % 7)
  const change = (next: Partial<RecurrenceRule>, event: Event | undefined) => {
    onRuleChange({ ...rule, ...next }, event)
  }
  const yearly = rule.frequency === RecurrenceFrequency.yearly
  const nthName = labels.nthWeekday(nth, words.weekday(weekday))
  const lastName = labels.nthWeekday(-1, words.weekday(weekday))
  const ofMonth = (text: string) => (yearly ? labels.onNthOfMonths(text, words.month(month)) : labels.onNth(text))
  const dayOptions = [
    {
      value: MonthlyDay.date,
      label: yearly ? labels.onDate(words.monthDay(month, date)) : labels.onMonthDays([date], words.list),
    },
    ...(nth <= 4 ? [{ value: MonthlyDay.nth, label: ofMonth(nthName) }] : []),
    ...(last ? [{ value: MonthlyDay.last, label: ofMonth(lastName) }] : []),
  ]
  const skipped = allMonths.filter((each) => rule.byMonth !== undefined && !rule.byMonth.includes(each))
  return (
    <div data-slot="recurrence-field-builder" className="flex flex-col gap-group">
      <div className="flex flex-wrap items-center gap-items">
        <span className="text-body text-muted-foreground">{labels.interval}</span>
        <NumberInput
          min={1}
          max={99}
          disabled={disabled}
          value={rule.interval}
          className="w-20"
          onValueChange={(next, details) => {
            if (next !== null && next >= 1) change({ interval: Math.round(next) }, details.event)
          }}
        >
          <NumberInputGroup>
            <NumberInputControl aria-label={labels.interval} />
          </NumberInputGroup>
        </NumberInput>
        <Select<RecurrenceFrequency>
          aria-label={labels.frequency}
          disabled={disabled}
          value={rule.frequency}
          triggerProps={{ className: "w-auto min-w-32" }}
          onValueChange={(next, details) => {
            if (isOneOf(frequencies, next)) onRuleChange(inUnit(rule, next, weekday), details.event)
          }}
          options={units.map(([value, unit]) => ({ value, label: labels.unit(unit, rule.interval) }))}
        />
      </div>
      {rule.frequency === RecurrenceFrequency.weekly && (
        <ToggleGroup
          multiple
          aria-label={labels.weekdays}
          disabled={disabled}
          className="flex-wrap"
          value={(rule.byDay ?? [{ weekday }]).map((day) => String(day.weekday))}
          onValueChange={(next, details) => {
            const days = week.filter((day) => next.includes(String(day)))
            if (days.length > 0) change({ byDay: days.map((day) => ({ weekday: day })) }, details.event)
          }}
        >
          {week.map((day) => (
            <Toggle
              key={day}
              value={String(day)}
              variant="outline"
              aria-label={words.weekday(day)}
              className="size-control rounded-full px-0 text-body-sm"
            >
              {words.weekday(day, "narrow")}
            </Toggle>
          ))}
        </ToggleGroup>
      )}
      {(rule.frequency === RecurrenceFrequency.monthly || yearly) && (
        <Select<MonthlyDay>
          aria-label={labels.monthlyOn}
          disabled={disabled}
          value={monthlyDayOf(rule)}
          onValueChange={(next, details) => {
            if (!isOneOf(monthlyDays, next)) return
            const byDay = next === MonthlyDay.date ? undefined : [{ weekday, nth: next === MonthlyDay.last ? -1 : nth }]
            change(
              { byDay, byMonthDay: undefined, ...(yearly ? { byMonth: byDay ? [month] : undefined } : {}) },
              details.event,
            )
          }}
          options={dayOptions}
        />
      )}
      {!yearly && (
        <div className="flex flex-col gap-inline">
          <span className="text-body-sm text-muted-foreground">{labels.skipMonths}</span>
          <ToggleGroup
            multiple
            aria-label={labels.skipMonths}
            disabled={disabled}
            className="grid w-full grid-cols-6 gap-inline narrow:grid-cols-4"
            value={skipped.map(String)}
            onValueChange={(next, details) => {
              const kept = allMonths.filter((each) => !next.includes(String(each)))
              if (kept.length > 0) change({ byMonth: kept.length === 12 ? undefined : kept }, details.event)
            }}
          >
            {monthKeys.map((key, index) => (
              <Toggle
                key={key}
                value={key}
                variant="outline"
                size="sm"
                aria-label={words.month(index + 1)}
                className="w-full px-0 text-body-sm data-pressed:line-through"
              >
                {words.month(index + 1, "short")}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
      )}
    </div>
  )
}

export { RecurrenceBuilder }
