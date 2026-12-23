"use client"

import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar"
import { MaximizeIcon, ZoomInIcon, ZoomOutIcon, type LucideIcon } from "lucide-react"
import { memo, useMemo, useSyncExternalStore, type ReactNode } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { ControlTooltip } from "@/components/ui/tooltip"
import type { ZoomPan } from "@/components/ui/zoom-pan-behavior"
import { cn } from "@/lib/utils"

/** The words of a zoomable view, for people and screen readers; pass your own to translate them. */
type ZoomPanLabels = {
  zoomIn: string
  zoomOut: string
  fit: string
  /** The button that shows the zoom and resets it to 100%. */
  reset: (percent: number) => string
  zoom: (percent: number) => string
  controls: string
  roleDescription: string
  hint: string
}

const zoomPanLabels: ZoomPanLabels = {
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fit: "Fit to view",
  reset: (percent) => `Zoom ${String(percent)}%, reset to 100%`,
  zoom: (percent) => `${String(percent)}%`,
  controls: "View",
  roleDescription: "zoomable view",
  hint: "Drag or use the arrow keys to pan. Scroll, pinch, or press plus and minus to zoom; 0 resets and Shift+1 fits.",
}

const controlButton = cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-control-sm")
// Spec: a phone pinches to zoom, so its narrow bar keeps the zoom reset and fit and drops the steps.
const stepButton = cn(controlButton, "narrow:hidden")

/** Where the controls read the zoom: the view's store, which changes without rendering the component. */
type ZoomSource = { subscribe: (listener: () => void) => () => void; zoom: () => number }

type ZoomPanControlsProps = {
  zoomPan: ZoomPan
  source: ZoomSource
  minZoom: number
  maxZoom: number
  labels: ZoomPanLabels
  /** More buttons after the zoom, like undo and redo, each a `ToolbarButton`. */
  children?: ReactNode
  className?: string
}

type Run = (event: Event) => unknown

/** A button of the bar that renders again only when its label or whether it's disabled changes, not on every zoom. */
const IconAction = memo(function IconAction({
  label,
  icon: Icon,
  run,
  disabled = false,
  className = controlButton,
  confirm,
}: {
  label: string
  icon: LucideIcon
  run: Run
  disabled?: boolean
  className?: string
  /** What a person approving an agent's press reads, for a button that removes something. */
  confirm?: string
}) {
  return (
    <ControlTooltip label={label}>
      <ToolbarButton
        aria-label={label}
        disabled={disabled}
        focusableWhenDisabled
        data-agent-confirm={confirm}
        onClick={(event) => {
          run(event.nativeEvent)
        }}
        className={className}
      >
        <Icon />
      </ToolbarButton>
    </ControlTooltip>
  )
})

// Perf: the zoom's words are the only part of the bar that renders again on a zoom step; the button stays.
const ZoomText = memo(function ZoomText({ source, labels }: { source: ZoomSource; labels: ZoomPanLabels }) {
  const read = () => Math.round(source.zoom() * 100)
  const percent = useSyncExternalStore(source.subscribe, read, read)
  return (
    <>
      <span aria-hidden="true">{labels.zoom(percent)}</span>
      <span className="sr-only">{labels.reset(percent)}</span>
    </>
  )
})

const ZoomReadout = memo(function ZoomReadout({
  source,
  labels,
  reset,
}: {
  source: ZoomSource
  labels: ZoomPanLabels
  reset: Run
}) {
  return (
    <ToolbarButton
      onClick={(event) => {
        reset(event.nativeEvent)
      }}
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-w-14 px-inline text-body-sm tabular-nums")}
    >
      <ZoomText source={source} labels={labels} />
    </ToolbarButton>
  )
})

const ZoomLimit = { none: "none", min: "min", max: "max" } as const
type ZoomLimit = (typeof ZoomLimit)[keyof typeof ZoomLimit]

/**
 * The view's floating bar: zoom out, the zoom (a press resets it to 100%), zoom in and fit. Only the zoom's text
 * renders again on a zoom step, and nothing while a pan moves the view.
 */
function ZoomPanControls({ zoomPan, source, minZoom, maxZoom, labels, children, className }: ZoomPanControlsProps) {
  const readLimit = (): ZoomLimit => {
    const percent = Math.round(source.zoom() * 100)
    if (percent <= Math.round(minZoom * 100)) return ZoomLimit.min
    return percent >= Math.round(maxZoom * 100) ? ZoomLimit.max : ZoomLimit.none
  }
  const limit = useSyncExternalStore(source.subscribe, readLimit, readLimit)
  const runs = useMemo(
    () => ({
      zoomOut: (event: Event) => zoomPan.zoomOut(event),
      zoomIn: (event: Event) => zoomPan.zoomIn(event),
      fit: (event: Event) => zoomPan.fit(event),
      reset: (event: Event) => zoomPan.reset(event),
    }),
    [zoomPan],
  )
  return (
    <Toolbar
      aria-label={labels.controls}
      render={(part) => <div {...part} data-slot="zoom-pan-controls" />}
      data-zoom-pan-ignore=""
      className={cn(
        "absolute end-floating bottom-floating z-sticky flex items-center gap-px surface-floating p-control-inset",
        className,
      )}
    >
      <IconAction
        label={labels.zoomOut}
        icon={ZoomOutIcon}
        run={runs.zoomOut}
        disabled={limit === ZoomLimit.min}
        className={stepButton}
      />
      <ZoomReadout source={source} labels={labels} reset={runs.reset} />
      <IconAction
        label={labels.zoomIn}
        icon={ZoomInIcon}
        run={runs.zoomIn}
        disabled={limit === ZoomLimit.max}
        className={stepButton}
      />
      <IconAction label={labels.fit} icon={MaximizeIcon} run={runs.fit} />
      {children && (
        <>
          <ToolbarSeparator className="mx-inline h-5 w-px shrink-0 self-center bg-border" />
          {children}
        </>
      )}
    </Toolbar>
  )
}

export { IconAction as ZoomPanAction, ZoomPanControls, zoomPanLabels }
export type { ZoomPanControlsProps, ZoomPanLabels, ZoomSource }
