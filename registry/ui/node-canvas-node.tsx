import { usePart, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { memo, type ReactNode } from "react"

import { PortSide, inputsOf, outputsOf, portKey, portShare, type CanvasNode } from "@/components/ui/node-canvas-model"
import type { nodeCanvas } from "@/components/ui/node-canvas-primitive"
import { cn } from "@/lib/utils"

type CanvasHandle = PrimitiveHandle<typeof nodeCanvas>

/** What a node shows inside its card; return your own content to replace the label and description. */
type RenderNode<Data = unknown> = (node: CanvasNode<Data>) => ReactNode

type NodeViewProps = {
  handle: CanvasHandle
  node: CanvasNode
  /** Takes the tab stop while no node has had focus. */
  first: boolean
  position: number
  count: number
  connections: string
  roleDescription: string
  renderNode: RenderNode | undefined
}

const sideClassName: Record<PortSide, string> = {
  [PortSide.input]: "left-0 -translate-x-1/2",
  [PortSide.output]: "left-full -translate-x-1/2",
}

function Port({
  handle,
  id,
  side,
  name,
  at,
  count,
}: {
  handle: CanvasHandle
  id: string
  side: PortSide
  name: string
  at: number
  count: number
}) {
  const props = {
    "data-side": side,
    style: { top: portShare(count, at) },
    className: cn(
      "touch-target absolute! z-10 size-3 -translate-y-1/2 rounded-full border-2 border-input-strong bg-card",
      "cursor-crosshair hover:border-primary in-data-readonly:cursor-default",
      "data-[connect=candidate]:border-primary data-[connect=source]:border-primary data-[connect=source]:bg-primary",
      "data-[connect=target]:scale-150 data-[connect=target]:border-primary data-[connect=target]:bg-primary",
      sideClassName[side],
    ),
  }
  return usePart(handle, "port", { value: portKey(id, side, name) }, props)
}

// Perf: a node that only moved keeps its ports and its words, so a drop renders its card and nothing inside it.
const Ports = memo(function Ports({
  handle,
  id,
  side,
  names,
}: {
  handle: CanvasHandle
  id: string
  side: PortSide
  names: readonly string[]
}) {
  return names.map((name, at) => (
    <Port key={name} handle={handle} id={id} side={side} name={name} at={at} count={names.length} />
  ))
})

const DefaultBody = memo(function DefaultBody({ label, description }: { label: string; description?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-body-sm font-medium text-foreground">{label}</span>
      {description && <span className="truncate text-caption text-muted-foreground">{description}</span>}
    </span>
  )
})

/**
 * One node: a card at its place on the canvas, with its ports on its edges. It renders again only when its own data,
 * its connections or whether it holds the tab stop change; selection and focus restyle it through attributes.
 */
const NodeView = memo(function NodeView({
  handle,
  node,
  first,
  position,
  count,
  connections,
  roleDescription,
  renderNode,
}: NodeViewProps) {
  return usePart(
    handle,
    "node",
    { value: node.id, first },
    {
      "aria-label": node.label,
      "aria-description": connections || undefined,
      "aria-roledescription": roleDescription,
      "aria-posinset": position,
      "aria-setsize": count,
      style: { left: node.position.x, top: node.position.y },
      className: cn(
        "group/node absolute flex min-h-control-lg w-48 cursor-grab items-center gap-inline rounded-surface border border-border bg-card px-inset-item py-inset-item text-start shadow-control outline-none select-none",
        // Perf: no transition on a node; one doubles the style work of every frame its node is dragged.
        "hover:border-input-strong focus-visible:item-highlight",
        "data-selected:border-primary data-selected:ring-1 data-selected:ring-primary data-lassoed:border-primary",
        // oxlint-disable-next-line shadcn/no-arbitrary-values -- forced colours drop the ring, so the selection takes the system's Highlight
        "forced-colors:data-selected:outline-2 forced-colors:data-selected:outline-[color:Highlight] forced-colors:data-selected:outline-solid",
        "data-dragging:z-10 data-dragging:cursor-grabbing data-dragging:will-change-transform data-lifted:shadow-floating in-data-readonly:cursor-default",
      ),
      children: (
        <>
          <Ports handle={handle} id={node.id} side={PortSide.input} names={inputsOf(node)} />
          {renderNode ? renderNode(node) : <DefaultBody label={node.label} description={node.description} />}
          <Ports handle={handle} id={node.id} side={PortSide.output} names={outputsOf(node)} />
        </>
      ),
    },
  )
})

export { NodeView }
export type { CanvasHandle, RenderNode }
