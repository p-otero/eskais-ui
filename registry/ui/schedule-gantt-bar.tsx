import { createTooltipController } from "@ui-sdk/react/tooltip"
import { usePart, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { LockIcon } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"

import { isPlainDay } from "@/components/ui/day-schedule-time"
import { GanttTitleSide, formatDays, type GanttBar, type GanttTask } from "@/components/ui/schedule-gantt-model"
import type { scheduleGantt } from "@/components/ui/schedule-gantt-primitive"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { isElementOf, isRecord } from "@/lib/narrow"
import type { Tone } from "@/lib/tone"
import { cn, cssVars } from "@/lib/utils"

const createGanttTooltip = () => createTooltipController<GanttTask>()
type GanttTooltipController = ReturnType<typeof createGanttTooltip>

type GanttBarContext = {
  handle: PrimitiveHandle<typeof scheduleGantt>
  names: ReadonlyMap<string, string>
  /** A day's width, in rem. */
  dayWidth: number
  editable: boolean
  hintId: string
  tooltip: GanttTooltipController
  renderTask?: (task: GanttTask) => ReactNode
}

const toneClassName: Record<Tone, string> = {
  neutral: "border-neutral-border bg-neutral-soft text-neutral-soft-foreground",
  info: "border-info-border bg-info-soft text-info-soft-foreground",
  success: "border-success-border bg-success-soft text-success-soft-foreground",
  warning: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  destructive: "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
  violet: "border-violet-border bg-violet-soft text-violet-soft-foreground",
}

const titleClassName: Record<GanttTitleSide, string> = {
  inside: "sticky start-[calc(var(--gantt-resource)+var(--chip-padding-x))]",
  after: "absolute start-full ms-inline max-w-(--bar-room) text-foreground",
  before: "absolute end-full me-inline max-w-(--bar-room) text-foreground",
}

const handleClassName =
  "absolute inset-y-0 w-2 max-w-1/4 cursor-ew-resize opacity-0 group-hover/bar:bg-current/20 group-hover/bar:opacity-100"

const NARROWEST_WITH_LOCK_REM = 1.75

const barData = ({ task, cut }: GanttBar) => ({ "data-task": task.id, "data-cut": cut ? "" : undefined })

type BarProps = Omit<ComponentProps<"div">, "children"> & { bar: GanttBar; context: GanttBarContext }

function Bar({ bar, context, ...trigger }: BarProps) {
  const { task } = bar
  const movable = context.editable && !task.locked
  const span = bar.to - bar.from
  const startInset = bar.clippedStart ? 0 : 2
  const endInset = bar.clippedEnd ? 0 : 1
  return usePart(
    context.handle,
    "bar",
    { value: task.id, locked: task.locked === true },
    {
      ...trigger,
      ...barData(bar),
      "aria-label": context.names.get(task.id) ?? task.title,
      "aria-describedby": movable ? context.hintId : undefined,
      style: cssVars({
        "--bar-start": `calc(var(--gantt-day) * ${String(bar.from)} + ${String(startInset)}px)`,
        "--bar-width": `calc(var(--gantt-day) * ${String(span)} - ${String(startInset + endInset)}px)`,
        "--bar-top": `calc(var(--gantt-lane) * ${String(bar.lane)} + var(--gantt-inset))`,
        "--bar-room": `calc(var(--gantt-day) * ${String(bar.room)} - var(--gap-items))`,
      }),
      className: cn(
        "group/bar touch-target absolute! start-(--bar-start) top-(--bar-top) flex h-control-sm w-(--bar-width) min-w-0 items-center gap-inline rounded-control border px-inset-chip text-body-sm font-medium outline-none select-none transition-shadow duration-micro ease-standard focus-visible:item-highlight data-dragging:z-10 data-dragging:shadow-floating data-selected:ring-2 data-selected:ring-ring",
        toneClassName[task.tone ?? "info"],
        movable ? "cursor-grab data-dragging:cursor-grabbing" : "cursor-default",
        bar.clippedStart && "rounded-s-none border-s-0",
        bar.clippedEnd && "rounded-e-none border-e-0",
        bar.title !== GanttTitleSide.inside && "justify-center px-0",
      ),
      children: (
        <>
          {movable && !bar.clippedStart && (
            <span
              aria-hidden="true"
              data-gantt-handle="start"
              className={cn(handleClassName, "start-0 rounded-s-control")}
            />
          )}
          {task.locked && span * context.dayWidth >= NARROWEST_WITH_LOCK_REM && (
            <LockIcon className="size-3 shrink-0" />
          )}
          <span className={cn("min-w-0 truncate", titleClassName[bar.title])}>
            {context.renderTask ? context.renderTask(task) : task.title}
          </span>
          {movable && !bar.clippedEnd && (
            <span
              aria-hidden="true"
              data-gantt-handle="end"
              className={cn(handleClassName, "end-0 rounded-e-control")}
            />
          )}
        </>
      ),
    },
  )
}

function ScheduleGanttBar({ bar, context }: { bar: GanttBar; context: GanttBarContext }) {
  return <TooltipTrigger controller={context.tooltip} payload={bar.task} render={<Bar bar={bar} context={context} />} />
}

const isTask = (payload: unknown): payload is GanttTask =>
  isRecord(payload) && typeof payload.title === "string" && isPlainDay(payload.start) && isPlainDay(payload.end)

type ScheduleGanttTooltipProps = {
  controller: GanttTooltipController
  /** The tasks as the chart shows them, so the days follow a bar while it's dragged and after it moves. */
  tasks: readonly GanttTask[]
  locale?: string
}

/** One tooltip for every bar: its whole title and its days, on hover, and on focus when the bar cuts the title. */
function ScheduleGanttTooltip({ controller, tasks, locale }: ScheduleGanttTooltipProps) {
  return (
    <Tooltip
      controller={controller}
      onOpenChange={(open, details) => {
        const bar = details.event?.target
        if (!open || details.reason !== "trigger-focus" || !isElementOf(bar, "HTMLElement")) return
        if (bar.dataset.cut === undefined) details.cancel()
      }}
    >
      <TooltipContent data-agent-hidden="">
        {({ payload }) => {
          const task = isTask(payload) ? (tasks.find(({ id }) => id === payload.id) ?? payload) : undefined
          return (
            task && (
              <span className="flex flex-col">
                <span className="font-medium">{task.title}</span>
                <span className="tabular-nums opacity-80">{formatDays(task.start, task.end, locale)}</span>
              </span>
            )
          )
        }}
      </TooltipContent>
    </Tooltip>
  )
}

export { ScheduleGanttBar, ScheduleGanttTooltip, createGanttTooltip }
export type { GanttBarContext }
