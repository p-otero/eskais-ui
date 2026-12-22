import { GlobeIcon, LockIcon, RepeatIcon, Trash2Icon, XIcon } from "lucide-react"
import { useMemo, useState, type SubmitEvent, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { plainDay } from "@/components/ui/event-calendar-clock"
import type { CalendarEvent, IndexedEvent } from "@/components/ui/event-calendar-index"
import { entriesOn, ListEvent } from "@/components/ui/event-calendar-list"
import { CalendarPopup, type CalendarPopupState, type EventCalendarState } from "@/components/ui/event-calendar-state"
import { dotTone, eventTone } from "@/components/ui/event-calendar-styles"
import { timesThere } from "@/components/ui/event-calendar-text"
import { Input } from "@/components/ui/input"
import { Popover, PopoverClose, PopoverContent, PopoverTitle } from "@/components/ui/popover"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"

type PopupsProps = CalendarScope & {
  locale: string | undefined
  canRemove: boolean
  /** A date of a series goes through `onSeriesChange`. */
  canChangeSeries: boolean
  canExpand: boolean
  renderDetails: ((event: CalendarEvent) => ReactNode) | undefined
}

const popupOf = ({ popup }: EventCalendarState) => popup

function CloseButton({ label }: { label: string }) {
  return (
    <PopoverClose variant="ghost" size="icon" aria-label={label} className="size-control-sm">
      <XIcon />
    </PopoverClose>
  )
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-inline text-body-sm text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span className="min-w-0">{children}</span>
    </p>
  )
}

type DetailsProps = PopupsProps & { entry: IndexedEvent }

function EventDetails({ handle, model, locale, canRemove, canChangeSeries, renderDetails, entry }: DetailsProps) {
  const { event } = entry
  const { text, clock } = model
  const { labels } = text
  const there = timesThere(text, locale, entry, clock)
  const title = event.title || labels.untitled
  return (
    <>
      <div className="flex items-start gap-items">
        <span
          className={`flex h-control-sm items-center before:size-2 before:rounded-full ${dotTone[eventTone(event.tone)]}`}
        />
        <PopoverTitle className="min-w-0 flex-1 self-center text-title-sm leading-snug! wrap-break-word">
          {title}
        </PopoverTitle>
        <CloseButton label={labels.close} />
      </div>
      <div className="flex flex-col gap-inline">
        <p className="text-body-sm tabular-nums">{text.when(entry)}</p>
        {there && event.timeZone && (
          <Fact icon={<GlobeIcon />}>
            {event.timeZone.replaceAll("_", " ")}: {there}
          </Fact>
        )}
        {event.repeats && <Fact icon={<RepeatIcon />}>{labels.repeats}</Fact>}
        {event.locked && <Fact icon={<LockIcon />}>{labels.locked}</Fact>}
        {event.description && <p className="text-body-sm wrap-break-word text-muted-foreground">{event.description}</p>}
      </div>
      {renderDetails?.(event)}
      {(entry.occurrence ? canChangeSeries : canRemove) && !event.locked && (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${labels.removing}: ${title}`}
            data-agent-confirm={`${labels.removing}: ${title}`}
            onClick={(press) => {
              handle.api.removeEvent(event.id, press.nativeEvent)
            }}
          >
            <Trash2Icon />
            {labels.remove}
          </Button>
        </div>
      )}
    </>
  )
}

type MoreState = Extract<CalendarPopupState, { kind: typeof CalendarPopup.more }>

function MoreEvents({ popup, handle, model }: CalendarScope & { popup: MoreState }) {
  const { index, clock, text } = model
  const { day, ids } = popup
  const entries = useMemo(
    () => (ids ? ids.flatMap((id) => index.find(id) ?? []) : entriesOn(index, clock.days(day, 1)[0]!)),
    [ids, index, clock, day],
  )
  return (
    <>
      <div className="flex items-center gap-items">
        <PopoverTitle className="min-w-0 flex-1 text-title-sm leading-snug!">{text.dayLong(day)}</PopoverTitle>
        <CloseButton label={text.labels.close} />
      </div>
      <ScrollArea className="-mx-(--item-padding-x) -mt-inline flex max-h-80 flex-col">
        <ScrollAreaViewport className="min-h-0 flex-1">
          {entries.map((entry) => (
            <ListEvent
              key={entry.event.id}
              handle={handle}
              model={model}
              entry={entry}
              day={day}
              first={false}
              inPopup
            />
          ))}
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" />
      </ScrollArea>
    </>
  )
}

type DraftState = Extract<CalendarPopupState, { kind: typeof CalendarPopup.draft }>

function DraftForm({ popup, handle, model, canExpand }: PopupsProps & { popup: DraftState }) {
  const [title, setTitle] = useState("")
  const { labels, when } = model.text
  const save = (event: SubmitEvent) => {
    event.preventDefault()
    handle.api.saveDraft(title, event.nativeEvent)
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-group">
      <div className="flex flex-col gap-inline">
        <PopoverTitle className="sr-only">{labels.newEvent}</PopoverTitle>
        <Input
          aria-label={labels.title}
          placeholder={labels.title}
          value={title}
          autoComplete="off"
          onChange={(event) => {
            setTitle(event.currentTarget.value)
          }}
        />
        <p className="text-body-sm text-muted-foreground tabular-nums">{when(popup.span)}</p>
      </div>
      <div className="flex justify-end gap-items">
        {canExpand && (
          <Button
            variant="ghost"
            size="sm"
            onClick={(event) => {
              handle.api.expandDraft(title, event.nativeEvent)
            }}
          >
            {labels.moreOptions}
          </Button>
        )}
        <Button type="submit" size="sm">
          {labels.save}
        </Button>
      </div>
    </form>
  )
}

function PopupBody({ popup, ...props }: PopupsProps & { popup: CalendarPopupState }) {
  if (popup.kind === CalendarPopup.more) return <MoreEvents popup={popup} handle={props.handle} model={props.model} />
  if (popup.kind === CalendarPopup.draft) return <DraftForm {...props} popup={popup} />
  const entry = props.model.index.find(popup.id)
  return entry ? <EventDetails {...props} entry={entry} /> : null
}

/** The calendar's one popover: an event's details, a day's other events, or a new event's name. */
function CalendarPopups(props: PopupsProps) {
  const { handle, model } = props
  const popup = useCalendarState(handle, popupOf)
  const [shown, setShown] = useState<CalendarPopupState | null>(popup)
  if (popup && popup !== shown) setShown(popup)
  const anchor = useMemo(() => {
    if (!shown) return undefined
    return {
      getBoundingClientRect: () => handle.api.anchorOf(shown)?.getBoundingClientRect() ?? new DOMRect(),
    }
  }, [handle, shown])
  const isOpen = popup !== null && (popup.kind !== CalendarPopup.event || model.index.find(popup.id) !== undefined)
  // Workaround: the popover stays mounted while closed, since one that mounts open counts as rendered open and leaves focus where it is.
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handle.api.closePopup()
      }}
    >
      {shown && (
        <PopoverContent
          anchor={anchor}
          side={shown.kind === CalendarPopup.more ? "bottom" : "right"}
          align="start"
          initialFocus={shown.kind === CalendarPopup.draft ? "input" : "auto"}
          finalFocus={() => handle.api.focusAfter(shown)}
          className="w-80"
        >
          <PopupBody key={shown.kind === CalendarPopup.draft ? plainDay(0) : shown.key} {...props} popup={shown} />
        </PopoverContent>
      )}
    </Popover>
  )
}

export { CalendarPopups }
