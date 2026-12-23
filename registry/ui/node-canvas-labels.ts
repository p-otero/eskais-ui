import { PortSide } from "@/components/ui/node-canvas-model"
import type { CanvasSpeech } from "@/components/ui/node-canvas-state"
import { zoomPanLabels, type ZoomPanLabels } from "@/components/ui/zoom-pan-controls"

/** Every word the node canvas shows or says, in English; pass your own to translate them. */
type NodeCanvasLabels = ZoomPanLabels & {
  /** Names the list of nodes. */
  nodes: string
  /** How screen readers call a node. */
  node: string
  undo: string
  redo: string
  remove: string
  /** What the person approving an agent's removal reads. */
  removing: string
  panTool: string
  selectTool: string
  tools: string
  minimap: string
  empty: string
  /** "Connects to Transform and Notify. Comes from Fetch." */
  connections: (to: readonly string[], from: readonly string[]) => string
  keyboard: string
  speech: CanvasSpeech
}

const list = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`

const canvasSpeech: CanvasSpeech = {
  port: (node, port, side) => `${node}, ${side === PortSide.input ? "input" : "output"} ${port}`,
  moved: (label, count) => (count > 1 ? `Moved ${String(count)} nodes.` : `Moved ${label}.`),
  selected: (count) => `${String(count)} ${count === 1 ? "node" : "nodes"} selected.`,
  zoom: (zoom) => `Zoom ${String(Math.round(zoom * 100))}%`,
}

const nodeCanvasLabels: NodeCanvasLabels = {
  ...zoomPanLabels,
  roleDescription: "node canvas",
  nodes: "Nodes",
  node: "node",
  undo: "Undo",
  redo: "Redo",
  remove: "Delete selection",
  removing: "Removes nodes or connections from the canvas",
  panTool: "Hand: drag to pan",
  selectTool: "Select: drag to select",
  tools: "Tool",
  minimap: "Minimap",
  empty: "Nothing on the canvas yet.",
  connections: (to, from) =>
    [to.length > 0 ? `Connects to ${list(to)}.` : "", from.length > 0 ? `Comes from ${list(from)}.` : ""]
      .filter(Boolean)
      .join(" "),
  keyboard:
    "Arrows move between nodes; ] and [ follow connections. Alt with arrows moves a node. Space selects, Enter starts a connection, Delete removes, Escape clears. Plus, minus and 0 zoom; Shift+1 fits.",
  speech: canvasSpeech,
}

export { canvasSpeech, nodeCanvasLabels }
export type { NodeCanvasLabels }
