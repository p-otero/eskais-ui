import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SkeletonOf } from "@/components/ui/skeleton-of"
import { cssVars } from "@/lib/utils"

import { useEffectRecord } from "./use-effect-record"
import { OrderCard, orders, sampleOrder, SkeletonOfDemo, type Order } from "../sections/skeleton-of-demo"

const params = new URLSearchParams(location.search)
const count = Number(params.get("count") ?? 0)
const reserve = params.get("reserve")

function TrackedCard({ order }: { order: Order }) {
  useEffectRecord(order.number)
  return <OrderCard order={order} detailed />
}

function CardGrid() {
  const [loading, setLoading] = useState(true)
  const [screen, setScreen] = useState(0)
  return (
    <div className="flex flex-col gap-group">
      <div className="flex gap-items">
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true)
            setScreen((value) => value + 1)
          }}
        >
          Open again
        </Button>
        <Button
          onClick={() => {
            setLoading((value) => !value)
          }}
        >
          {loading ? "Arrive" : "Load"}
        </Button>
      </div>
      <div key={screen} data-testid="grid" className="grid grid-cols-4 gap-items narrow:grid-cols-1">
        {Array.from({ length: count }, (_, index) => (
          <SkeletonOf
            key={index}
            loading={loading}
            className={reserve ? "min-h-(--reserve)" : undefined}
            style={reserve ? cssVars({ "--reserve": `${reserve}px` }) : undefined}
          >
            <TrackedCard order={loading ? sampleOrder : { ...orders[index % orders.length]!, number: String(index) }} />
          </SkeletonOf>
        ))}
      </div>
      <p data-testid="below" className="text-body text-muted-foreground">
        Content below the cards, which moves if their outline takes a frame to appear.
      </p>
    </div>
  )
}

function SkeletonOfCheck() {
  return (
    <main
      dir={params.get("dir") ?? undefined}
      className="flex min-h-dvh flex-col gap-section bg-background p-inset-surface narrow:p-inline"
    >
      {count > 0 ? <CardGrid /> : <SkeletonOfDemo delay={Number(params.get("delay") ?? 1400)} />}
    </main>
  )
}

export { SkeletonOfCheck }
