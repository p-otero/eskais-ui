import { createChange, createConnect, createLasso, createMove, createUndoStack } from "@ui-sdk/core"

import {
  connectionProblem,
  findEdge,
  findNode,
  positionsOf,
  withEdge,
  withNode,
  withPositions,
  withoutEdges,
  withoutNodes,
  type Connection,
} from "@/components/ui/node-canvas-graph"
import {
  DEFAULT_NODE_SIZE,
  PortSide,
  boxOf,
  inputsOf,
  outputsOf,
  parsePortKey,
  portKey,
  sizeOf,
  unionOf,
  type CanvasGraph,
  type CanvasSize,
} from "@/components/ui/node-canvas-model"
import { createCanvasIndex } from "@/components/ui/node-canvas-index"
import { createCanvasMeasure } from "@/components/ui/node-canvas-measure"
import { canvasSpeech } from "@/components/ui/node-canvas-labels"
import { CanvasReason, CanvasTool, type CanvasCall, type CanvasContext } from "@/components/ui/node-canvas-state"
import { WheelMode, ZoomPanReason, createZoomPan } from "@/components/ui/zoom-pan-behavior"
import { settled, unavailable } from "@/lib/action-refusal"
import { isOneOf, stringOf } from "@/lib/narrow"

const imperative: CanvasCall = { reason: CanvasReason.imperative }
const REVEAL_PADDING = 48

function numberArg(action: string, value: unknown, what: string) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value
  if (typeof number !== "number" || !Number.isFinite(number)) {
    throw new RangeError(`\`${action}\` takes ${what} as a number, not "${stringOf(value)}".`)
  }
  return number
}

const listArg = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : typeof value === "string" ? value.split(/\s*,\s*/u).filter(Boolean) : [value]

function connectionOf(a: string, b: string): Connection | undefined {
  const [from, to] = [parsePortKey(a), parsePortKey(b)]
  if (!from || !to || from.side === to.side) return undefined
  const [source, target] = from.side === PortSide.output ? [from, to] : [to, from]
  return { source: source.node, sourcePort: source.port, target: target.node, targetPort: target.port }
}

// Spec: UI SDK's `undo` and `redo` come from a key or an input; a press on the bar is an `item-press`.
const historyCall = (reason: CanvasReason, event: Event | undefined): CanvasCall =>
  event === undefined ? imperative : { reason: event.type === "keydown" ? reason : CanvasReason.itemPress, event }

/** The node canvas's api: its behaviors from UI SDK and the actions people, the keyboard and agents share. */
function createNodeCanvasApi(context: CanvasContext) {
  const { store } = context
  const change = createChange(context)
  const graph = () => store.get().value
  const speech = () => context.options().speech ?? canvasSpeech
  const readOnly = () => context.options().readOnly ?? false
  const canvasIndex = createCanvasIndex()
  const index = (value = graph(), sizes = store.get().sizes) => canvasIndex(value.nodes, value.edges, sizes)
  const labelOf = (id: string) => index().byId.get(id)?.label ?? id
  const sizeAt = (id: string) => sizeOf(store.get().sizes, id)

  const history = createUndoStack<CanvasGraph>(graph(), { limit: 200 })
  let recorded = graph()
  const syncHistory = () => {
    store.set({ history: { undo: history.canUndo(), redo: history.canRedo() } })
  }
  let derivedFrom = graph()
  context.onDestroy(
    store.subscribe(() => {
      const { value } = store.get()
      if (value === derivedFrom) return
      derivedFrom = value
      if (value !== recorded) {
        recorded = value
        history.reset(value)
        syncHistory()
      }
      store.set({ positions: positionsOf(value) })
    }),
  )

  const commit = (next: CanvasGraph, action: string, call: CanvasCall) => {
    if (readOnly()) return unavailable(action, "isn't available: the canvas is read-only", call)
    if (next === graph()) return true
    const before = recorded
    recorded = next
    if (!change("value", next, call)) {
      recorded = before
      return settled(false, action, call)
    }
    history.record(next)
    syncHistory()
    return true
  }

  const select = (ids: readonly string[], action: string, call: CanvasCall) => {
    const current = store.get().selected
    if (ids.length === current.length && ids.every((id, at) => current[at] === id)) return true
    return settled(change("selected", ids, call), action, call)
  }

  const zoomPan = createZoomPan(context, {
    key: "viewport",
    surface: () => context.element("root"),
    set: (value, details) => change("viewport", value, details),
    minZoom: () => context.options().minZoom ?? 0.1,
    maxZoom: () => context.options().maxZoom ?? 2,
    wheel: () => context.options().wheel ?? WheelMode.zoom,
    inertia: () => context.options().inertia ?? true,
    content: () => unionOf(graph().nodes.map((node) => boxOf(node, sizeAt(node.id)))),
    padding: () => 48,
    message: (zoom) => speech().zoom(zoom),
  })

  const move = createMove(context, {
    key: "positions",
    draft: "moving",
    set: (positions, details) => commit(withPositions(graph(), positions), "moveNode", details),
    group: (key) => {
      const { selected } = store.get()
      return selected.includes(key) ? [...selected] : [key]
    },
    step: () => context.options().grid ?? 16,
    scale: () => store.get().viewport.zoom,
    disabled: readOnly,
    label: labelOf,
    message: ({ keys, label }) => speech().moved(label, keys.length),
  })

  const lasso = createLasso(context, {
    slot: "node",
    draft: "lasso",
    selected: () => [...store.get().selected],
    set: (keys, details) => select(keys, "select", { reason: CanvasReason.lasso, event: details.event }),
    message: (count) => speech().selected(count),
  })

  const refusalOf = (wanted: Connection): string | undefined => {
    if (readOnly()) return "isn't available: the canvas is read-only"
    const problem = connectionProblem(index(), wanted)
    if (problem) return `isn't available: ${problem}`
    const verdict = context.options().canConnect?.(wanted, graph())
    if (verdict === false) return "was refused by the app"
    return typeof verdict === "string" ? `isn't available: ${verdict}` : undefined
  }
  const connectNodes = (wanted: Connection, call: CanvasCall) => {
    const why = refusalOf(wanted)
    if (why) return unavailable("connect", why, call)
    return commit(withEdge(graph(), wanted), "connect", call)
  }

  const wire = createConnect(context, {
    slot: "port",
    draft: "connecting",
    canConnect: (from, to) => {
      const wanted = connectionOf(from, to)
      return wanted !== undefined && refusalOf(wanted) === undefined
    },
    point: (x, y) => zoomPan.viewport.toCanvas(x, y),
    connect: (from, to, details) => {
      const wanted = connectionOf(from, to)
      return wanted !== undefined && connectNodes(wanted, details)
    },
    label: (key) => {
      const port = parsePortKey(key)
      return port ? speech().port(labelOf(port.node), port.port, port.side) : key
    },
  })

  const measure = createCanvasMeasure(
    (sizes: ReadonlyMap<string, CanvasSize>) => {
      store.set({ sizes })
    },
    () => store.get().sizes,
  )
  context.onDestroy(measure.disconnect)

  let pendingFocus: string | null = null
  const focusNode = (id: string) => {
    const node = index().byId.get(id)
    if (!node) return false
    // Perf: the view reads where it is and the focus moves while nothing has changed the style yet; the tab stop
    // follows the focus.
    zoomPan.viewport.reveal(boxOf(node, sizeAt(id)), { padding: REVEAL_PADDING }, { reason: ZoomPanReason.focusIn })
    const el = context.element("node", id)
    if (el) el.focus({ preventScroll: true })
    else pendingFocus = id
    store.set({ focused: id })
    return true
  }

  const removeNodes = (ids: ReadonlySet<string>, action: string, call: CanvasCall) => {
    if (ids.size === 0) return unavailable(action, "has no node to remove", call)
    const done = commit(withoutNodes(graph(), ids), action, call)
    if (done) {
      const { selected, focused } = store.get()
      store.set({ focused: focused !== null && ids.has(focused) ? null : focused })
      if (selected.some((id) => ids.has(id))) {
        change(
          "selected",
          selected.filter((id) => !ids.has(id)),
          call,
        )
      }
    }
    return done
  }
  const removeEdge = (id: string, call: CanvasCall) => {
    const done = commit(withoutEdges(graph(), new Set([id])), "disconnect", call)
    if (done && store.get().edge === id) store.set({ edge: null })
    return done
  }

  const stepHistory = (back: boolean, call: CanvasCall) => {
    const action = back ? "undo" : "redo"
    if (readOnly()) return unavailable(action, "isn't available: the canvas is read-only", call)
    const next = back ? history.undo() : history.redo()
    if (next === undefined) return unavailable(action, back ? "has nothing to undo" : "has nothing to redo", call)
    recorded = next
    if (change("value", next, call)) {
      syncHistory()
      return true
    }
    if (back) history.redo()
    else history.undo()
    return settled(false, action, call)
  }

  return {
    zoomPan,
    move,
    lasso,
    wire,
    measure: measure.observe,
    index,
    labelOf,
    sizeAt,
    commit,
    readOnly,
    choose: select,
    focusNode,
    /** The node a pending keyboard move landed on, focused as soon as it renders. */
    takeFocus: (id: string) => {
      if (pendingFocus !== id) return false
      pendingFocus = null
      return true
    },
    removeSelection: (call: CanvasCall) => {
      const { selected, edge, focused } = store.get()
      if (selected.length > 0) return removeNodes(new Set(selected), "removeNodes", call)
      if (edge !== null) return removeEdge(edge, call)
      return removeNodes(new Set(focused === null ? [] : [focused]), "removeNodes", call)
    },
    selectEdge: (id: string | null) => {
      store.set({ edge: id })
    },
    startConnect: (id: string) => {
      const node = index().byId.get(id)
      const port = node ? outputsOf(node)[0] : undefined
      if (!node || port === undefined || readOnly()) return false
      return wire.start(portKey(id, PortSide.output, port))
    },
    stepHistory,

    /** Adds a node named `label` at `x`, `y` (canvas pixels), or in the middle of the view; returns its id. */
    addNode: (label: unknown, x?: unknown, y?: unknown) => {
      const name = stringOf(label).trim()
      if (name === "") throw new RangeError("`addNode` takes the new node's label.")
      const step = context.options().grid ?? 16
      const view = zoomPan.visible()
      const middle = {
        x: (view.left + view.right) / 2 - DEFAULT_NODE_SIZE.width / 2,
        y: (view.top + view.bottom) / 2 - DEFAULT_NODE_SIZE.height / 2,
      }
      const position = {
        x: x === undefined ? Math.round(middle.x / step) * step : numberArg("addNode", x, "x"),
        y: y === undefined ? Math.round(middle.y / step) * step : numberArg("addNode", y, "y"),
      }
      const { graph: next, id } = withNode(graph(), { label: name, position })
      return commit(next, "addNode", { reason: CanvasReason.add }) && id
    },
    /** Moves a node (its id or label) so its top left corner is at `x`, `y`, in canvas pixels. */
    moveNode: (node: unknown, x: unknown, y: unknown) => {
      const found = findNode(graph(), node, "moveNode")
      const point = { x: numberArg("moveNode", x, "x"), y: numberArg("moveNode", y, "y") }
      return commit(withPositions(graph(), { [found.id]: point }), "moveNode", imperative)
    },
    /** Connects an output of `source` to an input of `target`; ports default to each node's first. */
    connect: (source: unknown, target: unknown, sourcePort?: unknown, targetPort?: unknown) => {
      const from = findNode(graph(), source, "connect")
      const to = findNode(graph(), target, "connect")
      return connectNodes(
        {
          source: from.id,
          target: to.id,
          sourcePort: sourcePort === undefined ? (outputsOf(from)[0] ?? "") : stringOf(sourcePort),
          targetPort: targetPort === undefined ? (inputsOf(to)[0] ?? "") : stringOf(targetPort),
        },
        imperative,
      )
    },
    /** Selects nodes by id or label: one, a list, or names separated by commas. */
    select: (nodes: unknown) => {
      const ids = listArg(nodes).map((each) => findNode(graph(), each, "select").id)
      return select([...new Set(ids)], "select", imperative)
    },
    selectAll: (event?: Event) => {
      const call = event ? { reason: CanvasReason.itemPress, event } : imperative
      return select(
        graph().nodes.map((node) => node.id),
        "selectAll",
        call,
      )
    },
    clearSelection: (event?: Event) => {
      store.set({ edge: null })
      return select([], "clearSelection", event ? { reason: CanvasReason.itemPress, event } : imperative)
    },
    /** Brings a node into view and gives it focus. */
    showNode: (node: unknown) => {
      return focusNode(findNode(graph(), node, "showNode").id)
    },
    /** What a drag on empty canvas does: "pan" moves the view, "select" draws a rectangle that selects. */
    setTool: (tool: unknown) => {
      if (!isOneOf(Object.values(CanvasTool), tool)) {
        throw new RangeError(`\`setTool\` takes "pan" or "select", not "${stringOf(tool)}".`)
      }
      if (store.get().tool !== tool) store.set({ tool })
      return true
    },
    undo: (event?: Event) => stepHistory(true, historyCall(CanvasReason.undo, event)),
    redo: (event?: Event) => stepHistory(false, historyCall(CanvasReason.redo, event)),
    /** Removes nodes by id or label, with their edges. */
    removeNodes: (nodes: unknown, event?: Event) => {
      const ids = new Set(listArg(nodes).map((each) => findNode(graph(), each, "removeNodes").id))
      return removeNodes(ids, "removeNodes", event ? { reason: CanvasReason.itemPress, event } : imperative)
    },
    /** Removes an edge by its id, or by its ends as "Source -> Target". */
    disconnect: (edge: unknown, event?: Event) => {
      const found = findEdge(graph(), edge, "disconnect")
      return removeEdge(found.id, event ? { reason: CanvasReason.itemPress, event } : imperative)
    },
    items: () => graph().nodes.map((node) => ({ value: node.id, label: node.label })),
    zoomTo: zoomPan.zoomTo,
    zoomIn: zoomPan.zoomIn,
    zoomOut: zoomPan.zoomOut,
    panTo: zoomPan.panTo,
    fit: zoomPan.fit,
  }
}

type NodeCanvasApi = ReturnType<typeof createNodeCanvasApi>

export { createNodeCanvasApi }
export type { NodeCanvasApi }
