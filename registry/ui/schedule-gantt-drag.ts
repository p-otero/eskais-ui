import { addDays } from "@/components/ui/day-schedule-time"
import { shifted, type GanttChange, type GanttTask } from "@/components/ui/schedule-gantt-model"
import { isElementOf } from "@/lib/narrow"

/** A bar while it's dragged: where it would land. */
type GanttDrag = GanttChange & { id: string }

/** What a drag does: moves the bar, or moves its first or last day. */
const DragMode = { move: "move", start: "start", end: "end" } as const
type DragMode = (typeof DragMode)[keyof typeof DragMode]

type DragHost = {
  /** How many days the track shows, to turn pixels into days. */
  days: () => number
  current: () => GanttDrag | null
  preview: (drag: GanttDrag | null) => void
  commit: (mode: DragMode, next: GanttChange, event: PointerEvent) => void
}

const DRAG_THRESHOLD_PX = 3

function dragModeOf(target: EventTarget | null): DragMode {
  const handle = isElementOf(target, "HTMLElement") ? target.closest<HTMLElement>("[data-gantt-handle]") : null
  const mode = handle?.dataset.ganttHandle
  return mode === DragMode.start || mode === DragMode.end ? mode : DragMode.move
}

function previewOf(el: HTMLElement, task: GanttTask, mode: DragMode, days: number, event: PointerEvent): GanttDrag {
  if (mode === DragMode.end) {
    const end = addDays(task.end, days)
    return { id: task.id, start: task.start, end: end < task.start ? task.start : end, resource: task.resource }
  }
  if (mode === DragMode.start) {
    const start = addDays(task.start, days)
    return { id: task.id, start: start > task.end ? task.end : start, end: task.end, resource: task.resource }
  }
  const over = el.ownerDocument.elementFromPoint(event.clientX, event.clientY)
  const row = isElementOf(over, "HTMLElement") ? over.closest<HTMLElement>("[data-resource]") : null
  return { id: task.id, ...shifted(task, days, row?.dataset.resource ?? task.resource) }
}

/**
 * Follows a pointer from a press on a bar: whole days along the track (and the row under the pointer, for a move),
 * shown through `preview` and committed on release. A release without movement leaves the press to select.
 */
function startGanttDrag(el: HTMLElement, task: GanttTask, down: PointerEvent, host: DragHost) {
  const track = el.closest<HTMLElement>("[data-slot=schedule-gantt-track]")
  const dayWidth = track ? track.getBoundingClientRect().width / Math.max(1, host.days()) : 0
  if (dayWidth <= 0 || down.button !== 0) return
  const mode = dragModeOf(down.target)
  const rtl = getComputedStyle(el).direction === "rtl"
  const originX = down.clientX
  let moved = false
  el.setPointerCapture(down.pointerId)
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== down.pointerId) return
    if (!moved && Math.abs(event.clientX - originX) < DRAG_THRESHOLD_PX) return
    moved = true
    const days = Math.round(((event.clientX - originX) / dayWidth) * (rtl ? -1 : 1))
    const next = previewOf(el, task, mode, days, event)
    const last = host.current()
    if (last?.start !== next.start || last.end !== next.end || last.resource !== next.resource) host.preview(next)
  }
  const finish = (event: PointerEvent, cancel: boolean) => {
    if (event.pointerId !== down.pointerId) return
    el.removeEventListener("pointermove", onMove)
    el.removeEventListener("pointerup", onUp)
    el.removeEventListener("pointercancel", onCancel)
    const last = host.current()
    host.preview(null)
    if (cancel || !moved || !last) return
    host.commit(mode, { start: last.start, end: last.end, resource: last.resource }, event)
  }
  const onUp = (event: PointerEvent) => {
    finish(event, false)
  }
  const onCancel = (event: PointerEvent) => {
    finish(event, true)
  }
  el.addEventListener("pointermove", onMove)
  el.addEventListener("pointerup", onUp)
  el.addEventListener("pointercancel", onCancel)
}

export { DragMode, startGanttDrag }
export type { GanttDrag }
