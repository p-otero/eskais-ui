import { definePrimitive } from "@ui-sdk/core"

const none: readonly never[] = []

type EventCalendarRemovalOptions = {
  /** Removes an event by its id or title; for a date of a series, `scope` says which dates go. */
  onRemove?: (event: unknown, scope?: unknown, press?: Event) => unknown
  items?: readonly { value: string; label: string }[]
}

// Security: `remove` apart from the calendar's other actions, so it carries `data-agent-confirm` and they don't.
const eventCalendarRemoval = definePrimitive({
  name: "event-calendar-removal",
  options: { onRemove: "action", items: "value" },
  state: (options: EventCalendarRemovalOptions) => ({ items: options.items ?? none }),
  sync: (options) => ({ items: options.items ?? none }),
  api: (context) => ({
    /** Removes an event (its id or title); for a date of a series, `scope` is `single`, `following` or `all`. */
    remove(event: unknown, scope?: unknown, press?: Event) {
      return context.options().onRemove?.(event, scope, press) ?? false
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["remove"] },
})

export { eventCalendarRemoval }
