import {
  createChange,
  createRovingFocus,
  definePrimitive,
  dispatch,
  selects,
  type ChangeDetails,
  type RovingFocusMoveContext,
} from "@ui-sdk/core"

import { addDays, daysBetween, isPlainDay, type PlainDay } from "@/components/ui/day-schedule-time"
import {
  GanttZoom,
  daysOf,
  layoutGantt,
  shifted,
  type GanttChange,
  type GanttLayout,
  type GanttResource,
  type GanttTask,
} from "@/components/ui/schedule-gantt-model"
import { DragMode, startGanttDrag, type GanttDrag } from "@/components/ui/schedule-gantt-drag"
import { settled, unavailable, type ActionCall } from "@/lib/action-refusal"
import { isElementOf, stringOf } from "@/lib/narrow"

/**
 * Why a task moved, a bar was selected or the zoom changed: a drag ended, a key moved or resized it, a press, or a
 * call. "drag-end" and "move-key" aren't in UI SDK's shared vocabulary.
 */
const GanttReason = {
  drag: "drag-end",
  key: "move-key",
  itemPress: "item-press",
  imperative: "imperative",
} as const
type GanttReason = (typeof GanttReason)[keyof typeof GanttReason]

type GanttTaskChange = GanttChange & { task: GanttTask }

type ScheduleGanttOptions = {
  resources?: readonly GanttResource[]
  tasks?: readonly GanttTask[]
  /** The first day shown, and how many. */
  first?: PlainDay
  days?: number
  weekStart?: number
  /** Moves and resizes; without it the chart is read-only. `details.cancel()` refuses one. */
  onTaskChange?: (change: GanttTaskChange, details: ChangeDetails<GanttReason>) => void
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: (task: string | null, details: ChangeDetails<GanttReason>) => void
  zoom?: GanttZoom
  defaultZoom?: GanttZoom
  onZoomChange?: (zoom: GanttZoom, details: ChangeDetails<GanttReason>) => void
  /** Enter on a bar, or a double press. */
  onOpen?: (task: GanttTask, details: { event?: Event | undefined }) => void
  /** Each bar's name, as people and agents read it. */
  taskLabel?: (task: GanttTask) => string
}

type BarProps = { value: string; locked: boolean }

const fold = (text: string) => text.trim().toLocaleLowerCase()
const isZoom = (value: unknown): value is GanttZoom => value === GanttZoom.day || value === GanttZoom.week
function dayArg(action: string, value: unknown) {
  if (!isPlainDay(value)) throw new RangeError(`\`${action}\` takes a day like 2026-12-10, not "${stringOf(value)}".`)
  return value
}

const emptyLayout: GanttLayout = { first: "1970-01-01", days: 0, rows: [], columns: [] }

/**
 * A multi-day schedule as an APG grid: a row per resource, a bar per task, one tab stop. Arrows move between bars,
 * Alt with arrows moves a bar by a day (a week when zoomed out) or to the next resource, Shift with Left or Right
 * changes its end, Enter opens it; a drag moves it or, from an edge, resizes it. Agents move, resize and select tasks
 * and change the zoom.
 */
const scheduleGantt = definePrimitive({
  name: "schedule-gantt",
  options: {
    resources: "value",
    tasks: "value",
    first: "string",
    days: "number",
    weekStart: "number",
    onTaskChange: "callback",
    selected: "value",
    defaultSelected: "value",
    onSelectedChange: "callback",
    zoom: "string",
    defaultZoom: "string",
    onZoomChange: "callback",
    onOpen: "callback",
    taskLabel: "callback",
  },
  state: (options: ScheduleGanttOptions) => ({
    active: null as string | null,
    selected: (options.selected === undefined ? options.defaultSelected : options.selected) ?? null,
    zoom: options.zoom ?? options.defaultZoom ?? GanttZoom.day,
    drag: null as GanttDrag | null,
    dragging: null as string | null,
  }),
  sync: (options) => ({
    ...(options.selected === undefined ? {} : { selected: options.selected }),
    ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
  }),
  controlled: ["selected", "zoom"],
  api: (context) => {
    const change = createChange(context)
    let cached: { key: readonly unknown[]; layout: GanttLayout } | undefined
    const layout = () => {
      const { resources = [], tasks: list = [], first, days = 0, weekStart } = context.options()
      if (first === undefined) return emptyLayout
      const key = [resources, list, first, days, weekStart, context.store.get().zoom]
      if (cached?.key.every((part, at) => part === key[at])) return cached.layout
      const next = layoutGantt({ resources, tasks: list, first, days, zoom: context.store.get().zoom, weekStart })
      cached = { key, layout: next }
      return next
    }
    const tasks = () => context.options().tasks ?? []
    const step = () => (context.store.get().zoom === GanttZoom.week ? 7 : 1)
    const labelOf = (task: GanttTask) => context.options().taskLabel?.(task) ?? task.title

    const taskAt = (id: string) => tasks().find((task) => task.id === id)
    const findTask = (action: string, wanted: unknown): GanttTask => {
      const name = stringOf(wanted)
      const byId = taskAt(name)
      if (byId) return byId
      const byTitle = tasks().filter((task) => fold(task.title) === fold(name))
      if (byTitle.length === 1 && byTitle[0]) return byTitle[0]
      const known = tasks()
        .map((task) => `${task.title} (${task.id})`)
        .join(", ")
      throw new RangeError(
        byTitle.length > 1
          ? `\`${action}\`: "${name}" names ${String(byTitle.length)} tasks; pass its id: ${known}.`
          : `\`${action}\` found no task "${name}". Tasks: ${known || "none"}.`,
      )
    }
    const findResource = (action: string, wanted: unknown) => {
      const name = fold(stringOf(wanted))
      const row = layout().rows.find((entry) => fold(entry.resource.id) === name || fold(entry.resource.label) === name)
      if (row) return row.resource.id
      const known = layout()
        .rows.map((entry) => entry.resource.label)
        .join(", ")
      throw new RangeError(`\`${action}\` found no resource "${stringOf(wanted)}". Resources: ${known}.`)
    }
    const commit = (action: string, task: GanttTask, next: GanttChange, call: ActionCall & { reason: GanttReason }) => {
      if (!context.options().onTaskChange)
        return unavailable(action, "isn't available: this schedule is read-only", call)
      if (task.locked) return unavailable(action, `isn't available: "${task.title}" is locked`, call)
      if (next.end < next.start) throw new RangeError(`\`${action}\`: a task ends on or after the day it starts.`)
      if (next.start === task.start && next.end === task.end && next.resource === task.resource) return true
      return settled(!dispatch(context, "onTaskChange", { task, ...next }, call), action, call)
    }

    const select = (id: string | null, call: ActionCall & { reason: GanttReason }) => {
      if (context.store.get().selected === id) return true
      return settled(change("selected", id, call), "select", call)
    }

    const rowIndexOf = (id: string) => layout().rows.findIndex((row) => row.bars.some((bar) => bar.task.id === id))

    const move = (event: KeyboardEvent, { from, rtl }: RovingFocusMoveContext) => {
      if (event.altKey || event.shiftKey) return undefined
      const { rows } = layout()
      const at = rowIndexOf(from.key)
      const row = rows[at]
      if (!row) return undefined
      const order = row.bars.toSorted((a, b) => a.from - b.from || a.lane - b.lane)
      const index = order.findIndex((bar) => bar.task.id === from.key)
      const current = order[index]
      const mod = event.ctrlKey || event.metaKey
      const all = rows.flatMap((entry) => entry.bars)
      if (event.key === "Home") return (mod ? all[0] : order[0])?.task.id
      if (event.key === "End") return (mod ? all.at(-1) : order.at(-1))?.task.id
      if (mod) return undefined
      const forward = rtl ? "ArrowLeft" : "ArrowRight"
      const backward = rtl ? "ArrowRight" : "ArrowLeft"
      if (event.key === forward) return order[index + 1]?.task.id
      if (event.key === backward) return order[index - 1]?.task.id
      const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
      if (direction === 0 || !current) return undefined
      for (let next = at + direction; next >= 0 && next < rows.length; next += direction) {
        const bars = rows[next]?.bars ?? []
        if (bars.length === 0) continue
        const nearest = bars.reduce((best, bar) =>
          Math.abs(bar.from - current.from) < Math.abs(best.from - current.from) ? bar : best,
        )
        return nearest.task.id
      }
      return undefined
    }
    const roving = createRovingFocus(context, {
      slot: "bar",
      key: "active",
      move,
      preferred: (item) => item.key === context.store.get().selected,
      claims: (state, item) => state.selected === null || item.key === state.selected,
    })

    const open = (task: GanttTask, event?: Event) => {
      const { onOpen } = context.options()
      if (!onOpen) return select(task.id, { reason: GanttReason.itemPress, event })
      onOpen(task, { event })
      return true
    }

    const keyMove = (event: KeyboardEvent, task: GanttTask) => {
      const call = { reason: GanttReason.key, event }
      const rtl = isElementOf(event.target, "HTMLElement") && getComputedStyle(event.target).direction === "rtl"
      const sign = (event.key === "ArrowRight") !== rtl ? 1 : -1
      if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        return commit("move", task, shifted(task, sign * step()), call)
      }
      if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        const { rows } = layout()
        const at = rows.findIndex((row) => row.resource.id === task.resource)
        const target = rows[at + (event.key === "ArrowDown" ? 1 : -1)]
        if (!target) return unavailable("move", "has no resource to move to that way", call)
        return commit("move", task, shifted(task, 0, target.resource.id), call)
      }
      if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const end = addDays(task.end, sign * step())
        if (end < task.start) return unavailable("resize", "can't make a task shorter than a day", call)
        return commit("resize", task, { start: task.start, end, resource: task.resource }, call)
      }
      return undefined
    }

    return {
      roving,
      bindBar(el: HTMLElement, id: string) {
        const onDown = (event: PointerEvent) => {
          const task = taskAt(id)
          if (!task || task.locked || !context.options().onTaskChange) return
          startGanttDrag(el, task, event, {
            days: () => layout().days,
            current: () => context.store.get().drag,
            preview: (next) => {
              context.store.set({ drag: next, dragging: next?.id ?? null })
            },
            commit: (mode, next, up) => {
              commit(mode === DragMode.move ? "move" : "resize", task, next, { reason: GanttReason.drag, event: up })
            },
          })
        }
        const onDouble = (event: MouseEvent) => {
          const task = taskAt(id)
          if (task && context.options().onOpen) open(task, event)
        }
        el.addEventListener("pointerdown", onDown)
        el.addEventListener("dblclick", onDouble)
        return () => {
          el.removeEventListener("pointerdown", onDown)
          el.removeEventListener("dblclick", onDouble)
        }
      },
      keydown(event: KeyboardEvent, el: HTMLElement, id: string) {
        if (event.defaultPrevented || event.target !== el) return
        const task = taskAt(id)
        if (!task) return
        if (event.key === "Escape" && context.store.get().drag) {
          context.store.set({ drag: null, dragging: null })
          event.preventDefault()
          return
        }
        if (keyMove(event, task) !== undefined) {
          event.preventDefault()
          return
        }
        if (roving.keydown(event, el)) {
          event.preventDefault()
          return
        }
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === "Enter") {
          event.preventDefault()
          open(task, event)
        } else if (event.key === " ") {
          event.preventDefault()
          select(task.id, { reason: GanttReason.itemPress, event })
        }
      },
      press(id: string, event?: Event) {
        return select(id, { reason: GanttReason.itemPress, event })
      },
      /** Moves a task (its id or title) to start on `start`, keeping its length, and to another resource if named. */
      move(task: unknown, start: unknown, resource?: unknown) {
        const found = findTask("move", task)
        const day = dayArg("move", start)
        const target = resource === undefined ? found.resource : findResource("move", resource)
        const call = { reason: GanttReason.imperative }
        return commit("move", found, shifted(found, daysBetween(found.start, day), target), call)
      },
      /** Sets a task's last day, and its first if given. */
      resize(task: unknown, end: unknown, start?: unknown) {
        const found = findTask("resize", task)
        const last = dayArg("resize", end)
        const first = start === undefined ? found.start : dayArg("resize", start)
        const call = { reason: GanttReason.imperative }
        if (last < first) return unavailable("resize", `needs ${last} on or after ${first}`, call)
        return commit("resize", found, { start: first, end: last, resource: found.resource }, call)
      },
      select(task: unknown) {
        return select(findTask("select", task).id, { reason: GanttReason.imperative })
      },
      /** Shows a column per `day` or per `week`. */
      setZoom(zoom: unknown, event?: Event) {
        if (!isZoom(zoom)) throw new RangeError(`\`setZoom\` takes "day" or "week", not "${stringOf(zoom)}".`)
        const call = { reason: event ? GanttReason.itemPress : GanttReason.imperative, event }
        if (context.store.get().zoom === zoom) return true
        return settled(change("zoom", zoom, call), "setZoom", call)
      },
      items: () => tasks().map((task) => ({ value: task.id, label: `${labelOf(task)}, ${String(daysOf(task))}d` })),
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group" }),
    grid: slot({ role: "grid", keys: { none: "its bars move focus" } }),
    row: slot<{ value: string }>({ props: { value: "string" }, role: "row" }),
    rowHeader: slot<{ value: string }>({ props: { value: "string" }, role: "rowheader" }),
    bar: slot<BarProps>({
      props: { value: "string", locked: "boolean" },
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
        "alt+ArrowLeft",
        "alt+ArrowRight",
        "alt+ArrowUp",
        "alt+ArrowDown",
        "shift+ArrowLeft",
        "shift+ArrowRight",
        "Enter",
        " ",
        "Escape",
      ],
      // Perf: a move re-renders only the bar losing the stop and the one taking it, and the one being dragged.
      selects: selects({
        active: ({ key }) => [key, null],
        selected: ({ key }) => [key, null],
        dragging: ({ key }) => [key, null],
      }),
      attrs: (state, part) => {
        const selected = state.selected === part.key
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-selected": String(selected),
          "aria-readonly": part.props.locked ? "true" : undefined,
          "data-selected": selected ? "" : undefined,
          "data-locked": part.props.locked ? "" : undefined,
          "data-active": state.active === part.key ? "" : undefined,
          "data-dragging": state.dragging === part.key ? "" : undefined,
        }
      },
      press: ({ key, api }, event) => {
        api.press(key, event)
      },
      on: {
        keydown: (event, { el, api, key }) => {
          if (el) api.keydown(event, el, key)
        },
      },
      bind: (el, part) => {
        const release = part.api.roving.bind(el, part)
        const unbind = part.api.bindBar(el, part.key)
        return () => {
          release()
          unbind()
        }
      },
    }),
  }),
  agent: { actions: ["move", "resize", "select", "setZoom"], items: (api) => api.items() },
})

export { GanttReason, scheduleGantt }
export type { GanttTaskChange, ScheduleGanttOptions }
