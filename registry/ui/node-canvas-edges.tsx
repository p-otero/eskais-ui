import { usePart } from "@ui-sdk/react/primitive"
import { memo } from "react"

import type { CanvasHandle } from "@/components/ui/node-canvas-node"
import type { NodeCanvasState } from "@/components/ui/node-canvas-state"
import { useStateOf } from "@/components/ui/use-node-canvas-view"

const edgeOf = (state: NodeCanvasState) => state.edge

/** An edge in view, ready to draw: its path and, when it has a label, where the label sits. */
type DrawnEdge = { id: string; d: string; label: string | undefined; x: number; y: number }

// oxlint-disable-next-line shadcn/no-arbitrary-values -- an invisible 14px stroke gives a thin edge a press target
const hitClassName = "cursor-pointer fill-none stroke-transparent stroke-[14px] [pointer-events:stroke]"
const lineClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- a 1.5px line sits between the 1px node border and the 2px selected edge; only the stroke colour eases
  "pointer-events-none fill-none stroke-input-strong stroke-[1.5px] transition-[stroke] duration-micro ease-standard group-hover/edge:stroke-muted-foreground group-data-selected/edge:stroke-primary group-data-selected/edge:stroke-2"
// oxlint-disable-next-line shadcn/no-arbitrary-values -- a dashed line tells a connection being drawn from a made one
const draftClassName = "pointer-events-none fill-none stroke-primary stroke-2 [stroke-dasharray:6_4]"

const EdgePath = memo(function EdgePath({ id, d, selected }: { id: string; d: string; selected: boolean }) {
  return (
    <g data-slot="node-canvas-edge" data-id={id} data-selected={selected ? "" : undefined} className="group/edge">
      <path d={d} data-edge-hit={id} className={hitClassName} />
      <path d={d} className={lineClassName} />
    </g>
  )
})

const EdgeLabel = memo(function EdgeLabel({
  id,
  label,
  x,
  y,
  selected,
}: {
  id: string
  label: string
  x: number
  y: number
  selected: boolean
}) {
  return (
    <span
      data-slot="node-canvas-edge-label"
      data-id={id}
      data-selected={selected ? "" : undefined}
      style={{ transform: `translate(${String(x)}px, ${String(y)}px) translate(-50%, -50%)` }}
      className="absolute top-0 left-0 rounded-full border border-border bg-card px-inset-chip py-inset-chip text-caption whitespace-nowrap text-muted-foreground shadow-control data-selected:border-primary data-selected:text-foreground"
    >
      {label}
    </span>
  )
})

/**
 * Every edge in view in one SVG layer under the nodes, a wider invisible stroke for each so a press finds it, the
 * labels as HTML chips above them, and the line a connection in progress draws.
 */
const EdgeLayer = memo(function EdgeLayer({ handle, edges }: { handle: CanvasHandle; edges: readonly DrawnEdge[] }) {
  const selected = useStateOf(handle, edgeOf)
  return usePart(
    handle,
    "edges",
    {},
    {
      className: "pointer-events-none absolute top-0 left-0 size-0 overflow-visible",
      children: (
        <>
          {/* oxlint-disable-next-line eskais/no-inline-icons -- the edges are the canvas's drawing, not an icon */}
          <svg width="1" height="1" className="absolute top-0 left-0 overflow-visible">
            {edges.map((edge) => (
              <EdgePath key={edge.id} id={edge.id} d={edge.d} selected={edge.id === selected} />
            ))}
            <path data-slot="node-canvas-draft" d="" className={draftClassName} />
          </svg>
          {edges.map(
            (edge) =>
              edge.label !== undefined && (
                <EdgeLabel
                  key={edge.id}
                  id={edge.id}
                  label={edge.label}
                  x={edge.x}
                  y={edge.y}
                  selected={edge.id === selected}
                />
              ),
          )}
        </>
      ),
    },
  )
})

export { EdgeLayer }
export type { DrawnEdge }
