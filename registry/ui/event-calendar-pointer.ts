import { dayNumber, minutesPerDay, plainDay } from "@/components/ui/event-calendar-clock"
import { DragKind, startCalendarDrag, surfaceOf, type DragHost } from "@/components/ui/event-calendar-drag"
import type { IndexedEvent } from "@/components/ui/event-calendar-index"
import type { SlotPlace } from "@/components/ui/event-calendar-navigation"
import { eventOfKey } from "@/components/ui/event-calendar-state"
import { isElementOf } from "@/lib/narrow"
import { PointerType } from "@/lib/change-reason"

type PointerHost = DragHost & {
  find: (id: string) => IndexedEvent | undefined
  editable: (entry: IndexedEvent) => boolean
  canCreate: () => boolean
  select: (key: string | null) => void
  selected: () => string | null
  elementOf: (key: string) => HTMLElement | undefined
  pressSlot: (place: SlotPlace, event: MouseEvent) => void
  /** A swipe: to the next or previous day, or the next or previous period. */
  step: (by: number, unit: string, event: PointerEvent) => void
}

const holdMs = 400
const holdTolerancePx = 8
const edgePx = 7
const swipePx = 56

const closest = (target: EventTarget | null, selector: string) =>
  isElementOf(target, "HTMLElement") ? target.closest<HTMLElement>(selector) : null

function isOnEndEdge(el: HTMLElement, event: PointerEvent, inHours: boolean) {
  if (event.pointerType === PointerType.touch || el.dataset.endsHere === undefined) return false
  const { bottom, left, right, height } = el.getBoundingClientRect()
  if (inHours) return bottom - event.clientY <= Math.min(edgePx, height / 4)
  const isRtl = getComputedStyle(el).direction === "rtl"
  return (isRtl ? event.clientX - left : right - event.clientX) <= edgePx
}

function slotUnder(surface: HTMLElement, event: MouseEvent, slotMinutes: number): SlotPlace {
  const { left, top, width, height } = surface.getBoundingClientRect()
  const columns = Number(surface.dataset.columns)
  const across = Math.min(columns - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * columns)))
  const isRtl = getComputedStyle(surface).direction === "rtl"
  const minutes = ((event.clientY - top) / height) * minutesPerDay
  return {
    day: plainDay(Number(surface.dataset.first) + (isRtl ? columns - 1 - across : across)),
    minutes: Math.min(minutesPerDay - slotMinutes, Math.max(0, Math.floor(minutes / slotMinutes) * slotMinutes)),
  }
}

/**
 * The calendar's one pointer listener. A mouse drags at once; a finger scrolls, and picks up what it holds. A press on
 * empty time starts an event there, and a swipe across a phone's days changes the period.
 */
function bindCalendarPointer(root: HTMLElement, host: PointerHost) {
  let holding = false
  let swallowsClick = false
  let release: (() => void) | undefined

  const dragFrom = (down: PointerEvent, surface: HTMLElement, lifted: boolean, onEnd: () => void) => {
    const inHours = surface.dataset.calendarSurface === "hours"
    const grip = closest(down.target, "[data-calendar-handle]")?.dataset.calendarHandle
    const source = grip === undefined ? closest(down.target, "[data-calendar-event]") : host.elementOf(grip)
    const entry = source ? host.find(eventOfKey(source.dataset.calendarStop ?? "")) : undefined
    if (!source) {
      if (!host.canCreate() || closest(down.target, "button")) return false
      return startCalendarDrag({ kind: DragKind.create, surface, down, lifted, onEnd }, host)
    }
    if (!entry || !host.editable(entry)) return false
    const resizes = (grip !== undefined || isOnEndEdge(source, down, inHours)) && (inHours || entry.allDay)
    const kind = resizes ? DragKind.resize : DragKind.move
    return startCalendarDrag({ kind, surface, entry, source, down, lifted, onEnd }, host)
  }

  const hold = (down: PointerEvent, surface: HTMLElement) => {
    const { ownerDocument: page } = root
    const pick = () => {
      release?.()
      const source = closest(down.target, "[data-calendar-event]")
      const started = dragFrom(down, surface, true, () => {
        holding = false
      })
      if (!started) return
      holding = true
      swallowsClick = true
      if (source) host.select(source.dataset.calendarStop ?? null)
      if ("vibrate" in navigator) navigator.vibrate(10)
    }
    const timer = setTimeout(pick, holdMs)
    const onMove = (event: PointerEvent) => {
      const [x, y] = [event.clientX - down.clientX, event.clientY - down.clientY]
      if (Math.hypot(x, y) > holdTolerancePx) clearTimeout(timer)
    }
    const onEnd = (event: PointerEvent) => {
      release?.()
      const [x, y] = [event.clientX - down.clientX, event.clientY - down.clientY]
      const swipes = surface.dataset.calendarSwipe !== undefined && event.type === "pointerup"
      if (!swipes || Math.abs(x) < swipePx || Math.abs(x) < 2 * Math.abs(y)) return
      swallowsClick = true
      const isRtl = getComputedStyle(surface).direction === "rtl"
      host.step(x < 0 === isRtl ? -1 : 1, surface.dataset.calendarSwipe ?? "", event)
    }
    page.addEventListener("pointermove", onMove)
    page.addEventListener("pointerup", onEnd)
    page.addEventListener("pointercancel", onEnd)
    release = () => {
      clearTimeout(timer)
      page.removeEventListener("pointermove", onMove)
      page.removeEventListener("pointerup", onEnd)
      page.removeEventListener("pointercancel", onEnd)
      release = undefined
    }
  }

  const onDown = (event: PointerEvent) => {
    swallowsClick = false
    const surface = surfaceOf(event.target)
    const stop =
      closest(event.target, "[data-calendar-handle]")?.dataset.calendarHandle ??
      closest(event.target, "[data-calendar-event]")?.dataset.calendarStop
    if (host.selected() !== null && host.selected() !== stop) host.select(null)
    if (!surface || event.button !== 0 || !event.isPrimary) return
    release?.()
    if (event.pointerType !== PointerType.touch) {
      dragFrom(event, surface, false, () => {})
      return
    }
    if (closest(event.target, "[data-calendar-handle]")) {
      holding = dragFrom(event, surface, true, () => {
        holding = false
      })
      swallowsClick = holding
      return
    }
    hold(event, surface)
  }

  const onClick = (event: MouseEvent) => {
    if (swallowsClick) {
      swallowsClick = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const surface = surfaceOf(event.target)
    if (!surface || closest(event.target, "button, [role=button], [data-slot=event-calendar-day]")) return
    const place = slotUnder(surface, event, host.model().slotMinutes)
    if (surface.dataset.calendarSurface === "hours") host.pressSlot(place, event)
    else if (host.canCreate())
      host.draft({ allDay: true, start: dayNumber(place.day), end: dayNumber(place.day) }, event)
  }

  // Workaround: a finger that has picked something up would still scroll the page or open the browser's own menu;
  // `touch-action` can't change once the finger is down.
  const onTouchMove = (event: TouchEvent) => {
    if (holding && event.cancelable) event.preventDefault()
  }
  const onContextMenu = (event: Event) => {
    if (holding || release) event.preventDefault()
  }

  root.addEventListener("pointerdown", onDown)
  root.addEventListener("click", onClick, true)
  root.addEventListener("touchmove", onTouchMove, { passive: false })
  root.addEventListener("contextmenu", onContextMenu)
  return () => {
    release?.()
    root.removeEventListener("pointerdown", onDown)
    root.removeEventListener("click", onClick, true)
    root.removeEventListener("touchmove", onTouchMove)
    root.removeEventListener("contextmenu", onContextMenu)
  }
}

export { bindCalendarPointer }
