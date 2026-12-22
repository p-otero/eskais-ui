import { recurrenceField, withUi } from "@eskais/app-sdk"

import { lazyControl } from "@/components/ui/field-parts"
import { RecurrenceCell } from "@/components/ui/field-recurrence-cell"

/** Whether a record repeats, how often and until when. */
export const recurrence = /* @__PURE__ */ withUi(recurrenceField, {
  cell: RecurrenceCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-recurrence-control")),
})
