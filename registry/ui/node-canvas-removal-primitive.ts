import { definePrimitive } from "@ui-sdk/core"

type NodeCanvasRemovalOptions = {
  /** Removes nodes, by id or label, with their edges. */
  onRemoveNodes?: (nodes: unknown) => unknown
  /** Removes an edge, by id or as "Source -> Target". */
  onDisconnect?: (edge: unknown) => unknown
}

// Security: removing apart from the canvas's other actions, so it carries `data-agent-confirm` and they don't.
const nodeCanvasRemoval = definePrimitive({
  name: "node-canvas-removal",
  options: { onRemoveNodes: "action", onDisconnect: "action" },
  state: (_options: NodeCanvasRemovalOptions) => ({}),
  api: (context) => ({
    removeNodes(nodes: unknown) {
      return context.options().onRemoveNodes?.(nodes) ?? false
    },
    disconnect(edge: unknown) {
      return context.options().onDisconnect?.(edge) ?? false
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["removeNodes", "disconnect"] },
})

export { nodeCanvasRemoval }
