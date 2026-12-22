import type { PrimitiveHandle } from "@ui-sdk/react/primitive"
import { useCallback, useSyncExternalStore } from "react"

import type { eventCalendar } from "@/components/ui/event-calendar-primitive"
import { CalendarPopup, type CalendarModel, type EventCalendarState } from "@/components/ui/event-calendar-state"

type CalendarHandle = PrimitiveHandle<typeof eventCalendar>

/** What the calendar's views share. */
type CalendarScope = { handle: CalendarHandle; model: CalendarModel }

/** One value of the calendar's state: the component renders again only when that value changes. */
function useCalendarState<Value extends string | number | boolean | object | null>(
  { instance }: CalendarHandle,
  select: (state: EventCalendarState) => Value,
): Value {
  const read = useCallback(() => select(instance.get()), [instance, select])
  return useSyncExternalStore(instance.subscribe, read, read)
}

/** When the new event being named happens. */
const draftOf = ({ popup }: EventCalendarState) => (popup?.kind === CalendarPopup.draft ? popup.span : null)

export { draftOf, useCalendarState }
export type { CalendarHandle, CalendarScope }
