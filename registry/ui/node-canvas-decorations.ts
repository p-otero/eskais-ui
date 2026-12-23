import type { NodeCanvasApi } from "@/components/ui/node-canvas-api"
import {
  PortSide,
  edgeEnds,
  edgeMiddle,
  edgePath,
  parsePortKey,
  portPoint,
  sizeOf,
  type CanvasEdge,
  type CanvasPoint,
  type EdgeKind,
} from "@/components/ui/node-canvas-model"
import type { NodeCanvasState } from "@/components/ui/node-canvas-state"

type Store = {
  get: () => NodeCanvasState
  subscribe: (listener: (liveOnly: boolean, delivered: boolean, changed: readonly string[]) => void) => () => void
}

/**
 * What a drag, a rectangle or a connection in progress shows, written straight to the elements in view: no render
 * until it ends. A drag moves its nodes by `translate` and redraws only the edges that touch them.
 */
function bindDecorations(world: HTMLElement, api: NodeCanvasApi, store: Store, kindOf: () => EdgeKind) {
  let moved: readonly string[] = []
  let lassoed = new Set<string>()
  let wired: { from: string; to: string | null } | null = null

  // Perf: one pass over the rendered parts of a kind finds the ones a drag needs, not one query each.
  const elementsOf = (slot: string, ids: ReadonlySet<string>) => {
    const found = new Map<string, HTMLElement>()
    for (const el of world.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)) {
      const id = el.dataset.id
      if (id !== undefined && ids.has(id)) found.set(id, el)
    }
    return found
  }

  type Drawn = { edge: CanvasEdge; line: Element | null; hit: Element | null; label: HTMLElement | null }

  // Perf: while a drag runs only the visible line follows; the wide hit path catches up at the drop.
  const redraw = ({ edge, line, hit, label }: Drawn, offsetOf?: (id: string) => CanvasPoint | undefined) => {
    const ends = edgeEnds(edge, api.index().byId, store.get().sizes, offsetOf)
    if (!ends) return
    const d = edgePath(ends.from, ends.to, edge.kind ?? kindOf())
    line?.setAttribute("d", d)
    if (!offsetOf) hit?.setAttribute("d", d)
    if (label) {
      const middle = edgeMiddle(ends.from, ends.to)
      label.style.transform = `translate(${String(middle.x)}px, ${String(middle.y)}px) translate(-50%, -50%)`
    }
  }

  const touching = (ids: readonly string[]): Drawn[] => {
    const edges = new Map<string, CanvasEdge>()
    const { links } = api.index()
    for (const id of ids) {
      for (const { edge } of [...(links.get(id)?.to ?? []), ...(links.get(id)?.from ?? [])]) edges.set(edge.id, edge)
    }
    const wanted = new Set(edges.keys())
    const groups = elementsOf("node-canvas-edge", wanted)
    const labels = elementsOf("node-canvas-edge-label", wanted)
    return [...edges.values()].map((edge) => {
      const group = groups.get(edge.id)
      return {
        edge,
        line: group?.querySelector("path:not([data-edge-hit])") ?? null,
        hit: group?.querySelector("path[data-edge-hit]") ?? null,
        label: labels.get(edge.id) ?? null,
      }
    })
  }

  // Perf: a drag finds its nodes and edges once, then each frame only writes their offsets.
  let dragged: { id: string; el: HTMLElement }[] = []
  let incident: Drawn[] = []
  const showMove = (state: NodeCanvasState) => {
    const draft = state.moving
    if (draft) {
      if (moved !== draft.keys) {
        moved = draft.keys
        incident = touching(draft.keys)
        const nodes = elementsOf("node-canvas-node", new Set(draft.keys))
        dragged = draft.keys.flatMap((id) => {
          const el = nodes.get(id)
          return el ? [{ id, el }] : []
        })
        // Perf: a lift's shadow costs the GPU a repaint per node and frame, so a group moves without one.
        const lifted = dragged.length === 1
        for (const { el } of dragged) {
          el.dataset.dragging = ""
          if (lifted) el.dataset.lifted = ""
        }
      }
      const translate = `${String(draft.dx)}px ${String(draft.dy)}px`
      for (const { el } of dragged) el.style.translate = translate
      const keys = new Set(draft.keys)
      const offset = { x: draft.dx, y: draft.dy }
      for (const drawn of incident) redraw(drawn, (id) => (keys.has(id) ? offset : undefined))
      return
    }
    if (moved.length === 0) return
    const ended = dragged
    const edges = incident
    moved = []
    dragged = []
    incident = []
    // Spec: a drop commits after the draft clears, so the nodes take their stored places once the change has run.
    queueMicrotask(() => {
      for (const { id, el } of ended) {
        const node = api.index().byId.get(id)
        if (node) {
          el.style.left = `${String(node.position.x)}px`
          el.style.top = `${String(node.position.y)}px`
        }
        el.style.translate = ""
        delete el.dataset.dragging
        delete el.dataset.lifted
      }
      for (const drawn of edges) redraw(drawn)
    })
  }

  const showLasso = (state: NodeCanvasState) => {
    const next = new Set(state.lasso?.keys ?? [])
    const flipped = new Set([...lassoed, ...next].filter((id) => lassoed.has(id) !== next.has(id)))
    for (const [id, el] of elementsOf("node-canvas-node", flipped)) el.toggleAttribute("data-lassoed", next.has(id))
    lassoed = next
  }

  const showWire = (state: NodeCanvasState) => {
    const draft = state.connecting
    const line = world.querySelector('[data-slot="node-canvas-draft"]')
    if (!draft) {
      if (wired) for (const port of world.querySelectorAll("[data-connect]")) port.removeAttribute("data-connect")
      wired = null
      line?.setAttribute("d", "")
      return
    }
    if (wired?.from !== draft.from || wired.to !== draft.to) {
      wired = { from: draft.from, to: draft.to }
      for (const port of world.querySelectorAll<HTMLElement>('[data-slot="node-canvas-port"]')) {
        const role = api.wire.role(state, port.dataset.port ?? "")
        if (role) port.dataset.connect = role
        else port.removeAttribute("data-connect")
      }
    }
    const pointOf = (key: string) => {
      const port = parsePortKey(key)
      const node = port && api.index().byId.get(port.node)
      return port && node ? portPoint(node, sizeOf(state.sizes, node.id), port.side, port.port) : undefined
    }
    const from = pointOf(draft.from)
    const to = (draft.to === null ? undefined : pointOf(draft.to)) ?? { x: draft.x, y: draft.y }
    if (!from || !line) return
    const output = parsePortKey(draft.from)?.side === PortSide.output
    line.setAttribute("d", output ? edgePath(from, to, kindOf()) : edgePath(to, from, kindOf()))
  }

  return store.subscribe((_liveOnly, _delivered, changed) => {
    const state = store.get()
    if (changed.includes("moving")) showMove(state)
    if (changed.includes("lasso")) showLasso(state)
    if (changed.includes("connecting")) showWire(state)
  })
}

export { bindDecorations }
