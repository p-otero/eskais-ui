import type { MovePoint } from "@ui-sdk/core"

import type { CanvasIndex } from "@/components/ui/node-canvas-index"
import {
  inputsOf,
  outputsOf,
  type CanvasEdge,
  type CanvasGraph,
  type CanvasNode,
} from "@/components/ui/node-canvas-model"
import { stringOf } from "@/lib/narrow"

const fold = (text: string) => text.trim().toLocaleLowerCase()

/** A node by its id, or by its label when one node has it; a RangeError names the nodes otherwise. */
function findNode<Data>(graph: CanvasGraph<Data>, wanted: unknown, action: string): CanvasNode<Data> {
  const name = stringOf(wanted)
  const byId = graph.nodes.find((node) => node.id === name)
  if (byId) return byId
  const byLabel = graph.nodes.filter((node) => fold(node.label) === fold(name))
  if (byLabel.length === 1 && byLabel[0]) return byLabel[0]
  const known = graph.nodes
    .slice(0, 20)
    .map((node) => `${node.label} (${node.id})`)
    .join(", ")
  throw new RangeError(
    byLabel.length > 1
      ? `\`${action}\`: "${name}" names ${String(byLabel.length)} nodes; pass an id: ${known}.`
      : `\`${action}\` found no node "${name}". Nodes: ${known || "none"}${graph.nodes.length > 20 ? ", …" : ""}.`,
  )
}

/** An edge by its id, or by its ends as "Source -> Target" or "Source → Target". */
function findEdge(graph: CanvasGraph, wanted: unknown, action: string): CanvasEdge {
  const name = stringOf(wanted)
  const byId = graph.edges.find((edge) => edge.id === name)
  if (byId) return byId
  const [from, to] = name.split(/\s*(?:->|→)\s*/u)
  if (from !== undefined && to !== undefined) {
    const source = findNode(graph, from, action).id
    const target = findNode(graph, to, action).id
    const edge = graph.edges.find((each) => each.source === source && each.target === target)
    if (edge) return edge
  }
  throw new RangeError(`\`${action}\` found no edge "${name}"; pass its id or "Source -> Target".`)
}

type Connection = { source: string; sourcePort: string; target: string; targetPort: string }

/** Why a connection can't be made, or undefined when it can. */
function connectionProblem(index: CanvasIndex, connection: Connection): string | undefined {
  const source = index.byId.get(connection.source)
  const target = index.byId.get(connection.target)
  if (!source || !target) return "needs two nodes on the canvas"
  if (source.id === target.id) return "can't connect a node to itself"
  if (!outputsOf(source).includes(connection.sourcePort))
    return `"${source.label}" has no output "${connection.sourcePort}"`
  if (!inputsOf(target).includes(connection.targetPort))
    return `"${target.label}" has no input "${connection.targetPort}"`
  const taken = (index.links.get(source.id)?.to ?? []).some(
    ({ node, edge }) =>
      node === target.id &&
      (edge.sourcePort ?? outputsOf(source)[0] ?? "") === connection.sourcePort &&
      (edge.targetPort ?? inputsOf(target)[0] ?? "") === connection.targetPort,
  )
  return taken ? `"${source.label}" is already connected to "${target.label}"` : undefined
}

function uniqueId(base: string, taken: (id: string) => boolean) {
  const slug =
    fold(base)
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/gu, "") || "node"
  if (!taken(slug)) return slug
  for (let at = 2; ; at += 1) {
    const id = `${slug}-${String(at)}`
    if (!taken(id)) return id
  }
}

function withEdge<Data>(graph: CanvasGraph<Data>, connection: Connection): CanvasGraph<Data> {
  const ids = new Set(graph.edges.map((edge) => edge.id))
  const id = uniqueId(`${connection.source}-${connection.target}`, (each) => ids.has(each))
  return { nodes: graph.nodes, edges: [...graph.edges, { id, ...connection }] }
}

function withNode<Data>(graph: CanvasGraph<Data>, node: Omit<CanvasNode<Data>, "id"> & { id?: string }) {
  const ids = new Set(graph.nodes.map((each) => each.id))
  const id = node.id !== undefined && !ids.has(node.id) ? node.id : uniqueId(node.label, (each) => ids.has(each))
  return { graph: { nodes: [...graph.nodes, { ...node, id }], edges: graph.edges }, id }
}

function withoutNodes<Data>(graph: CanvasGraph<Data>, ids: ReadonlySet<string>): CanvasGraph<Data> {
  return {
    nodes: graph.nodes.filter((node) => !ids.has(node.id)),
    edges: graph.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)),
  }
}

function withoutEdges<Data>(graph: CanvasGraph<Data>, ids: ReadonlySet<string>): CanvasGraph<Data> {
  return { nodes: graph.nodes, edges: graph.edges.filter((edge) => !ids.has(edge.id)) }
}

/** The graph with new positions for the nodes whose point changed; the same graph when none did. */
function withPositions<Data>(graph: CanvasGraph<Data>, positions: Readonly<Partial<Record<string, MovePoint>>>) {
  const nodes = graph.nodes.map((node) => {
    const point = positions[node.id]
    if (!point || (point.x === node.position.x && point.y === node.position.y)) return node
    return { ...node, position: { x: point.x, y: point.y } }
  })
  return nodes.some((node, at) => node !== graph.nodes[at]) ? { nodes, edges: graph.edges } : graph
}

function positionsOf(graph: CanvasGraph): Record<string, MovePoint> {
  const positions: Record<string, MovePoint> = {}
  for (const node of graph.nodes) positions[node.id] = node.position
  return positions
}

export {
  connectionProblem,
  findEdge,
  findNode,
  positionsOf,
  withEdge,
  withNode,
  withPositions,
  withoutEdges,
  withoutNodes,
}
export type { Connection }
