import { createChange } from "@ui-sdk/core"

import { dayArgument, eventArgument, scopeArgument, timeArgument } from "@/components/ui/event-calendar-arguments"
import {
  shiftedByDays,
  shiftedByMinutes,
  spanFrom,
  spanOf,
  startingAt,
  timesOf,
  wallOf,
} from "@/components/ui/event-calendar-changes"
import { dayNumber, minuteMs, plainDay } from "@/components/ui/event-calendar-clock"
import { bindCalendarPointer } from "@/components/ui/event-calendar-pointer"
import { createCalendarEditing, type CalendarCall } from "@/components/ui/event-calendar-editing"
import { createCalendarFocus } from "@/components/ui/event-calendar-focus"
import { daysCovered } from "@/components/ui/event-calendar-lanes"
import { instantOfTime, spansDays, timedWithin, type IndexedEvent } from "@/components/ui/event-calendar-index"
import { dayAfterKey, readingKey, slotAfterKey, type SlotPlace } from "@/components/ui/event-calendar-navigation"
import { CalendarView, hasHours, periodOf, slotOf, stepDate } from "@/components/ui/event-calendar-period"
import {
  type CalendarContext,
  CalendarPopup,
  type CalendarPopupState,
  CalendarReason,
  CalendarSlot,
  dayOfKey,
  eventKey,
  eventOfKey,
} from "@/components/ui/event-calendar-state"
import type { EventSpan } from "@/components/ui/event-calendar-text"
import { settled } from "@/lib/action-refusal"
import { isElementOf, isOneOf, stringOf } from "@/lib/narrow"
import type { SeriesScope } from "@/lib/recurrence-series"

const newEventMinutes = 60
const imperative: CalendarCall = { reason: CalendarReason.imperative }
const pressed = (event: Event | undefined): CalendarCall =>
  event ? { reason: CalendarReason.press, event } : imperative

const isRtl = (el: HTMLElement) => getComputedStyle(el).direction === "rtl"
const isDayNumber = (target: EventTarget | null) =>
  isElementOf(target, "HTMLElement") && target.closest("[data-calendar-day-number]") !== null
const isOnEvent = (target: EventTarget | null | undefined) =>
  isElementOf(target, "HTMLElement") && target.closest("[data-calendar-stop]") !== null
const isPointerPress = (event: Event | undefined) => event?.type === "click" && "detail" in event && event.detail !== 0

function createCalendarApi(context: CalendarContext) {
  const { store } = context
  const changeState = createChange(context)
  const focus = createCalendarFocus(context)
  const editing = createCalendarEditing(context)
  const model = () => context.options().model
  const period = () => periodOf(store.get().view, store.get().date, model().weekStart)
  const visible = () => model().index.within(model().clock.days(period().first, period().count))

  context.onOptions((options) => {
    const { date } = options
    if (date !== undefined && date !== store.get().date) store.set({ day: date, stop: null })
  })

  const showDate = (action: string, date: string, call: CalendarCall) => {
    if (store.get().date === date) return true
    if (!changeState("date", date, call)) return settled(false, action, call)
    store.set({ day: date, stop: null, popup: null, selected: null })
    return true
  }

  const showView = (view: CalendarView, call: CalendarCall) => {
    if (store.get().view === view) return true
    if (!changeState("view", view, call)) return settled(false, "setView", call)
    store.set({ stop: null, popup: null, selected: null })
    return true
  }

  const goToPlace = (
    { day, minutes }: SlotPlace,
    slot: typeof CalendarSlot.day | typeof CalendarSlot.slot,
    call: CalendarCall,
  ) => {
    if (!focus.inPeriod(day) && !showDate("goTo", day, call)) return
    store.set({ day, minutes, stop: null })
    focus.focusCell(slot)
  }

  const compose = (span: EventSpan, event: Event | undefined) => {
    if (!editing.canCreate()) return false
    const permission = editing.allowed(null, span)
    if (permission !== true) {
      const { labels, when } = model().text
      editing.say({ text: labels.refused(when(span), permission.reason), undo: false })
      return false
    }
    const { onCreate, onCompose } = context.options()
    if (onCreate) store.set({ popup: { kind: CalendarPopup.draft, span }, selected: null })
    else onCompose?.({ title: "", ...timesOf(span) }, { event })
    return true
  }

  const startPlaceOf = (span: EventSpan): SlotPlace => {
    const { clock } = model()
    if (span.allDay) return { day: plainDay(span.start), minutes: store.get().minutes }
    return { day: plainDay(clock.dayOf(span.start)), minutes: wallOf(span.start, clock) }
  }

  const composeAt = ({ day, minutes }: SlotPlace, event: Event | undefined) => {
    const start = model().clock.instantAt(dayNumber(day), minutes)
    const length = Math.max(newEventMinutes, model().slotMinutes)
    return compose({ allDay: false, start, end: start + length * minuteMs }, event)
  }

  const openDay = (day: string, event: Event | undefined) => {
    const view = model().views.find((offered) => offered === CalendarView.day)
    if (view === undefined) return false
    const call = pressed(event)
    if (!showDate("goTo", day, call) || !showView(view, call)) return false
    if (event) focus.focusCell()
    return true
  }

  const openEvent = (key: string, entry: IndexedEvent, event: Event | undefined) => {
    editing.endSeries()
    const { onOpen } = context.options()
    if (onOpen) onOpen(entry.event, { event })
    else store.set({ popup: { kind: CalendarPopup.event, key, id: entry.event.id } })
    return true
  }

  const firstDayOf = (entry: IndexedEvent) => (entry.allDay ? entry.start : model().clock.dayOf(entry.start))

  const followEvent = (span: EventSpan, id: string, call: CalendarCall) => {
    focus.awaitEvent(id)
    const day = plainDay(span.allDay ? span.start : model().clock.dayOf(span.start))
    if (!focus.inPeriod(day)) showDate("goTo", day, call)
  }

  const changeAfterKey = (entry: IndexedEvent, key: string, resizing: boolean): EventSpan | undefined => {
    const { clock, slotMinutes } = model()
    const inHours = hasHours(store.get().view) && !spansDays(entry)
    const sideways = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0
    const down = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0
    if (sideways === 0 && down === 0) return undefined
    const span = spanOf(entry)
    if (resizing) {
      if (inHours) return down === 0 ? undefined : { ...span, end: span.end + down * slotMinutes * minuteMs }
      return entry.allDay && sideways !== 0 ? { ...span, end: span.end + sideways } : undefined
    }
    if (inHours && down !== 0) return shiftedByMinutes(span, down * slotMinutes, clock)
    const weeks = store.get().view === CalendarView.month ? down * 7 : 0
    return sideways + weeks === 0 ? undefined : shiftedByDays(span, sideways + weeks, clock)
  }

  const keyOnEvent = (event: KeyboardEvent, el: HTMLElement, key: string) => {
    const entry = model().index.find(eventOfKey(key))
    const call = { reason: CalendarReason.key, event }
    const name = readingKey(event, isRtl(el))
    if (event.altKey && entry) {
      const next = changeAfterKey(entry, name, event.shiftKey)
      if (!next) return false
      const empty = next.allDay ? next.end < next.start : next.end <= next.start
      const action = event.shiftKey ? "resize" : "move"
      if (!empty && editing.changeByKey(action, entry, next, call)) followEvent(next, entry.event.id, call)
      return true
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
    if (event.key === "Escape") {
      if (entry && editing.putBack(entry, call)) focus.awaitEvent(entry.event.id)
      else focus.focusCell()
      return true
    }
    if (!name.startsWith("Arrow") && name !== "Home" && name !== "End") return false
    focus.stopAfter(el, name)?.focus()
    return true
  }

  return {
    editing,
    focus,
    compose,
    composeAt,
    period,
    keyOnEvent,
    movable(key: string) {
      const entry = model().index.find(eventOfKey(key))
      return entry !== undefined && editing.editable(entry)
    },
    pressEvent(key: string, event?: Event) {
      const entry = model().index.find(eventOfKey(key))
      return entry ? openEvent(key, entry, event) : false
    },
    pressListed(id: string, event?: Event) {
      const { popup } = store.get()
      const entry = model().index.find(id)
      return entry && popup?.kind === CalendarPopup.more ? openEvent(popup.key, entry, event) : false
    },
    pressMore(key: string, ids: readonly string[] | null, event?: Event) {
      const day = dayOfKey(key)
      store.set({ popup: { kind: CalendarPopup.more, key, day, ids } })
      return event !== undefined
    },
    pressDay(day: string, picks: boolean, event?: Event) {
      if (isOnEvent(event?.target)) return false
      if (picks) {
        store.set({ day, stop: null })
        return true
      }
      const onEmptySpace = isPointerPress(event) && !isDayNumber(event?.target ?? null)
      if (!onEmptySpace || !editing.canCreate()) return openDay(day, event)
      const number = dayNumber(day)
      return compose({ allDay: true, start: number, end: number }, event)
    },
    keyOnDay(event: KeyboardEvent, el: HTMLElement, picks: boolean) {
      const { day, minutes } = store.get()
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
      if (event.key === "Enter") return picks || openDay(day, event)
      if (event.key === " " && editing.canCreate()) {
        const number = dayNumber(day)
        compose({ allDay: true, start: number, end: number }, event)
        return true
      }
      const next = dayAfterKey(readingKey(event, isRtl(el)), day, model().weekStart)
      if (next === undefined) return false
      goToPlace({ day: next, minutes }, "day", { reason: CalendarReason.key, event })
      return true
    },
    keyOnSlot(event: KeyboardEvent, el: HTMLElement, key: string) {
      if (event.altKey || event.metaKey || event.shiftKey) return false
      if (event.key === "Enter" || event.key === " ") return composeAt(slotOf(key), event) || true
      const { weekStart, slotMinutes } = model()
      const grid = { weekStart, slotMinutes, days: period().count }
      const next = slotAfterKey(readingKey(event, isRtl(el)), event.ctrlKey, slotOf(key), grid)
      if (next === undefined) return false
      goToPlace(next, "slot", { reason: CalendarReason.key, event })
      return true
    },
    /** What a popover points at. */
    anchorOf(popup: CalendarPopupState): HTMLElement | undefined {
      if (popup.kind !== CalendarPopup.draft) return focus.elementOf(popup.key)
      const draft = context.element("root")?.querySelector<HTMLElement>("[data-slot=event-calendar-draft]")
      const day = popup.span.allDay ? popup.span.start : model().clock.dayOf(popup.span.start)
      return draft ?? context.element("day", plainDay(day)) ?? context.element("grid")
    },
    /** Where focus goes once a popover closes. */
    focusAfter(popup: CalendarPopupState): HTMLElement | null {
      if (popup.kind !== CalendarPopup.draft) return focus.elementOf(popup.key) ?? null
      return focus.activeCell() ?? null
    },
    showDay: openDay,
    closePopup() {
      store.set({ popup: null })
    },
    /** Saves the event being written with its title. */
    saveDraft(title: string, event?: Event) {
      const { popup } = store.get()
      if (popup?.kind !== CalendarPopup.draft) return false
      const saved = editing.create(title.trim(), popup.span, { reason: CalendarReason.press, event })
      if (saved) store.set({ popup: null })
      return saved
    },
    /** Goes on writing the new event in the app's own form. */
    expandDraft(title: string, event?: Event) {
      const { popup } = store.get()
      if (popup?.kind !== CalendarPopup.draft) return
      store.set({ popup: null })
      context.options().onCompose?.({ title: title.trim(), ...timesOf(popup.span) }, { event })
    },
    /** Starts a new event at the place with focus, or at the period's day when focus is elsewhere. */
    composeHere(event?: Event) {
      const { day, minutes, view } = store.get()
      if (hasHours(view)) return composeAt({ day, minutes }, event)
      return compose({ allDay: true, start: dayNumber(day), end: dayNumber(day) }, event)
    },
    bindPointer: (root: HTMLElement) =>
      bindCalendarPointer(root, {
        model,
        find: (id) => model().index.find(id),
        editable: (entry) => editing.editable(entry),
        canCreate: editing.canCreate,
        allowed: editing.allowed,
        select: (key) => {
          store.set({ selected: key })
        },
        selected: () => store.get().selected,
        elementOf: (key) => focus.elementOf(key),
        drop: (action, entry, span, event) => {
          editing.change(action, entry, span, { reason: CalendarReason.drag, event })
        },
        draft: (span, event) => {
          store.set({ ...startPlaceOf(span), stop: null })
          compose(span, event)
        },
        pressSlot: (place, event) => {
          store.set({ ...place, stop: null })
          if (!composeAt(place, event)) focus.focusCell()
        },
        step: (by, unit, event) => {
          const call = { reason: CalendarReason.drag, event }
          const { view, date, day } = store.get()
          const next = stepDate(
            unit === CalendarSlot.day ? CalendarView.day : view,
            unit === CalendarSlot.day ? day : date,
            by,
          )
          if (!focus.inPeriod(next) || unit !== CalendarSlot.day) showDate(by < 0 ? "previous" : "next", next, call)
          else store.set({ day: next, stop: null })
        },
      }),

    /** Shows the period with a day, like `2026-12-16`. */
    goTo(date: unknown, event?: Event) {
      return showDate("goTo", dayArgument("goTo", date), pressed(event))
    },
    previous(event?: Event) {
      return showDate("previous", stepDate(store.get().view, store.get().date, -1), pressed(event))
    },
    next(event?: Event) {
      return showDate("next", stepDate(store.get().view, store.get().date, 1), pressed(event))
    },
    /** Shows `month`, `week`, `day` or `list`, as far as the calendar offers it. */
    setView(view: unknown, event?: Event) {
      const { views } = model()
      if (!isOneOf(views, view)) {
        throw new RangeError(`\`setView\` takes ${views.join(", ")}, not "${stringOf(view)}".`)
      }
      return showView(view, pressed(event))
    },
    /** Opens an event by its id or title, going to its days first. */
    open(event: unknown) {
      const entry = eventArgument("open", event, visible())
      const day = firstDayOf(entry)
      if (!daysCovered(model().clock.days(period().first, period().count), spanOf(entry))) {
        showDate("open", plainDay(day), imperative)
      }
      return openEvent(eventKey(focus.firstDrawnDay(day), entry.event.id), entry, undefined)
    },
    /** Adds an event from `start` to `end`: two days for all day, else two times. */
    create(title: unknown, start: unknown, end: unknown) {
      const { clock } = model()
      const [from, to] = [timeArgument("create", start, clock), timeArgument("create", end, clock)]
      const span = spanFrom(from, to, clock)
      if (!span) throw new RangeError("`create` takes two days, or two times, not one of each.")
      return editing.create(stringOf(title).trim(), span, imperative)
    },
    /** Moves an event (id or title) to `start`, a day or a time; for a date of a series, `scope` says which move. */
    move(event: unknown, start: unknown, scope?: unknown) {
      const [{ clock }, entry] = [model(), eventArgument("move", event, visible())]
      const options = { scope: scopeArgument("move", scope) }
      const to = timeArgument("move", start, clock)
      const at = instantOfTime(to, clock)
      if (at === undefined) {
        const span = shiftedByDays(spanOf(entry), dayNumber(stringOf(to)) - firstDayOf(entry), clock)
        return editing.change("move", entry, span, imperative, options)
      }
      if (entry.allDay)
        throw new RangeError(`\`move\`: "${entry.event.title}" lasts all day; pass a day like 2026-12-16.`)
      const span = startingAt(spanOf(entry), clock.dayOf(at), wallOf(at, clock), clock)
      return editing.change("move", entry, span, imperative, options)
    },
    /** Sets when an event ends: its last day when it lasts all day, else a time. `scope` as for `move`. */
    resize(event: unknown, end: unknown, scope?: unknown) {
      const [{ clock }, entry] = [model(), eventArgument("resize", event, visible())]
      const to = timeArgument("resize", end, clock)
      const at = instantOfTime(to, clock)
      if (entry.allDay !== (at === undefined)) {
        const takes = entry.allDay ? "its last day, like 2026-12-16" : "a time, like 2026-12-16T10:00"
        throw new RangeError(`\`resize\`: "${entry.event.title}" takes ${takes}.`)
      }
      const span = { ...spanOf(entry), end: at ?? dayNumber(stringOf(to)) }
      return editing.change("resize", entry, span, imperative, { scope: scopeArgument("resize", scope) })
    },
    removeEvent(event: unknown, press?: Event, scope?: unknown) {
      const entry = eventArgument("remove", event, visible())
      const removed = editing.remove(entry, pressed(press), scopeArgument("remove", scope))
      if (removed) store.set({ popup: null })
      return removed
    },
    /** Ctrl+Z, unless it's for a field's own text or there's nothing to undo. */
    undoByKey(event: KeyboardEvent) {
      const isTyping =
        isElementOf(event.target, "HTMLElement") && event.target.matches("input, textarea, [contenteditable]")
      return !isTyping && editing.canUndo() && editing.undo({ reason: CalendarReason.undo, event })
    },
    /** Puts back the last move, change of length or removal. */
    undo: (event?: Event) => editing.undo(event ? { reason: CalendarReason.undo, event } : imperative),
    /** Answers the question which dates of a series a change reaches; `null` leaves it as it was. */
    answerScope: (scope: SeriesScope | null, event?: Event) => editing.answerScope(scope, pressed(event)),
    /** Shows what a scope does while the question is open. */
    showScope: (scope: SeriesScope) => editing.showScope(scope),
    items() {
      const { clock, text } = model()
      const index = visible()
      const { first, count } = period()
      const days = clock.days(first, count)
      const [from, to] = [days[0]!.start, days.at(-1)!.end]
      const whole = index.allDay.filter((entry) => daysCovered(days, entry) !== null)
      return [...whole, ...timedWithin(index, from, to)].map((entry) => ({
        value: entry.event.id,
        label: text.eventName(entry),
      }))
    },
  }
}

type CalendarApi = ReturnType<typeof createCalendarApi>

export { createCalendarApi }
export type { CalendarApi }
