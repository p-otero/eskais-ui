"use client"

import type { Viewport } from "@ui-sdk/core"
import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { ZoomPanControls, zoomPanLabels, type ZoomPanLabels, type ZoomSource } from "@/components/ui/zoom-pan-controls"
import {
  WheelMode,
  ZoomPanReason,
  firstLayerStyle,
  movingLayerClassName,
  zoomPan,
  type ZoomPanOptions,
} from "@/components/ui/zoom-pan-primitive"
import { useSteadyHandle } from "@/components/ui/use-steady-handle"
import { cn } from "@/lib/utils"

type ZoomPanProps = Omit<ComponentProps<"div">, "children" | "defaultValue" | "onChange" | "content"> &
  ZoomPanOptions & {
    /** Names the view, like "Floor plan". */
    label: string
    /** The content, laid out at 100% from the top left corner; it moves as one layer. */
    children: ReactNode
    /** Shows the zoom bar. @defaultValue true */
    controls?: boolean
    labels?: Partial<ZoomPanLabels>
  }

const MIN_ZOOM = 0.1
const MAX_ZOOM = 8

/**
 * Pans and zooms what it holds: an image, a diagram, a plan. A drag pans (with a glide after a fling), the wheel or a
 * pinch zooms toward the pointer, and the keyboard and the floating bar do both. Agents zoom, pan and fit.
 */
function ZoomPan({
  label,
  children,
  controls = true,
  labels: labelOverrides,
  viewport,
  defaultViewport,
  onViewportChange,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
  wheel,
  inertia,
  content,
  zoomMessage,
  className,
  ...props
}: ZoomPanProps) {
  const labels = useMemo(() => ({ ...zoomPanLabels, ...labelOverrides }), [labelOverrides])
  const hintId = useId()
  const handle = useSteadyHandle(
    usePrimitive(zoomPan, {
      viewport,
      defaultViewport,
      onViewportChange,
      minZoom,
      maxZoom,
      wheel,
      inertia,
      content,
      zoomMessage,
    }),
  )
  const { instance } = handle
  const source = useMemo<ZoomSource>(
    () => ({ subscribe: instance.subscribe, zoom: () => handle.instance.get().viewport.zoom }),
    [instance, handle],
  )
  const [firstStyle] = useState(() => firstLayerStyle(viewport ?? defaultViewport))
  const layer = usePart(
    handle,
    "content",
    {},
    { style: firstStyle, className: cn("absolute top-0 left-0 w-max origin-top-left", movingLayerClassName), children },
  )
  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      "aria-roledescription": labels.roleDescription,
      "aria-describedby": hintId,
      className: cn(
        "relative isolate min-h-0 cursor-grab touch-none overflow-clip rounded-surface border border-border bg-card outline-none select-none focus-visible:ring-2 focus-visible:ring-ring data-panning:cursor-grabbing",
        className,
      ),
      children: (
        <>
          {layer}
          <span id={hintId} hidden>
            {labels.hint}
          </span>
          {controls && (
            <ZoomPanControls zoomPan={handle.api} source={source} minZoom={minZoom} maxZoom={maxZoom} labels={labels} />
          )}
        </>
      ),
    },
  )
}

export { WheelMode, ZoomPan, ZoomPanReason, zoomPanLabels }
export type { Viewport, ZoomPanLabels, ZoomPanProps }
