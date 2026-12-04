"use client"

import type { Resource } from "@eskais/app-sdk"
import { useLabels, useLocalized, useResourceFeed } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

import type { Order } from "./schemas"

/**
 * A customer's orders as a feed, newest first, five at a time: the narrow-screen way to read a long history. Its
 * pages are cached per signed-in user, so switching role or account never shows the previous one's orders.
 */
export function RecentOrders({ resource, customerId }: { resource: Resource<Order, number>; customerId: number }) {
  const orders = useLocalized(resource)
  const labels = useLabels(orders)
  const feed = useResourceFeed(orders, { filter: { customerId }, size: 5 })
  const statuses = orders.columns().find((column) => column.key === "status")?.options ?? []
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
              <span className="text-muted-foreground">
                {statuses.find((option) => option.value === order.status)?.label ?? order.status}
              </span>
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
