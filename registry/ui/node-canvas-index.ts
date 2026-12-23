import {
  boxOf,
  edgeEnds,
  overlaps,
  sizeOf,
  type CanvasBox,
  type CanvasEdge,
  type CanvasNode,
  type CanvasPoint,
  type CanvasSize,
} from "@/components/ui/node-canvas-model"

// Perf: nodes and edges sit in square cells of the canvas, so finding what's in view reads the cells it covers, not
// every node and edge.
const CELL = 512
// Perf: an edge sits in the cells its curve, its wide hit path and its label can reach, so a query never misses it.
const EDGE_REACH = 48

type Link = { node: string; edge: CanvasEdge }
type Links = { to: Link[]; from: Link[] }
type EdgeSpot = { edge: CanvasEdge; from: CanvasPoint; to: CanvasPoint }

type CanvasIndex = {
  byId: ReadonlyMap<string, CanvasNode>
  order: ReadonlyMap<string, number>
  /** For every node, the edges it sends out and takes in, with the node at their other end, in edge order. */
  links: ReadonlyMap<string, Links>
  /** The ids of the nodes in the cells a box covers, each once, in the order of `nodes`. */
  nodesWithin: (box: CanvasBox) => string[]
  /** The edges whose bounds overlap a box, with their ends, in the order of `edges`. */
  edgesWithin: (box: CanvasBox) => EdgeSpot[]
}

const cellKey = (column: number, row: number) => `${String(column)}:${String(row)}`

function cellsOf(box: CanvasBox, visit: (key: string) => void) {
  const [left, right] = [Math.floor(box.left / CELL), Math.floor(box.right / CELL)]
  const [top, bottom] = [Math.floor(box.top / CELL), Math.floor(box.bottom / CELL)]
  for (let column = left; column <= right; column += 1) {
    for (let row = top; row <= bottom; row += 1) visit(cellKey(column, row))
  }
}

function createCells() {
  const cells = new Map<string, Set<string>>()
  return {
    add: (id: string, box: CanvasBox) => {
      cellsOf(box, (key) => {
        const cell = cells.get(key)
        if (cell) cell.add(id)
        else cells.set(key, new Set([id]))
      })
    },
    remove: (id: string, box: CanvasBox) => {
      cellsOf(box, (key) => cells.get(key)?.delete(id))
    },
    within: (box: CanvasBox, found: Set<string>) => {
      cellsOf(box, (key) => {
        for (const id of cells.get(key) ?? []) found.add(id)
      })
    },
    clear: () => {
      cells.clear()
    },
  }
}

function nodesChangedInPlace(before: readonly CanvasNode[], after: readonly CanvasNode[]) {
  if (before.length !== after.length) return undefined
  const changed: CanvasNode[] = []
  for (let at = 0; at < after.length; at += 1) {
    const [was, is] = [before[at], after[at]]
    if (was === is) continue
    if (was?.id !== is?.id || !is) return undefined
    changed.push(is)
  }
  return changed
}

const edgesAppendedTo = (before: readonly CanvasEdge[], after: readonly CanvasEdge[]) =>
  after.length >= before.length && before.every((item, at) => after[at] === item)
    ? after.slice(before.length)
    : undefined

function remeasuredIn(before: ReadonlyMap<string, CanvasSize>, after: ReadonlyMap<string, CanvasSize>) {
  const resized = new Set<string>()
  if (before === after) return resized
  for (const [id, size] of after) if (before.get(id) !== size) resized.add(id)
  return resized
}

/**
 * The canvas's index of the latest graph and sizes: nodes by id and place, the edges of each node, and where each
 * edge runs. When a change keeps every node in its place and only adds edges at the end, as a drag, a resize or a
 * new connection do, it updates only what changed; any other change builds it again.
 */
function createCanvasIndex() {
  let nodes: readonly CanvasNode[] = []
  let edges: readonly CanvasEdge[] = []
  let sizes: ReadonlyMap<string, CanvasSize> = new Map()
  let current: CanvasIndex | undefined
  const byId = new Map<string, CanvasNode>()
  const order = new Map<string, number>()
  const links = new Map<string, Links>()
  const edgeOrder = new Map<string, number>()
  const spots = new Map<string, { spot: EdgeSpot; box: CanvasBox }>()
  const nodeCells = createCells()
  const edgeCells = createCells()

  const linksOf = (id: string) => {
    const found = links.get(id)
    if (found) return found
    const made: Links = { to: [], from: [] }
    links.set(id, made)
    return made
  }
  const nodeBox = (node: CanvasNode) => boxOf(node, sizeOf(sizes, node.id))

  const unplaceEdge = (id: string) => {
    const placed = spots.get(id)
    if (!placed) return
    spots.delete(id)
    edgeCells.remove(id, placed.box)
  }
  const placeEdge = (edge: CanvasEdge) => {
    unplaceEdge(edge.id)
    const ends = edgeEnds(edge, byId, sizes)
    if (!ends) return
    const box = {
      left: Math.min(ends.from.x, ends.to.x) - EDGE_REACH,
      top: Math.min(ends.from.y, ends.to.y) - EDGE_REACH,
      right: Math.max(ends.from.x, ends.to.x) + EDGE_REACH,
      bottom: Math.max(ends.from.y, ends.to.y) + EDGE_REACH,
    }
    spots.set(edge.id, { spot: { edge, ...ends }, box })
    edgeCells.add(edge.id, box)
  }
  const addEdges = (added: readonly CanvasEdge[], from: number) => {
    added.forEach((edge, at) => {
      edgeOrder.set(edge.id, from + at)
      linksOf(edge.source).to.push({ node: edge.target, edge })
      linksOf(edge.target).from.push({ node: edge.source, edge })
      placeEdge(edge)
    })
  }

  const rebuild = (next: readonly CanvasNode[], nextEdges: readonly CanvasEdge[]) => {
    for (const map of [byId, order, links, edgeOrder, spots]) map.clear()
    nodeCells.clear()
    edgeCells.clear()
    next.forEach((node, at) => {
      byId.set(node.id, node)
      order.set(node.id, at)
      nodeCells.add(node.id, nodeBox(node))
    })
    addEdges(nextEdges, 0)
  }

  const update = (next: readonly CanvasNode[], nextEdges: readonly CanvasEdge[], nextSizes: typeof sizes) => {
    const changed = nodesChangedInPlace(nodes, next)
    const added = edgesAppendedTo(edges, nextEdges)
    if (current === undefined || !changed || !added) {
      sizes = nextSizes
      rebuild(next, nextEdges)
      return
    }
    const moved = remeasuredIn(sizes, nextSizes)
    for (const node of changed) moved.add(node.id)
    for (const id of moved) {
      const was = byId.get(id)
      if (was) nodeCells.remove(id, nodeBox(was))
    }
    sizes = nextSizes
    for (const node of changed) byId.set(node.id, node)
    for (const id of moved) {
      const is = byId.get(id)
      if (is) nodeCells.add(id, nodeBox(is))
    }
    const redrawn = new Map<string, CanvasEdge>()
    for (const id of moved) {
      const own = links.get(id)
      for (const link of [...(own?.to ?? []), ...(own?.from ?? [])]) redrawn.set(link.edge.id, link.edge)
    }
    for (const edge of redrawn.values()) placeEdge(edge)
    addEdges(added, edges.length)
  }

  const nodesWithin = (box: CanvasBox) => {
    const found = new Set<string>()
    nodeCells.within(box, found)
    return [...found].toSorted((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
  }
  const edgesWithin = (box: CanvasBox) => {
    const found = new Set<string>()
    edgeCells.within(box, found)
    const within: EdgeSpot[] = []
    for (const id of [...found].toSorted((a, b) => (edgeOrder.get(a) ?? 0) - (edgeOrder.get(b) ?? 0))) {
      const placed = spots.get(id)
      if (placed && overlaps(placed.box, box)) within.push(placed.spot)
    }
    return within
  }

  return (next: readonly CanvasNode[], nextEdges: readonly CanvasEdge[], nextSizes: typeof sizes): CanvasIndex => {
    if (current && next === nodes && nextEdges === edges && nextSizes === sizes) return current
    update(next, nextEdges, nextSizes)
    nodes = next
    edges = nextEdges
    current = { byId, order, links, nodesWithin, edgesWithin }
    return current
  }
}

/**
 * The part of the canvas worth rendering for a view: what's in it and half a view more on every side, snapped to whole
 * cells so panning renders again only when it crosses one.
 */
function windowOf(view: CanvasBox): CanvasBox {
  const marginX = Math.max(CELL, (view.right - view.left) / 2)
  const marginY = Math.max(CELL, (view.bottom - view.top) / 2)
  return {
    left: Math.floor((view.left - marginX) / CELL) * CELL,
    top: Math.floor((view.top - marginY) / CELL) * CELL,
    right: Math.ceil((view.right + marginX) / CELL) * CELL,
    bottom: Math.ceil((view.bottom + marginY) / CELL) * CELL,
  }
}

const windowKey = (box: CanvasBox) =>
  `${String(box.left)},${String(box.top)},${String(box.right)},${String(box.bottom)}`

function parseWindowKey(key: string): CanvasBox {
  const [left = 0, top = 0, right = 0, bottom = 0] = key.split(",").map(Number)
  return { left, top, right, bottom }
}

export { createCanvasIndex, parseWindowKey, windowKey, windowOf }
export type { CanvasIndex, EdgeSpot, Link, Links }
