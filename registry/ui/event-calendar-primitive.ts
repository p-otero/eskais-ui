import { definePrimitive, selects } from "@ui-sdk/core"

import { createCalendarApi } from "@/components/ui/event-calendar-api"
import { CalendarView, calendarViews, slotKey, slotOf } from "@/components/ui/event-calendar-period"
import {
  dayOfKey,
  type CalendarPopupState,
  type CalendarNotice,
  type EventCalendarOptions,
  type EventCalendarState,
  type ScopeQuestion,
} from "@/components/ui/event-calendar-state"
import { plainDay } from "@/components/ui/event-calendar-clock"
import { isOneOf } from "@/lib/narrow"

type DayProps = { value: string; picks: boolean }
type StopProps = { value: string; first: boolean }
type MoreProps = StopProps & { ids: readonly string[] | null }

const eventKeys = [
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "Escape",
  "alt+ArrowUp",
  "alt+ArrowDown",
  "alt+ArrowLeft",
  "alt+ArrowRight",
  "alt+shift+ArrowUp",
  "alt+shift+ArrowDown",
  "alt+shift+ArrowLeft",
  "alt+shift+ArrowRight",
] as const

const viewOr = (view: CalendarView | undefined) => (isOneOf(calendarViews, view) ? view : undefined)

const stopTabIndex = ({ stop, day }: EventCalendarState, key: string, { first }: StopProps) =>
  stop === key || (stop === null && first && plainDay(dayOfKey(key)) === day) ? "0" : "-1"

/**
 * A calendar of days and hours with two tab stops: its grid, whose arrows move by day or slot, and the events of the
 * day with focus, whose arrows walk them in time order and with Alt move them. Agents go to dates, change the view, and
 * open, add, move and resize events; removing one is a part of its own that asks for confirmation.
 */
const eventCalendar = definePrimitive({
  name: "event-calendar",
  options: {
    model: "value",
    date: "string",
    defaultDate: "string",
    onDateChange: "callback",
    view: "string",
    defaultView: "string",
    onViewChange: "callback",
    allow: "action",
    onEventChange: "action",
    onCreate: "action",
    onCompose: "callback",
    onRemove: "action",
    onRestore: "action",
    onSeriesChange: "action",
    onOpen: "callback",
    onPendingChange: "callback",
  },
  state: ({ model, ...options }: EventCalendarOptions): EventCalendarState => {
    const date = options.date ?? options.defaultDate ?? model.today
    return {
      view: viewOr(options.view ?? options.defaultView) ?? model.views[0] ?? CalendarView.month,
      date,
      day: date,
      minutes: model.startMinutes,
      stop: null,
      selected: null,
      popup: null as CalendarPopupState | null,
      notice: null as CalendarNotice | null,
      scope: null as ScopeQuestion | null,
    }
  },
  sync: ({ date, view }) => ({
    ...(date === undefined ? {} : { date }),
    ...(view === undefined ? {} : { view }),
  }),
  controlled: ["date", "view"],
  api: createCalendarApi,
  slots: (slot) => ({
    root: slot({
      role: "group",
      on: {
        keydown: (event, { api }) => {
          if (event.defaultPrevented || event.key !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey) return
          if (api.undoByKey(event)) event.preventDefault()
        },
      },
      bind: (el, { api }) => api.bindPointer(el),
    }),
    grid: slot({ role: "grid", keys: { none: "its days and slots move focus" } }),
    instructions: slot({ attrs: (_state, { id }) => ({ id: `${id}-instructions`, hidden: "" }) }),
    day: slot<DayProps>({
      props: { value: "string", picks: "boolean" },
      role: "gridcell",
      focus: "roving",
      keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Enter", " "],
      // Perf: a move renders only the day losing the stop and the one taking it.
      selects: selects({
        day: ({ key }) => [key],
        minutes: () => [],
        stop: () => [],
        selected: () => [],
        popup: () => [],
        notice: () => [],
        scope: () => [],
      }),
      attrs: ({ day }, { key, props }) => ({
        tabindex: day === key ? "0" : "-1",
        "aria-selected": props.picks ? String(day === key) : undefined,
        "data-active": day === key ? "" : undefined,
      }),
      press: ({ key, api, props }, event) => {
        api.pressDay(key, props.picks, event)
      },
      on: {
        focus: (_event, { api, key }) => {
          api.focus.cellFocused(key, undefined)
        },
        keydown: (event, { el, api, props }) => {
          if (event.defaultPrevented || event.target !== el) return
          if (api.keyOnDay(event, el, props.picks)) event.preventDefault()
        },
      },
      bind: (el, { key, api }) => {
        api.focus.bindCell(el, key)
      },
    }),
    slot: slot<{ value: string }>({
      props: { value: "string" },
      role: "gridcell",
      focus: "roving",
      keys: [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Home",
        "End",
        "mod+Home",
        "mod+End",
        "PageUp",
        "PageDown",
        "Enter",
        " ",
      ],
      attrs: ({ day, minutes }, { key }) => ({
        tabindex: slotKey(day, minutes) === key ? "0" : "-1",
      }),
      press: ({ key, api }, event) => {
        api.composeAt(slotOf(key), event)
      },
      on: {
        focus: (_event, { api, key }) => {
          const { day, minutes } = slotOf(key)
          api.focus.cellFocused(day, minutes)
        },
        keydown: (event, { el, api, key }) => {
          if (event.defaultPrevented || event.target !== el) return
          if (api.keyOnSlot(event, el, key)) event.preventDefault()
        },
      },
      bind: (el, { key, api }) => {
        api.focus.bindCell(el, key)
      },
    }),
    event: slot<StopProps>({
      props: { value: "string", first: "boolean" },
      role: "button",
      focus: "roving",
      keys: eventKeys,
      // Perf: of 2,000 events only the ones whose tab stop or selection changes render again.
      selects: selects({
        stop: ({ key, props }) => (props.first ? [key, null] : [key]),
        day: ({ key, props }) => (props.first ? [plainDay(dayOfKey(key))] : []),
        selected: ({ key }) => [key],
        minutes: () => [],
        date: () => [],
        popup: () => [],
        notice: () => [],
        scope: () => [],
      }),
      attrs: (state, { key, props, id, api }) => ({
        tabindex: stopTabIndex(state, key, props),
        "aria-haspopup": "dialog",
        "aria-describedby": api.movable(key) ? `${id}-instructions` : undefined,
        "data-calendar-event": "",
        "data-calendar-stop": key,
        "data-selected": state.selected === key ? "" : undefined,
      }),
      state: (state, { key }) => ({ selected: state.selected === key }),
      press: ({ key, api }, event) => {
        api.pressEvent(key, event)
      },
      on: {
        focus: (_event, { api, key }) => {
          api.focus.eventFocused(key)
        },
        keydown: (event, { el, api, key }) => {
          if (event.defaultPrevented || event.target !== el) return
          if (api.keyOnEvent(event, el, key)) event.preventDefault()
        },
      },
      bind: (el, { key, api }) => {
        api.focus.bindEvent(el, key)
      },
    }),
    listed: slot<StopProps>({
      props: { value: "string", first: "boolean" },
      role: "button",
      focus: "tab-stop",
      press: ({ key, api }, event) => {
        api.pressListed(key, event)
      },
    }),
    more: slot<MoreProps>({
      props: { value: "string", first: "boolean", ids: "value" },
      role: "button",
      focus: "roving",
      keys: eventKeys,
      attrs: (state, { key, props }) => ({
        tabindex: stopTabIndex(state, key, props),
        "aria-haspopup": "dialog",
        "data-calendar-stop": key,
      }),
      press: ({ key, api, props }, event) => {
        api.pressMore(key, props.ids, event)
      },
      on: {
        focus: (_event, { api, key }) => {
          api.focus.eventFocused(key)
        },
        keydown: (event, { el, api, key }) => {
          if (event.defaultPrevented || event.target !== el) return
          if (api.keyOnEvent(event, el, key)) event.preventDefault()
        },
      },
    }),
  }),
  agent: {
    actions: ["goTo", "previous", "next", "setView", "open", "create", "move", "resize", "undo"],
    items: (api) => api.items(),
  },
})

export { eventCalendar }
