import { RefreshCwIcon } from "lucide-react"
import { useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { SkeletonLine } from "@/components/ui/skeleton"
import { SkeletonOf } from "@/components/ui/skeleton-of"
import { Toggle } from "@/components/ui/toggle"
import type { Tone } from "@/lib/tone"

import { useSimulatedLoad } from "./use-simulated-load"

type Order = { customer: string; number: string; total: number; status: string; tone: Tone; items: string }

const orders: Order[] = [
  {
    customer: "Lucía Herrera",
    number: "4821",
    total: 1284.5,
    status: "Paid",
    tone: "success",
    items: "3 chairs, 1 table",
  },
  { customer: "Tomás Ibarra", number: "4822", total: 312, status: "Pending", tone: "warning", items: "1 lamp" },
  { customer: "Ana Ruiz", number: "4823", total: 89.9, status: "Shipped", tone: "info", items: "2 cushions" },
  { customer: "Marco Vidal", number: "4824", total: 2450, status: "Refunded", tone: "neutral", items: "1 sofa" },
]

/** The record the outline is drawn from while the real one loads: typical lengths, no media to fetch. */
const sampleOrder: Order = {
  customer: "Customer name",
  number: "0000",
  total: 1000,
  status: "Status",
  tone: "neutral",
  items: "2 chairs, 1 table",
}

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" })
const initials = (name: string) =>
  name
    .split(" ")
    .map((word) => word[0])
    .join("")

function OrderCard({ order, detailed = false }: { order: Order; detailed?: boolean }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex items-center gap-items">
          <Avatar size="lg">
            <AvatarFallback>{initials(order.customer)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <CardTitle>{order.customer}</CardTitle>
            <CardDescription>Order {order.number}</CardDescription>
          </div>
        </div>
      </CardHeader>
      {detailed ? (
        <CardContent>
          <p className="text-body-sm text-muted-foreground">
            {order.items}. Delivery on Friday morning; call before going up.
          </p>
        </CardContent>
      ) : null}
      <CardFooter className="justify-between">
        <span className="text-title-sm tabular-nums">{money.format(order.total)}</span>
        <Badge tone={order.tone}>{order.status}</Badge>
      </CardFooter>
    </Card>
  )
}

function OrderRow({ order }: { order: Order }) {
  return (
    <div className="flex flex-col gap-inline px-inset-item py-inset-item">
      <span className="text-body">
        {order.customer} · {order.items}
      </span>
      <span className="text-caption text-muted-foreground">
        Order {order.number} · {money.format(order.total)}
      </span>
    </div>
  )
}

function SkeletonOfDemo({ delay = 1400 }: { delay?: number }) {
  const [reloads, setReloads] = useState(1)
  const [detailed, setDetailed] = useState(false)
  const loading = useSimulatedLoad(reloads, delay)
  const order = loading ? sampleOrder : orders[0]!
  return (
    <div className="flex flex-col gap-group">
      <div className="flex flex-wrap items-center gap-items">
        <Button
          variant="outline"
          onClick={() => {
            setReloads((count) => count + 1)
          }}
        >
          <RefreshCwIcon />
          Reload
        </Button>
        <Toggle variant="outline" pressed={detailed} onPressedChange={setDetailed}>
          Detailed card
        </Toggle>
      </div>
      <div className="grid grid-cols-2 gap-section narrow:grid-cols-1">
        <figure className="flex min-w-0 flex-col gap-items">
          <SkeletonOf loading label="Loading order">
            <OrderCard order={sampleOrder} detailed={detailed} />
          </SkeletonOf>
          <figcaption className="text-caption text-muted-foreground">The outline, drawn from the card</figcaption>
        </figure>
        <figure className="flex min-w-0 flex-col gap-items">
          <SkeletonOf loading={loading} label="Loading order">
            <OrderCard order={order} detailed={detailed} />
          </SkeletonOf>
          <figcaption className="text-caption text-muted-foreground">The card, loading on Reload</figcaption>
        </figure>
      </div>
      <div className="grid grid-cols-2 gap-section narrow:grid-cols-1">
        <figure className="flex min-w-0 flex-col gap-items">
          <div aria-busy={loading || undefined} className="flex flex-col rounded-surface border">
            {orders.map((row) =>
              loading ? (
                <div key={row.number} aria-hidden className="flex flex-col gap-inline px-inset-item py-inset-item">
                  <div className="text-body">
                    <SkeletonLine className="w-2/3 max-w-80" />
                  </div>
                  <div className="text-caption">
                    <SkeletonLine className="w-1/3 max-w-40" />
                  </div>
                </div>
              ) : (
                <OrderRow key={row.number} order={row} />
              ),
            )}
          </div>
          <figcaption className="text-caption text-muted-foreground">Before: ServerList's generic lines</figcaption>
        </figure>
        <figure className="flex min-w-0 flex-col gap-items">
          <div className="rounded-surface border">
            <SkeletonOf loading={loading} label="Loading orders" className="flex flex-col">
              {orders.map((row) => (
                <OrderRow key={row.number} order={loading ? sampleOrder : row} />
              ))}
            </SkeletonOf>
          </div>
          <figcaption className="text-caption text-muted-foreground">After: the rows' own outline</figcaption>
        </figure>
      </div>
    </div>
  )
}

export { OrderCard, orders, sampleOrder, SkeletonOfDemo }
export type { Order }
