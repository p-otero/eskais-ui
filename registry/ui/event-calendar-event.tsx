import { usePart } from "@ui-sdk/react/primitive"
import { LockIcon, RepeatIcon } from "lucide-react"
import type { CSSProperties } from "react"

import type { IndexedEvent } from "@/components/ui/event-calendar-index"
import { dayOfKey, eventKey, eventOfKey, type EventCalendarState } from "@/components/ui/event-calendar-state"
import {
  barClassName,
  blockClassName,
  dotTone,
  eventTone,
  lineTimeClassName,
  rowClassName,
  softTone,
  timeClassName,
  titleClassName,
} from "@/components/ui/event-calendar-styles"
import { useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"
import type { Tone } from "@/lib/tone"
import { tones } from "@/lib/tone"

/** How an event is drawn: over its hours, as a line of a list, or as a bar over its days. */
const EventLook = { block: "block", row: "row", bar: "bar" } as const
type EventLook = (typeof EventLook)[keyof typeof EventLook]

const shared =
  "cursor-pointer outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring data-lifted:opacity-40 data-selected:ring-2 data-selected:ring-ring forced-colors:border forced-colors:border-[CanvasText] forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-solid"

const looks: Record<EventLook, (tone: Tone) => string> = {
  block: (tone) =>
    `absolute focus-visible:z-10 data-ends-here:after:absolute data-ends-here:after:inset-x-0 data-ends-here:after:bottom-0 data-ends-here:after:h-1.5 data-ends-here:after:cursor-ns-resize ${blockClassName} ${softTone[tone]} ${shared}`,
  row: (tone) => `${rowClassName} ${dotTone[tone]} hover:bg-accent ${shared}`,
  bar: (tone) =>
    `absolute z-10 data-cut-start:rounded-s-none data-cut-start:border-s-0 data-cut-end:rounded-e-none data-cut-end:border-e-0 ${barClassName} ${softTone[tone]} ${shared}`,
}

// Perf: each look's classes are joined once per tone, not once per event.
const lookClassName = Object.fromEntries(
  Object.values(EventLook).map((look) => [look, Object.fromEntries(tones.map((tone) => [tone, looks[look](tone)]))]),
)

type EventPartProps = CalendarScope & {
  entry: IndexedEvent
  /** The day it's drawn on, or the first of the days its bar covers there. */
  day: number
  /** The first of its day, which Tab reaches. */
  first: boolean
  look: EventLook
  style?: CSSProperties
  className?: string
  /** Whether there's room for its time too. */
  withTime?: boolean
  /** How many lines a block's title can take; none puts its time beside it, where there's room for both. */
  titleLines?: number
  /** Beside other blocks: its time is only when it starts. */
  isShared?: boolean
  startsHere?: boolean
  endsHere?: boolean
}

const flag = (on: boolean) => (on ? "" : undefined)

function EventPart({
  handle,
  model: { text },
  entry,
  day,
  first,
  look,
  style,
  className,
  withTime = true,
  titleLines = 1,
  isShared = false,
  startsHere = true,
  endsHere = true,
}: EventPartProps) {
  const { event } = entry
  const title = event.title || text.labels.untitled
  const name =
    titleLines > 1 ? (
      <span style={{ WebkitLineClamp: titleLines }} className="line-clamp-1 min-w-0 font-medium wrap-break-word">
        {title}
      </span>
    ) : (
      <span className={titleClassName}>{title}</span>
    )
  const isLine = look === EventLook.block && titleLines < 1
  const named =
    event.repeats || event.locked || isLine ? (
      <span className={`flex max-w-full min-w-0 items-center gap-inline ${isLine ? "min-h-full" : ""}`}>
        {name}
        {event.repeats && <RepeatIcon className="size-3 shrink-0 opacity-70" />}
        {event.locked && <LockIcon className="size-3 shrink-0 opacity-70" />}
      </span>
    ) : (
      name
    )
  const edges = {
    "data-ends-here": flag(endsHere && !event.locked),
    "data-cut-start": flag(!startsHere),
    "data-cut-end": flag(!endsHere),
  }
  const own = lookClassName[look]?.[eventTone(event.tone)] ?? ""
  return usePart(
    handle,
    "event",
    { value: eventKey(day, event.id), first },
    {
      "aria-label": text.eventName(entry, look === EventLook.row),
      style,
      className: className ? `${own} ${className}` : own,
      ...edges,
      children: withTime ? (
        <>
          {named}{" "}
          {look === EventLook.block && (
            <span className={isLine ? lineTimeClassName : timeClassName}>
              {isShared || isLine ? text.timeAt(entry.start) : text.times(entry)}
            </span>
          )}
          {look === EventLook.row && (
            <span className="ms-auto shrink-0 text-muted-foreground tabular-nums">{text.shortTimeAt(entry.start)}</span>
          )}
        </>
      ) : (
        title
      ),
    },
  )
}

function EventHint({ handle, model }: CalendarScope) {
  return usePart(handle, "instructions", {}, { children: model.text.labels.eventHint })
}

type MorePartProps = CalendarScope & {
  day: number
  id: string
  first: boolean
  ids: readonly string[] | null
  count: number
  className?: string
}

/** "3 more": opens the events there's no room for. */
function MorePart({ handle, model: { text }, day, id, first, ids, count, className }: MorePartProps) {
  return usePart(
    handle,
    "more",
    { value: eventKey(day, id), first, ids },
    {
      "aria-label": `${text.labels.more(count)}, ${text.dayLong(day)}`,
      className: `flex h-(--calendar-row) w-full min-w-0 cursor-pointer items-center truncate rounded-(--calendar-row-radius) px-inline text-caption text-muted-foreground outline-none select-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${className ?? ""}`,
      children: text.labels.more(count),
    },
  )
}

const selectedOf = ({ selected }: EventCalendarState) => selected

type HandleProps = CalendarScope & {
  day: number
  /** Where each event that ends here does, by its id. */
  boxes: ReadonlyMap<string, CSSProperties>
}

/** On the event a finger picked up: a grip on its end, within a finger's reach, that changes its length. */
function ResizeHandle({ handle, day, boxes }: HandleProps) {
  const selected = useCalendarState(handle, selectedOf)
  const box = selected !== null && dayOfKey(selected) === day ? boxes.get(eventOfKey(selected)) : undefined
  if (selected === null || !box) return null
  return (
    <span
      aria-hidden="true"
      data-calendar-handle={selected}
      style={box}
      className="absolute z-20 flex h-(--control-height-touch) -translate-y-1/2 touch-none items-center justify-center before:size-3 before:rounded-full before:border-2 before:border-primary before:bg-card before:shadow-control-thumb"
    />
  )
}

export { EventHint, EventLook, EventPart, MorePart, ResizeHandle }
