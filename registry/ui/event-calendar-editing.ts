import { announce, dispatch } from "@ui-sdk/core"

import { eventAt, sameSpan, spanOf, timesOf, type CalendarDraft } from "@/components/ui/event-calendar-changes"
import { minuteMs } from "@/components/ui/event-calendar-clock"
import type { CalendarEvent, IndexedEvent } from "@/components/ui/event-calendar-index"
import { reverseSeriesChange, seriesChangeOf, type CalendarSeriesChange } from "@/components/ui/event-calendar-series"
import {
  CalendarReason,
  SeriesAction,
  type CalendarContext,
  type CalendarNotice,
  type EventCalendarOptions,
} from "@/components/ui/event-calendar-state"
import type { EventSpan } from "@/components/ui/event-calendar-text"
import { settled, unavailable, unavailableBecause } from "@/lib/action-refusal"
import { isRecord, isThenable } from "@/lib/narrow"
import { SeriesScope } from "@/lib/recurrence-series"

type CalendarCall = { reason: CalendarReason; event?: Event | undefined }
export const CalendarCallback = {
  onEventChange: "onEventChange",
  onCreate: "onCreate",
  onRemove: "onRemove",
  onRestore: "onRestore",
  onSeriesChange: "onSeriesChange",
} as const
export type CalendarCallback = (typeof CalendarCallback)[keyof typeof CalendarCallback]
type Step = { id: string; undo: (call: CalendarCall) => boolean }
type ChangeOptions = { undoable?: boolean; scope?: SeriesScope | undefined }

const noticeMs = 8000
const stepsKept = 50

const isPerson = ({ reason }: CalendarCall) => reason !== CalendarReason.imperative

const messageOf = (error: unknown) =>
  isRecord(error) && typeof error.message === "string" && error.message ? error.message : undefined

const pendingOf = (change: CalendarSeriesChange) =>
  [
    [change.series.id, change.next],
    ...change.removed.map(({ id }) => [id, null] as const),
    ...change.added.map((event) => [event.id, event] as const),
  ] as const

/**
 * Moves, resizes, adds and removes events through the app's callbacks: asks `allow` first, shows the result while a
 * callback's promise is open, puts it back with the reason when it rejects, and keeps the steps to undo.
 */
function createCalendarEditing(context: CalendarContext) {
  const { store } = context
  const steps: Step[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let drafts = 0
  let pending = new Map<string, CalendarEvent | null>()
  let series: { id: string; from: EventSpan } | undefined

  const model = () => context.options().model
  const labels = () => model().text.labels
  const titleOf = ({ title }: { title: string }) => title || labels().untitled

  const say = (notice: CalendarNotice) => {
    clearTimeout(timer)
    store.set({ notice })
    announce(notice.text)
    timer = setTimeout(() => {
      store.set({ notice: null })
    }, noticeMs)
  }
  context.onDestroy(() => {
    clearTimeout(timer)
  })

  const ask = <Name extends CalendarCallback>(
    name: Name,
    value: Parameters<NonNullable<EventCalendarOptions[Name]>>[0],
    call: CalendarCall,
  ) => {
    let result: unknown
    const callback = context.options()[name]
    const options = () => ({
      [name]: (given: never, details: never) => {
        result = callback?.(given, details)
      },
    })
    return { accepted: !dispatch({ options }, name, value, call), result }
  }

  const setPending = (id: string, event: CalendarEvent | null | undefined) => {
    pending = new Map(pending)
    if (event === undefined) pending.delete(id)
    else pending.set(id, event)
    context.options().onPendingChange?.(pending)
  }

  const setPendingMany = (entries: readonly (readonly [string, CalendarEvent | null | undefined])[]) => {
    pending = new Map(pending)
    for (const [id, event] of entries) {
      if (event === undefined) pending.delete(id)
      else pending.set(id, event)
    }
    context.options().onPendingChange?.(pending)
  }

  const showWhile = (result: unknown, id: string, event: CalendarEvent | null, title: string, step?: Step) => {
    if (!isThenable(result)) return
    setPending(id, event)
    const release = () => {
      if (pending.get(id) === event) setPending(id, undefined)
    }
    result.then(release, (error: unknown) => {
      release()
      if (step && steps.includes(step)) steps.splice(steps.indexOf(step), 1)
      say({ text: labels().refused(title, messageOf(error)), undo: false })
    })
  }

  const remember = (step: Step) => {
    steps.push(step)
    if (steps.length > stepsKept) steps.shift()
  }

  const refuse = (action: string, title: string, reason: string | undefined, call: CalendarCall) => {
    if (isPerson(call)) say({ text: labels().refused(title, reason), undo: false })
    return reason === undefined
      ? unavailable(action, "isn't available: that time isn't allowed", call)
      : unavailableBecause(action, reason, undefined, call)
  }

  const allowed = (event: CalendarEvent | null, span: EventSpan): { reason: string | undefined } | true => {
    const answer = context.options().allow?.({ event, ...timesOf(span) }) ?? true
    if (answer === true) return true
    return {
      reason: typeof answer === "string" && answer ? answer : undefined,
    }
  }

  const editable = ({ event, occurrence }: IndexedEvent) =>
    (occurrence ? context.options().onSeriesChange : context.options().onEventChange) !== undefined && !event.locked

  const change = (
    action: string,
    entry: IndexedEvent,
    to: EventSpan,
    call: CalendarCall,
    { undoable = true, scope }: ChangeOptions = {},
  ): boolean => {
    if (entry.occurrence) return changeSeries(action, entry, to, call, scope)
    const { event, ...from } = entry
    if (!context.options().onEventChange) {
      return unavailable(action, "isn't available: this calendar is read-only", call)
    }
    if (event.locked) return unavailable(action, `isn't available: "${titleOf(event)}" is locked`, call)
    if (to.allDay ? to.end < to.start : to.end - to.start < minuteMs) {
      throw new RangeError(`\`${action}\`: an event ends after it starts.`)
    }
    if (sameSpan(from, to)) return true
    const permission = allowed(event, to)
    if (permission !== true) return refuse(action, titleOf(event), permission.reason, call)
    const { accepted, result } = ask("onEventChange", { event, ...timesOf(to) }, call)
    if (!accepted) {
      if (isPerson(call)) say({ text: labels().refused(titleOf(event), undefined), undo: false })
      return settled(false, action, call)
    }
    const step: Step = {
      id: event.id,
      undo: (again) => {
        const now = model().index.find(event.id)
        if (!now) return unavailable("undo", `isn't available: "${titleOf(event)}" is gone`, again)
        return change("undo", now, spanOf({ event, ...from }), again, {
          undoable: false,
        })
      },
    }
    if (undoable) remember(step)
    showWhile(result, event.id, eventAt(event, to), titleOf(event), step)
    say({
      text: labels().moved(titleOf(event), model().text.when(to)),
      undo: undoable,
    })
    return true
  }

  let asking: CalendarSeriesChange | undefined
  let asked: IndexedEvent | undefined

  const showAsking = (next: CalendarSeriesChange | undefined) => {
    const shown = asking ? pendingOf(asking).map(([id]) => [id, undefined] as const) : []
    asking = next
    if (next || shown.length > 0) setPendingMany([...shown, ...(next ? pendingOf(next) : [])])
  }
  const stopAsking = () => {
    showAsking(undefined)
  }

  const saveSeries = (
    action: string,
    made: CalendarSeriesChange,
    call: CalendarCall,
    { from, to }: { from: EventSpan; to: EventSpan | null },
    undoable: boolean,
  ): boolean => {
    const title = titleOf(made.occurrence)
    const { accepted, result } = ask("onSeriesChange", made, call)
    if (!accepted) {
      if (isPerson(call)) say({ text: labels().refused(title, undefined), undo: false })
      return settled(false, action, call)
    }
    const step: Step = {
      id: made.series.id,
      undo: (again) => saveSeries("undo", reverseSeriesChange(made), again, { from: to ?? from, to: from }, false),
    }
    if (undoable) remember(step)
    if (isThenable(result)) {
      const shown = pendingOf(made)
      setPendingMany(shown)
      const release = () => {
        setPendingMany(shown.filter(([id, event]) => pending.get(id) === event).map(([id]) => [id, undefined] as const))
      }
      result.then(release, (error: unknown) => {
        release()
        if (steps.includes(step)) steps.splice(steps.indexOf(step), 1)
        say({ text: labels().refused(title, messageOf(error)), undo: false })
      })
    }
    const text = to ? labels().moved(title, model().text.when(to)) : labels().removed(title)
    say({ text, undo: undoable })
    return true
  }

  const changeSeries = (
    action: string,
    entry: IndexedEvent,
    to: EventSpan | null,
    call: CalendarCall,
    scope: SeriesScope | undefined,
  ): boolean => {
    const { event } = entry
    if (!context.options().onSeriesChange) {
      return unavailable(
        action,
        `isn't available: "${titleOf(event)}" repeats, and this calendar changes no series`,
        call,
      )
    }
    if (event.locked) return unavailable(action, `isn't available: "${titleOf(event)}" is locked`, call)
    if (to) {
      if (to.allDay ? to.end < to.start : to.end - to.start < minuteMs) {
        throw new RangeError(`\`${action}\`: an event ends after it starts.`)
      }
      if (sameSpan(entry, to)) return true
      const permission = allowed(event, to)
      if (permission !== true) return refuse(action, titleOf(event), permission.reason, call)
    }
    const changed = model().index.changedOf(entry.occurrence?.series.event.id ?? "")
    if (scope === undefined) {
      if (!isPerson(call)) {
        throw new RangeError(
          `\`${action}\`: "${titleOf(event)}" repeats; pass which dates it reaches: single, following or all.`,
        )
      }
      showAsking(seriesChangeOf(entry, to, SeriesScope.single, changed))
      asked = entry
      const kind = !to ? SeriesAction.remove : action === SeriesAction.resize ? SeriesAction.resize : SeriesAction.move
      store.set({ scope: { action: kind, id: event.id, title: titleOf(event), from: spanOf(entry), span: to } })
      return true
    }
    stopAsking()
    return saveSeries(action, seriesChangeOf(entry, to, scope, changed), call, { from: spanOf(entry), to }, true)
  }

  return {
    say,
    allowed,
    editable,
    changeSeries,
    /** Shows what the scope dialog's choice does while it still asks; `false` when it doesn't ask. */
    showScope(scope: SeriesScope): boolean {
      const question = store.get().scope
      if (!question || asked?.event.id !== question.id) return false
      const changed = model().index.changedOf(asked.occurrence?.series.event.id ?? "")
      showAsking(seriesChangeOf(asked, question.span, scope, changed))
      return true
    },
    /** Answers the scope dialog: the dates it reaches, or `null` to leave the series as it was. */
    answerScope(scope: SeriesScope | null, call: CalendarCall): boolean {
      const question = store.get().scope
      store.set({ scope: null })
      stopAsking()
      if (!question || scope === null) return false
      const entry = asked?.event.id === question.id ? asked : model().index.find(question.id)
      asked = undefined
      if (!entry) return unavailable(question.action, "isn't available: that date is gone", call)
      return changeSeries(question.action, entry, question.span, call, scope)
    },
    change,
    canCreate: () => context.options().onCreate !== undefined || context.options().onCompose !== undefined,
    create(title: string, span: EventSpan, call: CalendarCall): boolean {
      if (!context.options().onCreate)
        return unavailable("create", "isn't available: this calendar adds no events", call)
      if (span.allDay ? span.end < span.start : span.end - span.start < minuteMs) {
        throw new RangeError("`create`: an event ends after it starts.")
      }
      const name = titleOf({ title })
      const permission = allowed(null, span)
      if (permission !== true) return refuse("create", name, permission.reason, call)
      const draft: CalendarDraft = { title, ...timesOf(span) }
      const { accepted, result } = ask("onCreate", draft, call)
      if (!accepted) {
        if (isPerson(call)) say({ text: labels().refused(name, undefined), undo: false })
        return settled(false, "create", call)
      }
      drafts += 1
      const id = `new-${String(drafts)}`
      showWhile(result, id, { id, title, start: draft.start, end: draft.end, locked: true }, name)
      // Spec: an event the app adds has an id only the app knows, so it can't be undone; Ctrl+Z after it would
      // otherwise put back an older change the person no longer sees.
      steps.length = 0
      say({
        text: labels().created(name, model().text.when(span)),
        undo: false,
      })
      return true
    },
    remove(entry: IndexedEvent, call: CalendarCall, scope?: SeriesScope): boolean {
      if (entry.occurrence) return changeSeries("remove", entry, null, call, scope)
      const { event } = entry
      if (!context.options().onRemove) {
        return unavailable("remove", "isn't available: this calendar removes no events", call)
      }
      if (event.locked) return unavailable("remove", `isn't available: "${titleOf(event)}" is locked`, call)
      const { accepted, result } = ask("onRemove", event, call)
      if (!accepted) return settled(false, "remove", call)
      const restores = context.options().onRestore !== undefined
      const step: Step = {
        id: event.id,
        undo: (again) => ask("onRestore", event, again).accepted,
      }
      if (restores) remember(step)
      showWhile(result, event.id, null, titleOf(event), step)
      say({ text: labels().removed(titleOf(event)), undo: restores })
      return true
    },
    canUndo: () => steps.length > 0,
    undo(call: CalendarCall): boolean {
      const step = steps.pop()
      if (!step) return unavailable("undo", "has nothing to undo", call)
      return settled(step.undo(call), "undo", call)
    },
    /** A move or a change of length by key: Escape takes all of them back at once while the event keeps focus. */
    changeByKey(action: string, entry: IndexedEvent, to: EventSpan, call: CalendarCall): boolean {
      if (entry.occurrence) return change(action, entry, to, call)
      const from = series?.id === entry.event.id ? series.from : spanOf(entry)
      const changed = change(action, entry, to, call)
      if (changed) series = { id: entry.event.id, from }
      return changed
    },
    /** Puts back an event moved by keys; `false` when it wasn't. */
    putBack(entry: IndexedEvent, call: CalendarCall): boolean {
      if (series?.id !== entry.event.id) return false
      const { from } = series
      series = undefined
      return change("undo", entry, from, call, { undoable: false })
    },
    endSeries() {
      series = undefined
    },
    dismiss() {
      clearTimeout(timer)
      store.set({ notice: null })
    },
  }
}

type CalendarEditing = ReturnType<typeof createCalendarEditing>

export { createCalendarEditing }
export type { CalendarCall, CalendarEditing }
