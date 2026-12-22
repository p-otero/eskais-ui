import { Undo2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { EventCalendarState } from "@/components/ui/event-calendar-state"
import { useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"

const noticeOf = ({ notice }: EventCalendarState) => notice

/** Says what just happened over the calendar's lower edge, with a way back. Screen readers hear it as it's announced. */
function CalendarNotice({ handle, model }: CalendarScope) {
  const notice = useCalendarState(handle, noticeOf)
  if (!notice) return null
  return (
    <div
      data-slot="event-calendar-notice"
      className="pointer-events-none absolute inset-x-0 bottom-floating z-sticky flex justify-center px-inset-surface"
    >
      <div className="pointer-events-auto flex min-h-control max-w-full items-center gap-items surface-floating py-inline ps-control-x pe-inline text-body-sm transition-opacity duration-micro ease-standard starting:opacity-0">
        <span className="min-w-0 py-inline">{notice.text}</span>
        {notice.undo ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              handle.api.undo(event.nativeEvent)
            }}
          >
            <Undo2Icon />
            {model.text.labels.undo}
          </Button>
        ) : (
          <span className="w-inline" />
        )}
      </div>
    </div>
  )
}

export { CalendarNotice }
