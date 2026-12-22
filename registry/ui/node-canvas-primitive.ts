import { definePrimitive, live, selects } from "@ui-sdk/core"

import { createNodeCanvasApi } from "@/components/ui/node-canvas-api"
import { bindDecorations } from "@/components/ui/node-canvas-decorations"
import { bindMinimap } from "@/components/ui/node-canvas-minimap"
import { positionsOf } from "@/components/ui/node-canvas-graph"
import { canvasKeydown, createEdgeWalk, nodeKeydown } from "@/components/ui/node-canvas-keys"
import { EdgeKind } from "@/components/ui/node-canvas-model"
import { layerStyle } from "@/components/ui/zoom-pan-primitive"
import {
  CanvasReason,
  CanvasTool,
  emptyGraph,
  noSizes,
  type NodeCanvasOptions,
  type NodeCanvasState,
} from "@/components/ui/node-canvas-state"

type NodeProps = { value: string; first: boolean }

const FAR_ZOOM = 0.5

// Perf: a node or a port never renders from these, so a drag, a drop or a measurement skips them.
const unread = {
  value: [],
  positions: [],
  sizes: [],
  edge: [],
  tool: [],
  history: [],
  viewport: [],
  moving: [],
  connecting: [],
  lasso: [],
} as const

const surfaceSelector = "[data-canvas-surface]"
const isSurface = (target: EventTarget | null, root: HTMLElement | undefined) =>
  target === root || (target instanceof Element && target.matches(surfaceSelector))

const isPort = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[data-slot="node-canvas-port"]') !== null

const tabStopOf = (state: NodeCanvasState, key: string, first: boolean) =>
  (state.focused === null ? first : state.focused === key) ? "0" : "-1"

const modified = (event: MouseEvent | KeyboardEvent) => event.shiftKey || event.ctrlKey || event.metaKey

/**
 * Nodes and edges, as plain data, on a surface that pans and zooms. People press, drag, connect from ports and draw
 * a rectangle to select; arrows walk between nodes, `]` and `[` along edges, Alt with arrows moves, Enter connects.
 * Every change can be undone. Agents add, move, connect, select and remove (with a person's approval).
 */
const nodeCanvas = definePrimitive({
  name: "node-canvas",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    selected: "value",
    defaultSelected: "value",
    onSelectedChange: "callback",
    viewport: "value",
    defaultViewport: "value",
    onViewportChange: "callback",
    minZoom: "number",
    maxZoom: "number",
    wheel: "string",
    inertia: "boolean",
    tool: "string",
    grid: "number",
    readOnly: "boolean",
    canConnect: "callback",
    speech: "value",
    edgeKind: "string",
  },
  controlled: ["value", "selected", "viewport"],
  live: ["viewport", "moving", "connecting", "lasso", "focused"],
  state: (options: NodeCanvasOptions): NodeCanvasState => {
    const value = options.value ?? options.defaultValue ?? emptyGraph
    return {
      value,
      positions: positionsOf(value),
      sizes: noSizes,
      selected: options.selected ?? options.defaultSelected ?? [],
      edge: null,
      focused: null,
      tool: options.tool ?? CanvasTool.pan,
      history: { undo: false, redo: false },
      viewport: options.viewport ?? options.defaultViewport ?? { x: 0, y: 0, zoom: 1 },
      moving: null,
      connecting: null,
      lasso: null,
    }
  },
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.selected === undefined ? {} : { selected: options.selected }),
    ...(options.viewport === undefined ? {} : { viewport: options.viewport }),
    ...(options.tool === undefined ? {} : { tool: options.tool }),
  }),
  api: (context) => {
    const api = createNodeCanvasApi(context)
    return { ...api, walk: createEdgeWalk(api), edgeKind: () => context.options().edgeKind ?? EdgeKind.bezier }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: (state) => ({
        tabindex: state.value.nodes.length === 0 ? "0" : "-1",
        "data-tool": state.tool,
      }),
      on: {
        wheel: (event, { api }) => {
          api.zoomPan.wheel(event)
        },
        pointerdown: (event, { el, api, store }) => {
          if (!el || !isSurface(event.target, el)) return
          if (event.button === 0 && (store.get().tool === CanvasTool.select || event.shiftKey)) {
            api.zoomPan.stopGlide()
            api.lasso.pointerdown(event, el)
          } else {
            api.zoomPan.pointerdown(event)
          }
        },
        pointerup: (event, { api }) => {
          api.zoomPan.pointerup(event)
        },
        pointercancel: (_event, { api }) => {
          api.zoomPan.pointercancel()
        },
        click: (event, { el, api }) => {
          if (isSurface(event.target, el) && !modified(event)) api.clearSelection(event)
        },
        keydown: (event, { api, store }) => {
          canvasKeydown(event, api, () => store.get())
        },
      },
      bind: (el, { api }) => api.zoomPan.viewport.bindPan(el),
    }),
    world: slot({
      role: "listbox",
      keys: { none: "its options move focus" },
      attrs: () => ({ "aria-multiselectable": "true", "data-canvas-surface": "" }),
      live: live((state) => ({
        style: layerStyle(state.viewport),
        "data-far": state.viewport.zoom < FAR_ZOOM ? "" : undefined,
      })),
      bind: (el, { api, store }) => bindDecorations(el, api, store, api.edgeKind),
    }),
    node: slot<NodeProps>({
      props: { value: "string", first: "boolean" },
      role: "option",
      focus: "roving",
      keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", " ", "[", "]"],
      // Perf: a selection change re-renders only the nodes it leaves and the ones it reaches. Focus re-renders none: its
      // tab stop is written to the two nodes before the focus moves, while nothing else waits to restyle.
      selects: selects({
        ...unread,
        focused: ({ key, props }) => (props.first ? [key, null] : [key]),
        selected: ({ key }) => [key],
      }),
      live: live((state, { key, props }) => ({ tabindex: tabStopOf(state, key, props.first) })),
      attrs: (state, { key, props }) => {
        const selected = state.selected.includes(key)
        return {
          tabindex: tabStopOf(state, key, props.first),
          "aria-selected": String(selected),
          "data-selected": selected ? "" : undefined,
          "data-id": key,
        }
      },
      press: ({ key, api, store }, event) => {
        if (event instanceof MouseEvent && modified(event)) return
        if (store.get().selected.length > 1) api.choose([key], "select", { reason: CanvasReason.itemPress, event })
      },
      on: {
        pointerdown: (event, { el, key, api, store }) => {
          if (!el || event.button !== 0 || isPort(event.target)) return
          const { selected } = store.get()
          const call = { reason: CanvasReason.itemPress, event }
          if (modified(event)) {
            const next = selected.includes(key) ? selected.filter((id) => id !== key) : [...selected, key]
            api.choose(next, "select", call)
            if (!next.includes(key)) return
          } else if (!selected.includes(key)) {
            api.choose([key], "select", call)
          }
          api.selectEdge(null)
          api.zoomPan.stopGlide()
          api.move.pointerdown(event, key, el)
        },
        focus: (_event, { key, store }) => {
          if (store.get().focused !== key) store.set({ focused: key })
        },
        keydown: (event, { key, api, store }) => {
          nodeKeydown(event, key, api, () => store.get(), api.walk)
        },
      },
      bind: (el, { key, api }) => {
        const release = api.measure(el, key)
        if (api.takeFocus(key)) el.focus({ preventScroll: true })
        return release
      },
    }),
    port: slot<{ value: string }>({
      props: { value: "string" },
      selects: selects({ ...unread, focused: [], selected: [] }),
      attrs: (_state, { key }) => ({ "aria-hidden": "true", "data-port": key }),
      on: {
        pointerdown: (event, { el, key, api }) => {
          if (!el || event.button !== 0 || api.readOnly()) return
          api.zoomPan.stopGlide()
          api.wire.pointerdown(event, key, el)
        },
      },
    }),
    edges: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      on: {
        pointerdown: (event, { api }) => {
          const hit = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-edge-hit]") : null
          const id = hit?.dataset.edgeHit
          if (!id || event.button !== 0) return
          event.stopPropagation()
          api.selectEdge(id)
          api.choose([], "select", { reason: CanvasReason.itemPress, event })
        },
      },
    }),
    minimap: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      bind: (el, { api, store }) => bindMinimap(el, api, store),
    }),
    lasso: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      live: live((state, { api }) => ({ style: api.lasso.style(state) })),
    }),
  }),
  agent: {
    actions: [
      "addNode",
      "moveNode",
      "connect",
      "select",
      "selectAll",
      "clearSelection",
      "showNode",
      "setTool",
      "undo",
      "redo",
      "zoomTo",
      "zoomIn",
      "zoomOut",
      "panTo",
      "fit",
    ],
    items: (api) => api.items(),
  },
})

export { CanvasReason, CanvasTool, nodeCanvas }
export type { NodeCanvasOptions }
