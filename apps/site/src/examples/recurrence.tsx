import { CodeBlock } from "@/components/ui/code-block"
import { dayOfCivil, isoWall, minutesPerDay, wallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import { parseRecurrence } from "@/lib/recurrence-rule"
import { describeRecurrence } from "@/lib/recurrence-text"

const zone = wallZone("Europe/Madrid")
const start = dayOfCivil(2026, 3, 10) * minutesPerDay + 9 * 60
const set = parseRecurrence([
  "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;BYMONTH=1,2,3,4,5,6,7,9,10,11,12",
  "EXDATE;TZID=Europe/Madrid:20260319T090000",
])

export default function RecurrenceDemo() {
  const dates = occurrencesOf(set, start, { zone, limit: 6 }).map(
    (wall) => `${isoWall(wall)}  ${new Date(zone.instantOf(wall)).toISOString()}`,
  )
  return (
    <CodeBlock
      code={dates.join("\n")}
      language="text"
      title={describeRecurrence(set, start, { locale: "en-GB", zone })}
      className="w-full"
    />
  )
}
