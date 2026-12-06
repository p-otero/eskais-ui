import { memoryService, type ResourceService } from "@eskais/app-sdk"

import { country, customer, order, orderLine, product, seedCountries, seedProducts } from "./schemas"
import { purchaseOrderService } from "./purchasing-backend"
import { assignable } from "./team"
import { withLiveEvents } from "./work-backend"

declare global {
  var backendCalls: Map<string, number> | undefined
  var backend: ReturnType<typeof createBackend> | undefined
}

export const backendCalls = (globalThis.backendCalls ??= new Map<string, number>())

// Spec: counts every call, so the Next.js check can show a page reads each relation once, never once per row.
function counted<T, Id>(name: string, service: ResourceService<T, Id>): ResourceService<T, Id> {
  const bump = (method: string) =>
    backendCalls.set(`${name}.${method}`, (backendCalls.get(`${name}.${method}`) ?? 0) + 1)
  return {
    ...service,
    list: (query, context) => {
      bump("list")
      return service.list(query, context)
    },
    get: (id, context) => {
      bump("get")
      return service.get(id, context)
    },
    getMany: (ids, context) => {
      bump("getMany")
      return service.getMany!(ids, context)
    },
  }
}

// Spec: the backend the server calls directly. In a real app these call the database or an internal API; the
// browser reaches them only through the route handlers in `app/api`. Next.js builds pages and route handlers into
// bundles of their own, each with its copy of this module, so the in-memory data lives on `globalThis` and both see
// the same rows.
const productRows = memoryService(product, { rows: seedProducts })

const createBackend = () => ({
  countries: counted("countries", memoryService(country, { rows: seedCountries })),
  customers: counted(
    "customers",
    memoryService(customer, {
      seed: 7,
      count: 300,
      generate: { countryId: (rng) => rng.pick(seedCountries).id },
    }),
  ),
  orders: withLiveEvents(
    counted(
      "orders",
      memoryService(order, {
        seed: 7,
        count: 2000,
        generate: {
          number: (_rng, index) => `PO-${String(1001 + index)}`,
          customerId: (_rng, index) => (index % 300) + 1,
          assigneeId: (rng) => rng.pick([null, ...assignable.map((member) => member.id)]),
          cancelReason: () => undefined,
        },
      }),
    ),
  ),
  products: counted("products", productRows),
  purchaseOrders: purchaseOrderService(() => productRows.rows()),
  orderLines: counted(
    "order-lines",
    memoryService(orderLine, {
      seed: 7,
      count: 6000,
      generate: {
        orderId: (_rng, index) => (index % 2000) + 1,
        productId: (rng) => rng.pick(seedProducts).id,
        quantity: (rng) => rng.int(1, 6),
      },
    }),
  ),
})

export const backend = (globalThis.backend ??= createBackend())
