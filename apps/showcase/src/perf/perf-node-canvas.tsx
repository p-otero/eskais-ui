import { useState } from "react"

import { NodeCanvas, type CanvasGraph } from "@/components/ui/node-canvas"

const COUNT = 1000
const columns = Math.ceil(Math.sqrt(2 * COUNT))
const nodes = Array.from({ length: COUNT }, (_, at) => ({
  id: `n${String(at)}`,
  label: `Step ${String(at + 1)}`,
  position: { x: (at % columns) * 240, y: Math.floor(at / columns) * 128 },
}))
const grid: CanvasGraph = {
  nodes,
  edges: nodes.flatMap((node, at) =>
    at + 1 < COUNT && (at + 1) % columns !== 0
      ? [{ id: `e${String(at)}`, source: node.id, target: `n${String(at + 1)}` }]
      : [],
  ),
}

function NodeCanvasScenario() {
  const [graph, setGraph] = useState(grid)
  return (
    <NodeCanvas
      label="Pipeline"
      value={graph}
      onValueChange={setGraph}
      defaultViewport={{ x: 24, y: 24, zoom: 1 }}
      className="min-h-0 flex-1"
    />
  )
}

export { NodeCanvasScenario }
