import { useState } from "react"

import { CodeBlock } from "@/components/ui/code-block"
import { RecurrenceRuleField } from "@/components/ui/recurrence-field"

export default function RecurrenceFieldDemo() {
  const [lines, setLines] = useState<readonly string[]>(["RRULE:FREQ=WEEKLY;BYMONTH=1,2,3,4,5,6,7,9,10,11,12;BYDAY=TU"])
  return (
    <div className="flex w-full max-w-sm flex-col gap-group">
      <RecurrenceRuleField
        aria-label="Planning repeats"
        start="2026-12-15T09:00"
        timeZone="Europe/Madrid"
        locale="en-GB"
        value={lines}
        onValueChange={setLines}
      />
      <CodeBlock code={lines.join("\n")} language="text" title="value" />
    </div>
  )
}
