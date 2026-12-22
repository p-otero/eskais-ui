import { CalendarView } from "@/components/ui/event-calendar"
import { RecurrenceDemo } from "../sections/recurrence-demo"

const params = new URLSearchParams(location.search)
const view = Object.values(CalendarView).find((name) => name === params.get("view")) ?? CalendarView.week

/** The recurrence field beside a calendar of series: its view, language and direction come from the address. */
function RecurrenceCheck() {
  return (
    <main
      dir={params.get("dir") ?? undefined}
      className="flex min-h-dvh flex-col bg-background p-inset-surface narrow:p-inline"
    >
      <RecurrenceDemo defaultView={view} locale={params.get("locale") ?? "en-GB"} fill />
    </main>
  )
}

export { RecurrenceCheck }
