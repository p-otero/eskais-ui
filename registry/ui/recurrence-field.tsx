"use client"

import { usePart, usePrimitive, type PartProps, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { RepeatIcon } from "lucide-react"
import { useCallback, useMemo, useState, useSyncExternalStore } from "react"

import { DatePicker } from "@/components/ui/date-picker"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { RecurrenceBuilder } from "@/components/ui/recurrence-field-builder"
import { recurrenceFieldEnglish, type RecurrenceFieldLabels } from "@/components/ui/recurrence-field-labels"
import {
  endOf,
  linesOf,
  presetOf,
  presetsOf,
  readLines,
  RecurrenceEnd,
  seriesStartOf,
  untilDay,
  untilOf,
  withRule,
  type SeriesStart,
} from "@/components/ui/recurrence-field-model"
import { recurrenceField, type RecurrenceFieldOptions } from "@/components/ui/recurrence-field-primitive"
import { RecurrencePreview } from "@/components/ui/recurrence-field-preview"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Select } from "@/components/ui/select"
import { useLocale } from "@/lib/locale"
import { dayOfIso, isoDay, minutesPerDay, wallZone, weekdayOf, type WallZone } from "@/lib/recurrence-days"
import { RecurrenceFrequency, type RecurrenceRule, type RecurrenceSet } from "@/lib/recurrence-rule"
import { describeRecurrence } from "@/lib/recurrence-text"
import { cn } from "@/lib/utils"

type RecurrenceRuleFieldProps = Omit<PartProps<"div">, "children" | "defaultValue" | "onChange"> &
  Omit<RecurrenceFieldOptions, "timeZone"> & {
    /** The zone the start's wall time is on, like `Europe/Madrid`; the reader's own by default. */
    timeZone?: string
    /** For the names of days and months, dates and times; the page's language by default. */
    locale?: string
    /** The day weeks start on in the weekday toggles, 0 Sunday to 6 Saturday; the locale's by default. */
    weekStart?: number
    /** How many of the next dates it lists. @defaultValue 5 */
    previewCount?: number
    labels?: Partial<RecurrenceFieldLabels>
  }

type FieldHandle = PrimitiveHandle<typeof recurrenceField>

const never = "never"
const custom = "custom"
const firstCount = 10

function useValue({ instance }: FieldHandle) {
  const read = useCallback(() => instance.get().value, [instance])
  return useSyncExternalStore(instance.subscribe, read, read)
}

type EndProps = {
  rule: RecurrenceRule
  start: SeriesStart
  zone: WallZone
  labels: RecurrenceFieldLabels
  locale: string | undefined
  disabled: boolean
  onRuleChange: (rule: RecurrenceRule, event: Event | undefined) => void
}

function RecurrenceEndRow({ rule, start, zone, labels, locale, disabled, onRuleChange }: EndProps) {
  const end = endOf(rule)
  const startDay = Math.floor(start.wall / minutesPerDay)
  const open = { ...rule, count: undefined, until: undefined }
  return (
    <div data-slot="recurrence-field-end" className="flex flex-wrap items-center gap-items">
      <span className="text-body text-muted-foreground">{labels.ends}</span>
      <SegmentedControl<RecurrenceEnd>
        aria-label={labels.ends}
        disabled={disabled}
        value={end}
        onValueChange={(next, details) => {
          if (next === null || next === end) return
          if (next === RecurrenceEnd.never) onRuleChange(open, details.event)
          else if (next === RecurrenceEnd.count) onRuleChange({ ...open, count: firstCount }, details.event)
          else onRuleChange({ ...open, until: untilOf(startDay + 90, start, zone) }, details.event)
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value={RecurrenceEnd.never}>{labels.endNever}</SegmentedControlItem>
        <SegmentedControlItem value={RecurrenceEnd.until}>{labels.endOn}</SegmentedControlItem>
        <SegmentedControlItem value={RecurrenceEnd.count}>{labels.endAfter}</SegmentedControlItem>
      </SegmentedControl>
      {rule.until !== undefined && (
        <DatePicker
          label={labels.untilDate}
          labels={{ trigger: labels.openCalendar }}
          locale={locale}
          disabled={disabled}
          hint={false}
          className="w-44"
          min={isoDay(startDay)}
          value={isoDay(untilDay(rule.until, zone))}
          onValueChange={(next, details) => {
            const day = typeof next === "string" ? dayOfIso(next) : undefined
            if (day !== undefined) onRuleChange({ ...open, until: untilOf(day, start, zone) }, details.event)
          }}
        />
      )}
      {rule.count !== undefined && (
        <div className="flex items-center gap-inline">
          <NumberInput
            min={1}
            max={999}
            disabled={disabled}
            value={rule.count}
            className="w-20"
            onValueChange={(next, details) => {
              if (next !== null && next >= 1) onRuleChange({ ...open, count: Math.round(next) }, details.event)
            }}
          >
            <NumberInputGroup>
              <NumberInputControl aria-label={labels.count} />
            </NumberInputGroup>
          </NumberInput>
          <span className="text-body text-muted-foreground">{labels.countUnit(rule.count)}</span>
        </div>
      )}
    </div>
  )
}

/**
 * A repeat rule written the way people say it: a preset for the common ones ("Weekly on Tuesday", "Monthly on the last
 * Friday"), a rule of its own (every how many days, weeks, months or years, which days, which months it skips), an
 * end, and dates left out. It says the rule as a sentence and lists the next dates. The value is RFC 5545 lines
 * (`RRULE:…`, `EXDATE…`) as Google Calendar, Outlook and iCal store them.
 */
function RecurrenceRuleField({
  start: startProp,
  timeZone,
  locale: localeProp,
  weekStart,
  previewCount = 5,
  labels: labelsProp,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  className,
  ...props
}: RecurrenceRuleFieldProps) {
  const locale = useLocale(localeProp)
  const labels = useMemo(() => ({ ...recurrenceFieldEnglish, ...labelsProp }), [labelsProp])
  const handle = usePrimitive(recurrenceField, {
    value,
    defaultValue,
    onValueChange,
    start: startProp,
    timeZone,
    disabled,
  })
  const lines = useValue(handle)
  const zone = wallZone(timeZone)
  const start = seriesStartOf(startProp, zone) ?? { wall: 0, allDay: true }
  const { set, error } = useMemo(() => readLines(lines), [lines])
  const [building, setBuilding] = useState(false)
  const preset = presetOf(set.rule, start)
  const shown = set.rule ? (building || preset === undefined ? custom : preset) : error ? custom : never
  const write = (next: RecurrenceSet, event: Event | undefined) => {
    handle.api.setValue(linesOf(next), event)
  }
  const changeRule = (rule: RecurrenceRule | undefined, event: Event | undefined) => {
    write(withRule(set, rule, start, zone), event)
  }
  const presets = presetsOf(start)
  const sentenceOf = (rule: RecurrenceRule) =>
    describeRecurrence({ rule, exdates: [], rdates: [], other: [] }, start.wall, { locale, labels, allDay: true, zone })
  const ended = (rule: RecurrenceRule) => ({ ...rule, count: set.rule?.count, until: set.rule?.until })
  const sentence = set.rule ? describeRecurrence(set, start.wall, { locale, labels, allDay: start.allDay, zone }) : ""

  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": props["aria-label"] ?? labels.label,
      className: cn("flex min-w-0 flex-col gap-group", className),
      children: (
        <>
          <Select
            aria-label={labels.label}
            disabled={disabled}
            value={shown}
            onValueChange={(next, details) => {
              setBuilding(next === custom)
              if (next === never) changeRule(undefined, details.event)
              else if (next === custom && !set.rule) {
                changeRule(
                  {
                    frequency: RecurrenceFrequency.weekly,
                    interval: 1,
                    byDay: [{ weekday: weekdayOf(Math.floor(start.wall / minutesPerDay)) }],
                  },
                  details.event,
                )
              } else {
                const chosen = presets.find((each) => each.preset === next)
                if (chosen) changeRule(ended(chosen.rule), details.event)
              }
            }}
            options={[
              { value: never, label: labels.once },
              ...presets.map((each) => ({ value: each.preset, label: sentenceOf(each.rule) })),
              { value: custom, label: labels.custom },
            ]}
          />
          {error && (
            <p data-slot="recurrence-field-error" role="alert" className="text-body-sm text-destructive">
              {labels.unreadable(error)}
            </p>
          )}
          {set.rule && shown === custom && (
            <RecurrenceBuilder
              rule={set.rule}
              start={start}
              labels={labels}
              locale={locale}
              weekStart={weekStart}
              disabled={disabled}
              onRuleChange={changeRule}
            />
          )}
          {set.rule && (
            <RecurrenceEndRow
              rule={set.rule}
              start={start}
              zone={zone}
              labels={labels}
              locale={locale}
              disabled={disabled}
              onRuleChange={changeRule}
            />
          )}
          {set.rule && (
            <div
              data-slot="recurrence-field-rule"
              className="flex flex-col gap-items rounded-control border border-border bg-muted/50 px-inset-item py-inset-item"
            >
              <p aria-live="polite" className="flex items-start gap-inline text-body-sm font-medium">
                <RepeatIcon className="h-lh w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 first-letter:uppercase">{sentence}</span>
              </p>
              <RecurrencePreview
                handle={handle}
                set={set}
                start={start}
                zone={zone}
                labels={labels}
                locale={locale}
                count={previewCount}
                disabled={disabled}
              />
            </div>
          )}
        </>
      ),
    },
    "div",
  )
}

export { RecurrenceRuleField, recurrenceFieldEnglish as recurrenceFieldLabels }
export type { RecurrenceFieldLabels, RecurrenceRuleFieldProps }
