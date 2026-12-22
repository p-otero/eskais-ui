"use client"

import { createParts, usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { memo, useId, useMemo, useState, type ComponentProps } from "react"

import { EdgeLayer, type DrawnEdge } from "@/components/ui/node-canvas-edges"
import { nodeCanvasLabels, type NodeCanvasLabels } from "@/components/ui/node-canvas-labels"
import {
  EdgeKind,
  edgeMiddle,
  edgePath,
  type CanvasEdge,
  type CanvasGraph,
  type CanvasNode,
} from "@/components/ui/node-canvas-model"
import { NodeView, type CanvasHandle, type RenderNode } from "@/components/ui/node-canvas-node"
import { CanvasReason, CanvasTool, nodeCanvas, type NodeCanvasOptions } from "@/components/ui/node-canvas-primitive"
import { nodeCanvasRemoval } from "@/components/ui/node-canvas-removal-primitive"
import type { CanvasConnection, NodeCanvasState } from "@/components/ui/node-canvas-state"
import { CanvasActions, CanvasMinimap } from "@/components/ui/node-canvas-toolbar"
import { useCanvasWindow, useFitOnce, useFrameSize, useStateOf } from "@/components/ui/use-node-canvas-view"
import { useSteadyHandle } from "@/components/ui/use-steady-handle"
import { ZoomPanControls } from "@/components/ui/zoom-pan-controls"
import { firstLayerStyle } from "@/components/ui/zoom-pan-primitive"
import { cn } from "@/lib/utils"

const { Root: RemovalRoot } = /* @__PURE__ */ createParts(nodeCanvasRemoval, { root: "div" })

type NodeCanvasProps = Omit<ComponentProps<"div">, "children" | "defaultValue" | "onChange"> &
  Omit<NodeCanvasOptions, "speech"> & {
    /** Names the canvas, like "Order workflow". */
    label: string
    /** Draws a node's content inside its card; the label and description by default. */
    renderNode?: RenderNode
    labels?: Partial<NodeCanvasLabels>
    /** Shows the floating bar: zoom, the drag tool, undo, redo and delete. @defaultValue true */
    controls?: boolean
    /** Shows the whole canvas in miniature in a corner (not on narrow screens). @defaultValue true */
    minimap?: boolean
    /** Fits every node in view when it first shows, at 50% or closer. @defaultValue true unless `viewport` or `defaultViewport` is set */
    fitView?: boolean
  }

const valueOf = (state: NodeCanvasState) => state.value
const sizesOf = (state: NodeCanvasState) => state.sizes
const focusedOf = (state: NodeCanvasState) => state.focused

const MIN_ZOOM = 0.1
const MAX_ZOOM = 2
const DOT_STEPS = 2
// Spec: a first fit stops where labels stay readable; a wide graph on a phone opens on its middle instead.
const READABLE_ZOOM = 0.5

const gridClassName =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- a dot every grid step, in the muted text colour at 40% so it reads on card in both schemes
  "pointer-events-none absolute bg-[radial-gradient(circle,var(--canvas-dot)_1px,transparent_1.5px)] [--canvas-dot:color-mix(in_oklab,var(--muted-foreground)_40%,transparent)] in-data-far:hidden"

/**
 * A canvas of nodes joined by edges, kept as plain `{ nodes, edges }`. People select, drag on a grid, connect from a
 * port, pan, zoom, undo and delete with the pointer or the keyboard; screen readers hear each node with its
 * connections; agents add, move, connect, select and remove (with a person's approval). Only what's in view renders.
 */
function NodeCanvas({
  label,
  renderNode,
  labels: overrides,
  controls = true,
  minimap = true,
  fitView,
  value,
  defaultValue,
  onValueChange,
  selected,
  defaultSelected,
  onSelectedChange,
  viewport,
  defaultViewport,
  onViewportChange,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
  wheel,
  inertia,
  tool,
  grid = 16,
  readOnly = false,
  edgeKind = EdgeKind.bezier,
  canConnect,
  className,
  ...props
}: NodeCanvasProps) {
  const labels = useMemo(() => ({ ...nodeCanvasLabels, ...overrides }), [overrides])
  const hintId = useId()
  const handle = useSteadyHandle(
    usePrimitive(nodeCanvas, {
      value,
      defaultValue,
      onValueChange,
      selected,
      defaultSelected,
      onSelectedChange,
      viewport,
      defaultViewport,
      onViewportChange,
      minZoom,
      maxZoom,
      wheel,
      inertia,
      tool,
      grid,
      readOnly,
      edgeKind,
      canConnect,
      speech: labels.speech,
    }),
  )
  const { instance, api } = handle
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const frameSize = useFrameSize(frame)
  const source = useMemo(
    () => ({
      subscribe: instance.subscribe,
      viewport: () => instance.get().viewport,
      zoom: () => instance.get().viewport.zoom,
    }),
    [instance],
  )
  const area = useCanvasWindow(source, frameSize)
  const graph: CanvasGraph = useStateOf(handle, valueOf)
  const sizes = useStateOf(handle, sizesOf)
  const focused = useStateOf(handle, focusedOf)
  const index = useMemo(() => api.index(graph, sizes), [api, graph, sizes])
  const { links } = index

  const within = useMemo(() => index.nodesWithin(area), [index, area])
  // Perf: moving focus between nodes in view keeps the same list, so no node is compared again.
  const ids = useMemo(
    () => (focused !== null && !within.includes(focused) ? [...within, focused] : within),
    [within, focused],
  )
  const edges = useMemo(
    () =>
      index.edgesWithin(area).map(({ edge, from, to }): DrawnEdge => {
        const middle = edgeMiddle(from, to)
        return { id: edge.id, d: edgePath(from, to, edge.kind ?? edgeKind), label: edge.label, ...middle }
      }),
    [index, area, edgeKind],
  )
  useFitOnce(fitView ?? (viewport === undefined && defaultViewport === undefined), () => {
    api.fit()
    if (instance.get().viewport.zoom < READABLE_ZOOM) api.zoomTo(Math.min(READABLE_ZOOM, maxZoom))
  })

  // Perf: a change that keeps the nodes in view, like a press that selects one, doesn't build their elements again.
  const nodeViews = useMemo(() => {
    const nameOf = (link: { node: string }) => index.byId.get(link.node)?.label ?? link.node
    return ids.map((id, at) => {
      const node = index.byId.get(id)
      if (!node) return null
      const own = links.get(id)
      return (
        <NodeView
          key={id}
          handle={handle}
          node={node}
          first={at === 0}
          position={(index.order.get(id) ?? 0) + 1}
          count={index.order.size}
          connections={labels.connections(own?.to.map(nameOf) ?? [], own?.from.map(nameOf) ?? [])}
          roleDescription={labels.node}
          renderNode={renderNode}
        />
      )
    })
  }, [ids, index, links, labels, handle, renderNode])
  const dots = grid * DOT_STEPS
  const [firstStyle] = useState(() => firstLayerStyle(viewport ?? defaultViewport))
  const world = usePart(
    handle,
    "world",
    {},
    {
      "aria-label": labels.nodes,
      "aria-describedby": hintId,
      style: firstStyle,
      className: "absolute top-0 left-0 size-0 origin-top-left",
      children: (
        <>
          <div
            aria-hidden="true"
            data-slot="node-canvas-grid"
            style={{
              left: area.left,
              top: area.top,
              width: area.right - area.left,
              height: area.bottom - area.top,
              backgroundSize: `${String(dots)}px ${String(dots)}px`,
              backgroundPosition: `${String(-area.left % dots)}px ${String(-area.top % dots)}px`,
            }}
            className={gridClassName}
          />
          <EdgeLayer handle={handle} edges={edges} />
          {nodeViews}
        </>
      ),
    },
  )

  const bar = useMemo(
    () =>
      controls && (
        <ZoomPanControls zoomPan={api.zoomPan} source={source} minZoom={minZoom} maxZoom={maxZoom} labels={labels}>
          <CanvasActions handle={handle} labels={labels} readOnly={readOnly} />
        </ZoomPanControls>
      ),
    [controls, api, source, minZoom, maxZoom, labels, handle, readOnly],
  )
  const readOnlyAttrs = { "data-readonly": readOnly ? "" : undefined }
  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      ref: setFrame,
      "aria-label": label,
      "aria-roledescription": labels.roleDescription,
      ...readOnlyAttrs,
      className: cn(
        "relative isolate min-h-0 touch-none overflow-clip rounded-surface border border-border bg-card outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
        "cursor-grab data-panning:cursor-grabbing data-[tool=select]:cursor-crosshair",
        className,
      ),
      children: (
        <>
          {world}
          {graph.nodes.length === 0 && (
            <p className="pointer-events-none absolute inset-0 grid place-items-center text-body-sm text-muted-foreground">
              {labels.empty}
            </p>
          )}
          <Lasso handle={handle} />
          <span id={hintId} hidden>
            {labels.keyboard}
          </span>
          {minimap && graph.nodes.length > 0 && <CanvasMinimap handle={handle} />}
          {bar}
          {!readOnly && (
            <RemovalRoot
              aria-label={label}
              data-agent-confirm={labels.removing}
              onRemoveNodes={(nodes) => api.removeNodes(nodes)}
              onDisconnect={(edge) => api.disconnect(edge)}
              hidden
            />
          )}
        </>
      ),
    },
  )
}

const Lasso = memo(function Lasso({ handle }: { handle: CanvasHandle }) {
  return usePart(handle, "lasso", {}, { className: "pointer-events-none absolute border border-primary bg-primary/10" })
})

export { CanvasReason, CanvasTool, EdgeKind, NodeCanvas, nodeCanvasLabels }
export type { CanvasConnection, CanvasEdge, CanvasGraph, CanvasNode, NodeCanvasLabels, NodeCanvasProps, RenderNode }
