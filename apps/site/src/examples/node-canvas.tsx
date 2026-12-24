import { BellIcon, BoxIcon, CreditCardIcon, ShoppingCartIcon, TimerIcon, type LucideIcon } from "lucide-react"
import { useState } from "react"

import { NodeCanvas, type CanvasGraph, type CanvasNode } from "@/components/ui/node-canvas"

const icons: Record<string, LucideIcon> = {
  placed: ShoppingCartIcon,
  stock: BoxIcon,
  pay: CreditCardIcon,
  backorder: TimerIcon,
  notify: BellIcon,
}

const orderFlow: CanvasGraph = {
  nodes: [
    { id: "placed", label: "Order placed", description: "Storefront checkout", position: { x: 0, y: 96 }, inputs: [] },
    {
      id: "stock",
      label: "Check stock",
      description: "Warehouse, Lyon",
      position: { x: 272, y: 16 },
      outputs: ["in", "out"],
    },
    { id: "notify", label: "Notify customer", description: "Email and push", position: { x: 272, y: 192 } },
    { id: "pay", label: "Charge card", description: "Captures the total", position: { x: 560, y: -48 } },
    { id: "backorder", label: "Back-order", description: "Waits for the supplier", position: { x: 560, y: 80 } },
  ],
  edges: [
    { id: "e1", source: "placed", target: "stock" },
    { id: "e2", source: "stock", sourcePort: "in", target: "pay", label: "In stock" },
    { id: "e3", source: "stock", sourcePort: "out", target: "backorder", label: "Out of stock" },
    { id: "e4", source: "placed", target: "notify" },
  ],
}

function Step({ node }: { node: CanvasNode }) {
  const Icon = icons[node.id] ?? BoxIcon
  return (
    <span className="flex min-w-0 items-center gap-inline">
      <span className="grid size-8 shrink-0 place-items-center rounded-(--control-radius) bg-info-soft text-info-soft-foreground">
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-body-sm font-medium">{node.label}</span>
        <span className="truncate text-caption text-muted-foreground">{node.description}</span>
      </span>
    </span>
  )
}

const renderStep = (node: CanvasNode) => <Step node={node} />

export default function NodeCanvasDemo() {
  const [graph, setGraph] = useState(orderFlow)
  return (
    <NodeCanvas
      label="Order flow"
      value={graph}
      onValueChange={setGraph}
      renderNode={renderStep}
      canConnect={({ target }) => (target === "placed" ? "an order starts the flow" : true)}
      className="h-112 w-full"
    />
  )
}
