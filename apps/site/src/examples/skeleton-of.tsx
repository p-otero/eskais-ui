import { useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { SkeletonOf } from "@/components/ui/skeleton-of"

type Order = { customer: string; initials: string; number: string; total: string; status: string }

const order: Order = { customer: "Lucía Herrera", initials: "LH", number: "4821", total: "€1,284.50", status: "Paid" }
const sample: Order = {
  customer: "Customer name",
  initials: "CN",
  number: "0000",
  total: "€0,000.00",
  status: "Status",
}

function OrderCard({ order: { customer, initials, number, total, status } }: { order: Order }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-items">
          <Avatar size="lg">
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <CardTitle>{customer}</CardTitle>
            <CardDescription>Order {number}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardFooter className="justify-between">
        <span className="text-title-sm tabular-nums">{total}</span>
        <Badge tone="success">{status}</Badge>
      </CardFooter>
    </Card>
  )
}

export default function SkeletonOfDemo() {
  const [loading, setLoading] = useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col gap-items">
      <SkeletonOf loading={loading} label="Loading order">
        <OrderCard order={loading ? sample : order} />
      </SkeletonOf>
      <Button
        variant="outline"
        className="self-start"
        onClick={() => {
          setLoading((value) => !value)
        }}
      >
        {loading ? "Show the order" : "Load again"}
      </Button>
    </div>
  )
}
