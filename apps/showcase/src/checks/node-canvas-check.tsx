import { useState } from "react"

import { EdgeKind, NodeCanvas, type CanvasGraph } from "@/components/ui/node-canvas"
import { orderFlow, orderFlowConnects, renderStep } from "../sections/node-canvas-demo"

const params = new URLSearchParams(location.search)
const count = Number(params.get("nodes") ?? 0)
const dir = params.get("dir") ?? undefined
const kind = Object.values(EdgeKind).find((name) => name === params.get("kind")) ?? EdgeKind.bezier

function gridGraph(total: number): CanvasGraph {
  const columns = Math.ceil(Math.sqrt(2 * total))
  const nodes = Array.from({ length: total }, (_, at) => ({
    id: `n${String(at)}`,
    label: `Node ${String(at + 1)}`,
    position: { x: (at % columns) * 220, y: Math.floor(at / columns) * 120 },
  }))
  const edges = nodes.flatMap((node, at) =>
    at + columns < total ? [{ id: `e${String(at)}`, source: node.id, target: `n${String(at + columns)}` }] : [],
  )
  return { nodes, edges }
}

const seed = count > 0 ? gridGraph(count) : orderFlow
const selected = seed.nodes.slice(0, Number(params.get("selected") ?? 0)).map((node) => node.id)

/** The canvas in one page: the order flow, or a grid of `?nodes=` nodes for the benchmark, at the edge kind given. */
function NodeCanvasCheck() {
  const [graph, setGraph] = useState(seed)
  return (
    <main dir={dir} className="flex h-dvh flex-col bg-background p-inset-surface">
      <NodeCanvas
        label="Order workflow"
        value={graph}
        onValueChange={setGraph}
        defaultSelected={selected}
        renderNode={count > 0 ? undefined : renderStep}
        canConnect={count > 0 ? undefined : orderFlowConnects}
        edgeKind={kind}
        readOnly={params.has("readonly")}
        {...(count > 0 ? { defaultViewport: { x: 24, y: 24, zoom: 1 } } : {})}
        className="min-h-0 flex-1"
      />
      {count === 0 && (
        <output hidden data-testid="graph">
          {JSON.stringify(graph)}
        </output>
      )}
    </main>
  )
}

export { NodeCanvasCheck }
