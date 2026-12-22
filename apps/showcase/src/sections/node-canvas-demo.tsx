import {
  BellIcon,
  BoxIcon,
  CreditCardIcon,
  PackageCheckIcon,
  RotateCcwIcon,
  ShoppingCartIcon,
  TimerIcon,
  TruckIcon,
  type LucideIcon,
} from "lucide-react"
import { useState } from "react"

import { NodeCanvas, type CanvasConnection, type CanvasGraph, type CanvasNode } from "@/components/ui/node-canvas"
import { Tone } from "@/lib/tone"

type Step = { icon: LucideIcon; tone: Tone }

const steps: Record<string, Step> = {
  trigger: { icon: ShoppingCartIcon, tone: Tone.violet },
  stock: { icon: BoxIcon, tone: Tone.info },
  pay: { icon: CreditCardIcon, tone: Tone.info },
  pack: { icon: PackageCheckIcon, tone: Tone.success },
  ship: { icon: TruckIcon, tone: Tone.success },
  wait: { icon: TimerIcon, tone: Tone.warning },
  retry: { icon: RotateCcwIcon, tone: Tone.destructive },
  notify: { icon: BellIcon, tone: Tone.neutral },
}

const tileClassName: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-neutral-soft-foreground",
  info: "bg-info-soft text-info-soft-foreground",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  destructive: "bg-destructive-soft text-destructive-soft-foreground",
  violet: "bg-violet-soft text-violet-soft-foreground",
}

const node = (
  id: string,
  label: string,
  description: string,
  step: string,
  x: number,
  y: number,
  outputs?: string[],
) => ({
  id,
  label,
  description,
  data: step,
  position: { x, y },
  ...(id === "placed" ? { inputs: [] } : {}),
  ...(outputs ? { outputs } : {}),
})

const orderFlow: CanvasGraph = {
  nodes: [
    node("placed", "Order placed", "Storefront checkout", "trigger", 0, 160),
    node("stock", "Check stock", "Warehouse, Lyon", "stock", 272, 160, ["in", "out"]),
    node("pay", "Charge card", "Captures the total", "pay", 544, 64, ["paid", "declined"]),
    node("backorder", "Back-order", "Waits for the supplier", "wait", 544, 288),
    node("retry", "Retry payment", "Three tries, a day apart", "retry", 816, 176),
    node("pack", "Pack", "Two working hours", "pack", 816, 0),
    node("ship", "Ship", "Tracked, next day", "ship", 1088, 0),
    node("notify", "Notify customer", "Email and push", "notify", 1360, 128),
  ],
  edges: [
    { id: "e1", source: "placed", target: "stock" },
    { id: "e2", source: "stock", sourcePort: "in", target: "pay", label: "In stock" },
    { id: "e3", source: "stock", sourcePort: "out", target: "backorder", label: "Out of stock" },
    { id: "e4", source: "pay", sourcePort: "paid", target: "pack" },
    { id: "e5", source: "pay", sourcePort: "declined", target: "retry", label: "Declined" },
    { id: "e6", source: "pack", target: "ship" },
    { id: "e7", source: "ship", target: "notify" },
    { id: "e8", source: "backorder", target: "notify" },
  ],
}

function StepBody({ node: { label, description, data } }: { node: CanvasNode }) {
  const step = typeof data === "string" ? steps[data] : undefined
  const Icon = step?.icon ?? BoxIcon
  return (
    <span className="flex min-w-0 items-center gap-inline">
      <span
        className={`grid size-8 shrink-0 place-items-center rounded-(--control-radius) ${tileClassName[step?.tone ?? Tone.neutral]}`}
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-body-sm font-medium text-foreground">{label}</span>
        <span className="truncate text-caption text-muted-foreground">{description}</span>
      </span>
    </span>
  )
}

const renderStep = (each: CanvasNode) => <StepBody node={each} />

const orderFlowConnects = ({ source, target }: CanvasConnection) =>
  source === "notify" || target === "placed"
    ? "the order flow starts at Order placed and ends at Notify customer"
    : true

export function NodeCanvasDemo() {
  const [graph, setGraph] = useState(orderFlow)
  return (
    <NodeCanvas
      label="Order workflow"
      value={graph}
      onValueChange={setGraph}
      renderNode={renderStep}
      canConnect={orderFlowConnects}
      className="h-112 w-full"
    />
  )
}

export { orderFlow, orderFlowConnects, renderStep }
