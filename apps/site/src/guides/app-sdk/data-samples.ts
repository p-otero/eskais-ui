export const concurrencyCode = `import { defineResource, restService } from "@eskais/app-sdk"

export const products = defineResource<Product>()({
  key: "products",
  service: restService<Product, number>("/api/products"),
  // Updates and deletes send it as If-Match; a newer record on the server fails them with an EditConflict
  concurrency: { version: (row) => row.updatedAt },
  …
})

// app/api/products/[[...id]]/route.ts: with the resource's concurrency, the handler compares If-Match
// with the stored record and answers 412 with it, whatever service sits behind
export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(products, { service: backend.products })`

export const conflictCode = `import { conflictFields, isEditConflict, mergeConflict, ConflictChoice } from "@eskais/app-sdk"
import { useResource, useResourceMutations } from "@eskais/app-sdk/react"

const { row, version } = useResource(products, id)
const { update } = useResourceMutations(products)

try {
  await update(id, values, { version })
} catch (error) {
  if (!isEditConflict<Product>(error)) throw error
  error.current // the server's record now
  error.base // the one this edit started from
  error.mine // what it sent
  conflictFields(error) // [{ key: "price", mine: 99, theirs: 95, base: 89, changed: "both" }, …]
  await update(id, mergeConflict(error, { price: ConflictChoice.theirs }), {
    version: products.versionOf(error.current),
  })
}`

export const optimisticCode = `export const markOrderPaid = defineAction<Order>({
  id: "orders.markPaid",
  resource: orders,
  run: (target, _input, context) => setStatus(target, OrderStatus.paid, context),
  // Lists, feeds and the record show it at once; a failure puts every copy back and says so
  optimistic: (row) => ({ ...row, status: OrderStatus.paid }),
  invalidates: [customers], // refreshed after it succeeds, with the action's own resource
})

// A plain update can do the same
await update(order.id, { status: OrderStatus.paid }, { optimistic: true })`

export const actionButtonCode = `import { ActionTargetKind } from "@eskais/app-sdk"
import { ResourceActionButton } from "@/components/ui/resource-actions"

export const orders = defineResource<Order>()({
  …
  detail: {
    // One button for any action, wherever it goes: pending, off with the reason, confirm, toasts
    aside: (row) => <ResourceActionButton action={sendReminder} target={{ kind: ActionTargetKind.row, row }} />,
  },
})

<ResourceActionButton action={exportReport} /> // no target: a global action
<ResourceActionButton action={remind} target={{ kind: ActionTargetKind.rows, rows: selected }} /> // bulk`

export const feedCode = `"use client"
import { useResourceFeed } from "@eskais/app-sdk/react"

function RecentOrders({ customerId }: { customerId: number }) {
  const feed = useResourceFeed(orders, { filter: { customerId }, size: 5 })
  return (
    <>
      {feed.rows.map((order) => <OrderRow key={order.id} order={order} />)}
      {feed.hasMore ? <Button loading={feed.isLoadingMore} onClick={feed.loadMore}>{labels.loadMore}</Button> : null}
    </>
  )
}`
