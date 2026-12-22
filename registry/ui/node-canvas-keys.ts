import { matchesShortcut, nearestInDirection } from "@ui-sdk/core"

import type { NodeCanvasApi } from "@/components/ui/node-canvas-api"
import { boxOf } from "@/components/ui/node-canvas-model"
import { CanvasReason, type NodeCanvasState } from "@/components/ui/node-canvas-state"

const directions: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

const plain = (event: KeyboardEvent) => !event.altKey && !event.ctrlKey && !event.metaKey

/** Keys on the canvas itself, which a node's keys reach too unless the node used them. */
function canvasKeydown(event: KeyboardEvent, api: NodeCanvasApi, state: () => NodeCanvasState) {
  if (event.defaultPrevented) return
  const call = (reason: (typeof CanvasReason)[keyof typeof CanvasReason]) => ({ reason, event })
  const done = () => {
    event.preventDefault()
  }
  if (matchesShortcut(event, "mod+z")) {
    api.stepHistory(true, call(CanvasReason.undo))
    done()
  } else if (matchesShortcut(event, "mod+shift+z") || matchesShortcut(event, "mod+y")) {
    api.stepHistory(false, call(CanvasReason.redo))
    done()
  } else if (matchesShortcut(event, "mod+a")) {
    api.selectAll(event)
    done()
  } else if (event.key === "Escape" && (state().selected.length > 0 || state().edge !== null)) {
    api.clearSelection(event)
    done()
  } else if ((event.key === "Delete" || event.key === "Backspace") && plain(event)) {
    api.removeSelection(call(CanvasReason.deleteKey))
    done()
  } else {
    api.zoomPan.keydown(event)
  }
}

/** Follows a node's edges with `]` (out) and `[` (in), one after another on each press, selecting the edge. */
function createEdgeWalk(api: NodeCanvasApi) {
  let last: { from: string; forward: boolean; at: number } | undefined
  return (key: string, forward: boolean) => {
    const links = api.index().links.get(key)
    const targets = (forward ? links?.to : links?.from) ?? []
    if (targets.length === 0) return false
    const at = last?.from === key && last.forward === forward ? (last.at + 1) % targets.length : 0
    const target = targets[at]
    if (!target) return false
    last = { from: key, forward, at }
    api.selectEdge(target.edge.id)
    return api.focusNode(target.node)
  }
}

/** A node's own keys: arrows walk, Alt with arrows moves, Space selects, Enter connects. */
function nodeKeydown(
  event: KeyboardEvent,
  key: string,
  api: NodeCanvasApi,
  state: () => NodeCanvasState,
  walk: ReturnType<typeof createEdgeWalk>,
) {
  if (event.defaultPrevented) return
  if (api.wire.keydown(event) || api.move.keydown(event, key)) {
    event.preventDefault()
    return
  }
  const direction = directions[event.key]
  if (direction && plain(event) && !event.shiftKey) {
    event.preventDefault()
    const { value, sizes } = state()
    const from = api.index().byId.get(key)
    if (!from) return
    const candidates = value.nodes
      .filter((node) => node.id !== key)
      .map((node) => ({ key: node.id, rect: boxOf(node, sizes.get(node.id) ?? api.sizeAt(node.id)) }))
    const next = nearestInDirection(boxOf(from, api.sizeAt(key)), candidates, direction)
    if (next !== undefined) api.focusNode(next)
    return
  }
  if ((event.key === "Home" || event.key === "End") && plain(event)) {
    event.preventDefault()
    const { nodes } = state().value
    const target = event.key === "Home" ? nodes[0] : nodes.at(-1)
    if (target) api.focusNode(target.id)
    return
  }
  if ((event.key === "]" || event.key === "[") && plain(event)) {
    event.preventDefault()
    walk(key, event.key === "]")
    return
  }
  if (event.key === " " && !event.altKey) {
    event.preventDefault()
    const { selected } = state()
    const call = { reason: CanvasReason.itemPress, event }
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      api.choose(selected.includes(key) ? selected.filter((id) => id !== key) : [...selected, key], "select", call)
    } else {
      api.choose([key], "select", call)
    }
    return
  }
  if (event.key === "Enter" && plain(event) && !event.shiftKey) {
    if (api.startConnect(key)) event.preventDefault()
  }
}

export { canvasKeydown, createEdgeWalk, nodeKeydown }
