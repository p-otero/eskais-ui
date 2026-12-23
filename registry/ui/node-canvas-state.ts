import type {
  ChangeDetails,
  ConnectDraft,
  LassoDraft,
  MoveDraft,
  MovePoint,
  PrimitiveContext,
  Viewport,
} from "@ui-sdk/core"

import type { CanvasGraph, CanvasSize, EdgeKind, PortSide } from "@/components/ui/node-canvas-model"
import type { WheelMode, ZoomPanReason } from "@/components/ui/zoom-pan-behavior"

/**
 * Why the graph or the selection changed. "drag", "move-key", "connect-key", "lasso" and "item-press" are UI SDK's;
 * "delete-key", "undo", "redo" and "add" aren't in its shared vocabulary.
 */
const CanvasReason = {
  drag: "drag",
  moveKey: "move-key",
  connectKey: "connect-key",
  lasso: "lasso",
  itemPress: "item-press",
  deleteKey: "delete-key",
  undo: "undo",
  redo: "redo",
  add: "add",
  imperative: "imperative",
} as const
type CanvasReason = (typeof CanvasReason)[keyof typeof CanvasReason]

/** Which tool a drag on empty canvas uses: pan the view, or draw a rectangle that selects. */
const CanvasTool = { pan: "pan", select: "select" } as const
type CanvasTool = (typeof CanvasTool)[keyof typeof CanvasTool]

type CanvasConnection = { source: string; sourcePort: string; target: string; targetPort: string }

type NodeCanvasOptions = {
  value?: CanvasGraph
  defaultValue?: CanvasGraph
  onValueChange?: (graph: CanvasGraph, details: ChangeDetails<CanvasReason>) => void
  selected?: readonly string[]
  defaultSelected?: readonly string[]
  onSelectedChange?: (selected: readonly string[], details: ChangeDetails<CanvasReason>) => void
  viewport?: Viewport
  defaultViewport?: Viewport
  onViewportChange?: (viewport: Viewport, details: ChangeDetails<ZoomPanReason>) => void
  minZoom?: number
  maxZoom?: number
  wheel?: WheelMode
  inertia?: boolean
  tool?: CanvasTool
  /** The grid a dropped node lands on, and how far Alt with an arrow moves it, in canvas pixels. */
  grid?: number
  readOnly?: boolean
  /** How edges without a `kind` of their own are drawn. @defaultValue "bezier" */
  edgeKind?: EdgeKind
  /** Return `false`, or a sentence saying why, to refuse a connection. */
  canConnect?: (connection: CanvasConnection, graph: CanvasGraph) => boolean | string
  /** What screen readers hear; see `NodeCanvasLabels`. */
  speech?: CanvasSpeech
}

/** The sentences the canvas announces, in the app's language. */
type CanvasSpeech = {
  port: (node: string, port: string, side: PortSide) => string
  moved: (label: string, count: number) => string
  selected: (count: number) => string
  zoom: (zoom: number) => string
}

type NodeCanvasState = {
  value: CanvasGraph
  positions: Record<string, MovePoint>
  sizes: ReadonlyMap<string, CanvasSize>
  selected: readonly string[]
  /** The selected edge, by id: a press on it, or the edge `[` or `]` last followed. */
  edge: string | null
  /** The node with the tab stop. */
  focused: string | null
  tool: CanvasTool
  history: { undo: boolean; redo: boolean }
  viewport: Viewport
  moving: MoveDraft | null
  connecting: ConnectDraft | null
  lasso: LassoDraft | null
}

export const CanvasSlot = {
  root: "root",
  world: "world",
  node: "node",
  port: "port",
  edges: "edges",
  minimap: "minimap",
  lasso: "lasso",
} as const
export type CanvasSlot = (typeof CanvasSlot)[keyof typeof CanvasSlot]

type CanvasContext = PrimitiveContext<NodeCanvasOptions, NodeCanvasState, CanvasSlot>

type CanvasCall = { reason: CanvasReason; event?: Event | undefined }

const emptyGraph: CanvasGraph = { nodes: [], edges: [] }
const noSizes: ReadonlyMap<string, CanvasSize> = new Map()

export { CanvasReason, CanvasTool, emptyGraph, noSizes }
export type { CanvasCall, CanvasConnection, CanvasContext, CanvasSpeech, NodeCanvasOptions, NodeCanvasState }
