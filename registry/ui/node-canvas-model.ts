/** How an edge is drawn between its ports. */
const EdgeKind = { bezier: "bezier", step: "step", straight: "straight" } as const
type EdgeKind = (typeof EdgeKind)[keyof typeof EdgeKind]

/** Which side of a node a port sits on: inputs take edges in, outputs send them out. */
const PortSide = { input: "input", output: "output" } as const
type PortSide = (typeof PortSide)[keyof typeof PortSide]

type CanvasPoint = { x: number; y: number }
type CanvasBox = { left: number; top: number; right: number; bottom: number }

/** One node: plain data, so a backend can store it. `label` names it for people, screen readers and agents. */
type CanvasNode<Data = unknown> = {
  id: string
  /** Its top left corner, in canvas pixels. */
  position: CanvasPoint
  label: string
  description?: string
  /** Anything your `renderNode` reads. */
  data?: Data
  /** The ports edges come in through, top to bottom. @defaultValue ["in"] */
  inputs?: readonly string[]
  /** The ports edges leave from, top to bottom. @defaultValue ["out"] */
  outputs?: readonly string[]
}

/** One connection, from an output port of `source` to an input port of `target`. */
type CanvasEdge = {
  id: string
  source: string
  target: string
  /** @defaultValue the source's first output */
  sourcePort?: string
  /** @defaultValue the target's first input */
  targetPort?: string
  label?: string
  kind?: EdgeKind
}

/** A whole canvas as plain data: what `value`, `defaultValue` and `onValueChange` carry. */
type CanvasGraph<Data = unknown> = { nodes: readonly CanvasNode<Data>[]; edges: readonly CanvasEdge[] }

type CanvasSize = { width: number; height: number }

const DEFAULT_INPUTS: readonly string[] = ["in"]
const DEFAULT_OUTPUTS: readonly string[] = ["out"]
const DEFAULT_NODE_SIZE: CanvasSize = { width: 192, height: 60 }

const inputsOf = (node: CanvasNode) => node.inputs ?? DEFAULT_INPUTS
const outputsOf = (node: CanvasNode) => node.outputs ?? DEFAULT_OUTPUTS

// Spec: the unit separator can't appear in an id a person types, so it joins a node and a port into one key.
const PORT_JOIN = "\u001f"
const portKey = (node: string, side: PortSide, port: string) => `${node}${PORT_JOIN}${side}${PORT_JOIN}${port}`
function parsePortKey(key: string): { node: string; side: PortSide; port: string } | undefined {
  const [node, side, port] = key.split(PORT_JOIN)
  if (node === undefined || port === undefined) return undefined
  if (side !== PortSide.input && side !== PortSide.output) return undefined
  return { node, side, port }
}

function sizeOf(sizes: ReadonlyMap<string, CanvasSize>, id: string) {
  return sizes.get(id) ?? DEFAULT_NODE_SIZE
}

function boxOf(node: CanvasNode, size: CanvasSize, offset?: CanvasPoint): CanvasBox {
  const x = node.position.x + (offset?.x ?? 0)
  const y = node.position.y + (offset?.y ?? 0)
  return { left: x, top: y, right: x + size.width, bottom: y + size.height }
}

/** Where a port sits on the canvas: inputs spread down the left edge, outputs down the right, in any direction. */
function portPoint(node: CanvasNode, size: CanvasSize, side: PortSide, port: string, offset?: CanvasPoint) {
  const ports = side === PortSide.input ? inputsOf(node) : outputsOf(node)
  const at = Math.max(0, ports.indexOf(port))
  const box = boxOf(node, size, offset)
  return {
    x: side === PortSide.input ? box.left : box.right,
    y: box.top + (size.height * (at + 1)) / (ports.length + 1),
  }
}

/** Where an edge starts and ends, with any node that is being dragged moved by its offset. */
function edgeEnds(
  edge: CanvasEdge,
  byId: ReadonlyMap<string, CanvasNode>,
  sizes: ReadonlyMap<string, CanvasSize>,
  offsetOf?: (id: string) => CanvasPoint | undefined,
) {
  const source = byId.get(edge.source)
  const target = byId.get(edge.target)
  if (!source || !target) return undefined
  const sourcePort = edge.sourcePort ?? outputsOf(source)[0] ?? ""
  const targetPort = edge.targetPort ?? inputsOf(target)[0] ?? ""
  return {
    from: portPoint(source, sizeOf(sizes, source.id), PortSide.output, sourcePort, offsetOf?.(source.id)),
    to: portPoint(target, sizeOf(sizes, target.id), PortSide.input, targetPort, offsetOf?.(target.id)),
  }
}

const portShare = (count: number, at: number) => `${String((100 * (at + 1)) / (count + 1))}%`

const round = (value: number) => Math.round(value * 10) / 10

function edgePath(from: CanvasPoint, to: CanvasPoint, kind: EdgeKind) {
  const [x1, y1, x2, y2] = [round(from.x), round(from.y), round(to.x), round(to.y)]
  if (kind === EdgeKind.straight) return `M${String(x1)} ${String(y1)}L${String(x2)} ${String(y2)}`
  if (kind === EdgeKind.step) {
    const middle = round(x2 > x1 + 24 ? (x1 + x2) / 2 : x1 + 24)
    if (x2 > x1 + 24) {
      return `M${String(x1)} ${String(y1)}H${String(middle)}V${String(y2)}H${String(x2)}`
    }
    const turn = round((y1 + y2) / 2)
    return `M${String(x1)} ${String(y1)}H${String(middle)}V${String(turn)}H${String(x2 - 24)}V${String(y2)}H${String(x2)}`
  }
  const pull = round(Math.max(48, Math.abs(x2 - x1) / 2))
  return `M${String(x1)} ${String(y1)}C${String(x1 + pull)} ${String(y1)} ${String(x2 - pull)} ${String(y2)} ${String(x2)} ${String(y2)}`
}

/** Where an edge's label sits: halfway between its ends, which every kind of edge passes through. */
const edgeMiddle = (from: CanvasPoint, to: CanvasPoint): CanvasPoint => ({
  x: (from.x + to.x) / 2,
  y: (from.y + to.y) / 2,
})

function unionOf(boxes: Iterable<CanvasBox>): CanvasBox | undefined {
  let union: CanvasBox | undefined
  for (const box of boxes) {
    union = union
      ? {
          left: Math.min(union.left, box.left),
          top: Math.min(union.top, box.top),
          right: Math.max(union.right, box.right),
          bottom: Math.max(union.bottom, box.bottom),
        }
      : box
  }
  return union
}

const overlaps = (a: CanvasBox, b: CanvasBox) =>
  a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top

export {
  DEFAULT_NODE_SIZE,
  EdgeKind,
  PortSide,
  boxOf,
  edgeEnds,
  edgeMiddle,
  edgePath,
  inputsOf,
  outputsOf,
  overlaps,
  parsePortKey,
  portKey,
  portPoint,
  portShare,
  sizeOf,
  unionOf,
}
export type { CanvasBox, CanvasEdge, CanvasGraph, CanvasNode, CanvasPoint, CanvasSize }
