import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react"
import { memo, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import type { PlainDay } from "@/components/ui/day-schedule-time"
import type { CalendarView, CalendarPeriod } from "@/components/ui/event-calendar-period"
import { CalendarDateJump } from "@/components/ui/event-calendar-date-jump"
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control"
import type { CalendarScope } from "@/components/ui/use-event-calendar-state"

type HeaderProps = CalendarScope & {
  period: CalendarPeriod
  date: PlainDay
  today: PlainDay | null
  canCreate: boolean
  narrow: boolean
  locale: string | undefined
  toolbar?: ReactNode
}

type StepProps = Pick<HeaderProps, "handle" | "model" | "period">

function StepButtons({ handle, model, period }: StepProps) {
  const { labels } = model.text
  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        size="icon"
        aria-label={labels.previous[period.view]}
        onClick={(event) => {
          handle.api.previous(event.nativeEvent)
        }}
      >
        <ChevronLeftIcon className="rtl:rotate-180" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={labels.next[period.view]}
        onClick={(event) => {
          handle.api.next(event.nativeEvent)
        }}
      >
        <ChevronRightIcon className="rtl:rotate-180" />
      </Button>
    </div>
  )
}

// Perf: the checked view carries the indicator's fill itself. The sliding indicator measures its item while the
// calendar mounts, which forced a layout of the whole page before its first paint (11 ms of a 129 ms mount).
const checkedItemClassName =
  "flex-1 data-checked:bg-primary data-checked:shadow-control-thumb data-checked:glass-control transition-colors duration-micro ease-standard"

function ViewSwitch({ handle, model, view }: CalendarScope & { view: CalendarView }) {
  const { labels } = model.text
  return (
    <SegmentedControl<CalendarView>
      aria-label={labels.view}
      value={view}
      onValueChange={(next, details) => {
        if (next) handle.api.setView(next, details.event)
      }}
      className="max-w-full"
    >
      {model.views.map((offered) => (
        <SegmentedControlItem key={offered} value={offered} className={checkedItemClassName}>
          {labels.views[offered]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

/** The period's name, the largest text, beside its arrows; then the views and a new event. On a phone, two rows. */
const CalendarHeader = memo(function CalendarHeader(props: HeaderProps) {
  const { handle, model, period, date, today, canCreate, narrow, locale, toolbar } = props
  const { labels } = model.text
  const goToToday = (event: { nativeEvent: Event }) => {
    if (today !== null) handle.api.goTo(today, event.nativeEvent)
  }
  return (
    <div data-slot="event-calendar-header" className="flex flex-wrap items-center gap-items">
      <h2 aria-live="polite" className={narrow ? "me-auto min-w-0" : "min-w-0"}>
        <CalendarDateJump
          handle={handle}
          model={model}
          title={model.text.title(period, date)}
          date={date}
          today={today}
          locale={locale}
          className={narrow ? "text-title tracking-tight" : "text-display-sm tracking-tight"}
        />
      </h2>
      <StepButtons handle={handle} model={model} period={period} />
      {narrow ? (
        <Button variant="ghost" size="icon" aria-label={labels.today} onClick={goToToday}>
          <CalendarDaysIcon />
        </Button>
      ) : (
        <Button variant="outline" className="me-auto" onClick={goToToday}>
          {labels.today}
        </Button>
      )}
      {toolbar}
      <div className={narrow ? "order-last flex w-full gap-items *:first:flex-1" : "flex gap-items"}>
        {model.views.length > 1 && <ViewSwitch handle={handle} model={model} view={period.view} />}
        {canCreate && (
          <Button
            size={narrow ? "icon" : "default"}
            aria-label={labels.newEvent}
            onClick={(event) => {
              handle.api.composeHere(event.nativeEvent)
            }}
          >
            <PlusIcon />
            {!narrow && labels.newEvent}
          </Button>
        )}
      </div>
    </div>
  )
})

export { CalendarHeader }
