"use client"

import { dataLabelsOf, type Resource } from "@eskais/app-sdk"
import { useLabels, useLocalized } from "@eskais/app-sdk/react"
import { useResourceFeed } from "@eskais/app-sdk/live/react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

import { orderStatus, type Order } from "./schemas"

export function RecentOrders({ resource, customerId }: { resource: Resource<Order, number>; customerId: number }) {
  const orders = useLocalized(resource)
  const labels = useLabels(dataLabelsOf, orders)
  const feed = useResourceFeed(orders, { filter: { customerId }, size: 5 })
  const statuses = useLocalized(orderStatus)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{orders.label(2)}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-items">
        {feed.isLoading ? <p className="text-body-sm text-muted-foreground">{labels.loading}</p> : null}
        {!feed.isLoading && feed.rows.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{labels.empty(orders.label(2))}</p>
        ) : null}
        <ul className="flex flex-col gap-items">
          {feed.rows.map((order) => (
            <li key={order.id} className="flex items-baseline justify-between gap-inline text-body-sm">
              <span className="font-mono">{order.number}</span>
              <span className="text-muted-foreground">{statuses.label(order.status)}</span>
            </li>
          ))}
        </ul>
        {feed.hasMore ? (
          <Button variant="outline" size="sm" loading={feed.isLoadingMore} onClick={feed.loadMore}>
            {labels.loadMore}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
