import { bindDrag, createAutoScroll, dragThreshold } from "@ui-sdk/core"

import { shiftedByDays, spanOf, startingAt, wallOf } from "@/components/ui/event-calendar-changes"
import { minutesPerDay } from "@/components/ui/event-calendar-clock"
import type { CalendarEvent, IndexedEvent } from "@/components/ui/event-calendar-index"
import { SeriesAction, type CalendarModel } from "@/components/ui/event-calendar-state"
import {
  barClassName,
  blockClassName,
  eventTone,
  landingClassName,
  liftedClassName,
  softTone,
  timeClassName,
  titleClassName,
} from "@/components/ui/event-calendar-styles"
import type { EventSpan } from "@/components/ui/event-calendar-text"
import { isElementOf } from "@/lib/narrow"

/** What a press on the calendar can drag: an event, its end, or a new one over empty time. */
const DragKind = { move: "move", resize: "resize", create: "create" } as const
type DragKind = (typeof DragKind)[keyof typeof DragKind]

type DragHost = {
  model: () => CalendarModel
  allowed: (event: CalendarEvent | null, span: EventSpan) => { reason: string | undefined } | true
  drop: (
    action: typeof SeriesAction.move | typeof SeriesAction.resize,
    entry: IndexedEvent,
    span: EventSpan,
    event: PointerEvent,
  ) => void
  draft: (span: EventSpan, event: Event) => void
}

type DragStart = {
  kind: DragKind
  surface: HTMLElement
  /** The event pressed, and the element it was pressed on. */
  entry?: IndexedEvent | undefined
  source?: HTMLElement | undefined
  down: PointerEvent
  /** Whether it starts at once, like after a long press, rather than once the pointer moves. */
  lifted: boolean
  onEnd: () => void
}

type Geometry = {
  left: number
  top: number
  cellWidth: number
  cellHeight: number
  columns: number
  rows: number
  first: number
  rtl: boolean
  scroller: HTMLElement | null
  scrollTop: number
}

type Place = { x: number; y: number }

const returnMs = 140
// Spec: the theme's `--ease-standard`, which a Web Animation can't read as a variable.
const standardEasing = "cubic-bezier(0.2, 0, 0, 1)"
const blockInsetPx = 2

function measure(surface: HTMLElement): Geometry {
  const { left, top, width, height } = surface.getBoundingClientRect()
  const columns = Number(surface.dataset.columns)
  const rows = Number(surface.dataset.rows)
  const scroller = surface.closest<HTMLElement>("[data-slot=scroll-area-viewport]")
  return {
    left,
    top,
    cellWidth: width / columns,
    cellHeight: height / rows,
    columns,
    rows,
    first: Number(surface.dataset.first),
    rtl: getComputedStyle(surface).direction === "rtl",
    scroller,
    scrollTop: scroller?.scrollTop ?? 0,
  }
}

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

function element(doc: Document, className: string, ...children: HTMLElement[]) {
  const el = doc.createElement("div")
  el.className = className
  el.append(...children)
  return el
}

function textElement(doc: Document, className: string, text: string) {
  const el = element(doc, className)
  el.textContent = text
  return el
}

const moveTo = (el: HTMLElement, { x, y }: Place) => {
  el.style.transform = `translate3d(${String(x)}px, ${String(y)}px, 0)`
}

/**
 * Follows a pointer that drags an event, its end or a new one. It measures once as it starts; after that the day and
 * the time are arithmetic and what follows the pointer moves with `transform`, so React renders nothing until the drop.
 */
function startCalendarDrag(start: DragStart, host: DragHost): boolean {
  const { kind, surface, entry, source, down } = start
  const layer = surface.querySelector<HTMLElement>(":scope > [data-calendar-layer]")
  if (!layer) return false
  const doc = surface.ownerDocument
  const inHours = surface.dataset.calendarSurface === "hours"
  const { clock, slotMinutes, text } = host.model()

  let geometry: Geometry | undefined
  let span: EventSpan | undefined
  let refused = false
  let pointer = { x: down.clientX, y: down.clientY }
  let origin: Place = { x: 0, y: 0 }
  let scrolled = 0
  const tone = softTone[eventTone(entry?.event.tone)]
  const time = textElement(doc, timeClassName, "")
  const title = textElement(doc, titleClassName, entry ? entry.event.title || text.labels.untitled : "")
  const lifted = inHours
    ? element(doc, `${blockClassName} ${tone} ${liftedClassName}`, title, time)
    : element(doc, `${barClassName} ${tone} ${liftedClassName}`, title)
  const landings = [element(doc, landingClassName)]

  const scroll = createAutoScroll()
  const onScroll = () => {
    if (!geometry?.scroller) return
    scrolled = geometry.scroller.scrollTop - geometry.scrollTop
    follow()
  }

  const columnAt = (at: Geometry, x: number) => {
    const column = clamp(Math.floor((x - at.left) / at.cellWidth), 0, at.columns - 1)
    return at.rtl ? at.columns - 1 - column : column
  }
  const leftOf = (at: Geometry, column: number) => (at.rtl ? at.columns - 1 - column : column) * at.cellWidth
  const rowAt = (at: Geometry, y: number) => clamp(Math.floor((y + scrolled - at.top) / at.cellHeight), 0, at.rows - 1)
  const pressedRow = (at: Geometry) => clamp(Math.floor((down.clientY - at.top) / at.cellHeight), 0, at.rows - 1)
  const minutesAt = (at: Geometry, y: number) => ((y + scrolled - at.top) / at.cellHeight) * minutesPerDay
  const snap = (minutes: number) => Math.round(minutes / slotMinutes) * slotMinutes

  const propose = (next: EventSpan) => {
    if (span && span.start === next.start && span.end === next.end) return
    span = next
    refused = host.allowed(entry?.event ?? null, next) !== true
    for (const el of [lifted, ...landings]) el.toggleAttribute("data-refused", refused)
    time.textContent = text.times(next)
  }

  const drawBlock = (at: Geometry, column: number, from: number, to: number) => {
    const pixels = at.cellHeight / minutesPerDay
    moveTo(lifted, { x: leftOf(at, column) + blockInsetPx, y: from * pixels })
    const height = `${String(Math.max(slotMinutes / 2, Math.min(to, minutesPerDay) - from) * pixels - 1)}px`
    if (lifted.style.height !== height) lifted.style.height = height
  }

  const followHours = (at: Geometry) => {
    const pressed = ((down.clientY - at.top) / at.cellHeight) * minutesPerDay
    const reached = minutesAt(at, pointer.y)
    if (!entry) {
      const from = Math.floor(pressed / slotMinutes) * slotMinutes
      const over = clamp(Math.floor(reached / slotMinutes) * slotMinutes, 0, minutesPerDay - slotMinutes)
      const column = columnAt(at, down.clientX)
      const [first, end] = [Math.min(from, over), Math.max(from, over) + slotMinutes]
      const day = at.first + column
      propose({ allDay: false, start: clock.instantAt(day, first), end: clock.instantAt(day, end) })
      drawBlock(at, column, first, end)
      return
    }
    const from = wallOf(entry.start, clock)
    const length = (entry.end - entry.start) / 60_000
    const startDay = clock.dayOf(entry.start)
    if (kind === DragKind.resize) {
      const minutes = Math.max(from + slotMinutes, snap(from + length + reached - pressed))
      propose({ allDay: false, start: entry.start, end: clock.instantAt(startDay, minutes) })
      drawBlock(at, startDay - at.first, from, minutes)
      return
    }
    const column = columnAt(at, pointer.x)
    const days = column - columnAt(at, down.clientX)
    const minutes = clamp(snap(from + reached - pressed), 0, minutesPerDay - slotMinutes)
    const moved = days !== 0 || minutes !== snap(from)
    propose(moved ? startingAt(spanOf(entry), startDay + days, minutes, clock) : spanOf(entry))
    drawBlock(
      at,
      clamp(startDay + days - at.first, 0, at.columns - 1),
      moved ? minutes : from,
      (moved ? minutes : from) + length,
    )
  }

  const drawDays = (at: Geometry, from: number, to: number) => {
    const [firstRow, lastRow] = [Math.floor(from / at.columns), Math.floor(to / at.columns)]
    for (const extra of landings.splice(lastRow - firstRow + 1)) extra.remove()
    for (let row = firstRow; row <= lastRow; row += 1) {
      const landing = (landings[row - firstRow] ??= element(doc, landingClassName))
      if (!landing.isConnected) layer.prepend(landing)
      landing.toggleAttribute("data-refused", refused)
      const firstCell = row === firstRow ? from % at.columns : 0
      const lastCell = row === lastRow ? to % at.columns : at.columns - 1
      moveTo(landing, { x: Math.min(leftOf(at, firstCell), leftOf(at, lastCell)), y: row * at.cellHeight })
      const [width, height] = [(lastCell - firstCell + 1) * at.cellWidth, at.cellHeight].map(
        (size) => `${String(size)}px`,
      )
      Object.assign(landing.style, { width, height })
    }
  }

  const followDays = (at: Geometry) => {
    const last = at.rows * at.columns - 1
    const cell = rowAt(at, pointer.y) * at.columns + columnAt(at, pointer.x)
    const pressed = pressedRow(at) * at.columns + columnAt(at, down.clientX)
    if (!entry) {
      const [from, to] = [Math.min(pressed, cell), Math.max(pressed, cell)]
      propose({ allDay: true, start: at.first + from, end: at.first + to })
      drawDays(at, from, to)
      return
    }
    const from = spanOf(entry)
    const firstDay = entry.allDay ? entry.start : clock.dayOf(entry.start)
    const lastDay = entry.allDay ? entry.end : clock.dayOf(entry.end - 1)
    if (kind === DragKind.resize) {
      const end = Math.max(firstDay, at.first + cell)
      propose({ ...from, end })
      drawDays(at, clamp(firstDay - at.first, 0, last), end - at.first)
      return
    }
    const days = cell - pressed
    propose(days === 0 ? from : shiftedByDays(from, days, clock))
    drawDays(at, clamp(firstDay + days - at.first, 0, last), clamp(lastDay + days - at.first, 0, last))
    moveTo(lifted, {
      x: origin.x + pointer.x - down.clientX,
      y: origin.y + pointer.y - down.clientY + scrolled,
    })
  }

  const follow = () => {
    if (!geometry) return
    if (inHours) followHours(geometry)
    else followDays(geometry)
  }

  const lift = () => {
    const at = measure(surface)
    const box = source?.getBoundingClientRect()
    geometry = at
    if (inHours) {
      lifted.style.width = `${String(at.cellWidth - 2 * blockInsetPx - 1)}px`
      layer.append(lifted)
    } else {
      if (box && kind === DragKind.move) {
        origin = { x: box.left - at.left, y: box.top - at.top }
        lifted.style.width = `${String(Math.min(box.width, at.cellWidth))}px`
        layer.append(lifted)
      }
    }
    source?.setAttribute("data-lifted", "")
    at.scroller?.addEventListener("scroll", onScroll, { passive: true })
    follow()
  }

  const settle = (returns: boolean) => {
    scroll.stop()
    geometry?.scroller?.removeEventListener("scroll", onScroll)
    source?.removeAttribute("data-lifted")
    for (const landing of landings) landing.remove()
    if (!returns || !source || !geometry || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      lifted.remove()
      return
    }
    const box = source.getBoundingClientRect()
    const home = surface.getBoundingClientRect()
    const to = `translate3d(${String(box.left - home.left)}px, ${String(box.top - home.top)}px, 0)`
    const back = lifted.animate([{ transform: lifted.style.transform }, { transform: to, opacity: 0.5 }], {
      duration: returnMs,
      easing: standardEasing,
    })
    back.addEventListener("finish", () => {
      lifted.remove()
    })
    back.addEventListener("cancel", () => {
      lifted.remove()
    })
  }

  if (start.lifted) lift()
  bindDrag(layer, down, {
    threshold: start.lifted ? 0 : dragThreshold,
    cancelOnEscape: true,
    onStart: () => {
      if (!geometry) lift()
    },
    onMove: ({ x, y }) => {
      pointer = { x, y }
      scroll.update(x, y)
      follow()
    },
    onEnd: (event, canceled) => {
      start.onEnd()
      const landed = geometry && span && !canceled
      const changed = !entry || !span || span.start !== entry.start || span.end !== entry.end
      settle(entry !== undefined && (!landed || refused))
      if (!landed || !span || !changed) return
      if (!entry) host.draft(span, event)
      else host.drop(kind === DragKind.resize ? SeriesAction.resize : SeriesAction.move, entry, span, event)
    },
  })
  return true
}

const surfaceOf = (target: EventTarget | null) =>
  isElementOf(target, "HTMLElement") ? target.closest<HTMLElement>("[data-calendar-surface]") : null

export { DragKind, measure, startCalendarDrag, surfaceOf }
export type { DragHost }
