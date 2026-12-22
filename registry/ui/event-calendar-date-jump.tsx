import { ChevronDownIcon } from "lucide-react"
import { useState } from "react"

import { Calendar } from "@/components/ui/calendar"
import type { PlainDay } from "@/components/ui/day-schedule-time"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { CalendarView } from "@/components/ui/event-calendar-period"
import type { CalendarScope } from "@/components/ui/use-event-calendar-state"

type DateJumpProps = CalendarScope & {
  title: string
  date: PlainDay
  today: PlainDay | null
  locale: string | undefined
  className: string
}

const isPlainDate = (value: unknown): value is PlainDay => typeof value === "string"

/** The period's name, which opens a small month to go to any date. */
function CalendarDateJump({ handle, model, title, date, today, locale, className }: DateJumpProps) {
  const [open, setOpen] = useState(false)
  const { labels } = model.text
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        variant="ghost"
        aria-label={`${title}, ${labels.goToDate}`}
        tooltip={false}
        className={`h-auto max-w-full min-w-0 px-inset-chip py-0 ${className}`}
      >
        {/* Workaround: a week's title comes from `formatRange`, which Node's ICU and the browser's space differently
            ("14–20 Dec 2026", "14 – 20 Dec 2026"), so a server-rendered title is kept until the period changes. */}
        <span className="truncate" suppressHydrationWarning>
          {title}
        </span>
        <ChevronDownIcon className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-items">
        <PopoverTitle className="sr-only">{labels.goToDate}</PopoverTitle>
        <Calendar
          value={date}
          locale={locale}
          today={today ?? undefined}
          weekStartsOn={model.weekStart}
          labels={{ previousMonth: labels.previous[CalendarView.month], nextMonth: labels.next[CalendarView.month] }}
          className="border-0 bg-transparent p-0 shadow-none"
          onValueChange={(value, details) => {
            if (!isPlainDate(value)) return
            handle.api.goTo(value, details.event)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

export { CalendarDateJump }
