import { memoryService, type WritableService } from "@eskais/app-sdk"

import { purchaseOrderService } from "./purchasing-backend"
import { country, customer, product, seedCountries, seedProducts, storedOrder, storedOrderLine } from "./schemas"
import { assignable } from "./team"
import { withLiveEvents } from "./work-backend"

declare global {
  var backendCalls: Map<string, number> | undefined
  var backend: ReturnType<typeof createBackend> | undefined
}

export const backendCalls = (globalThis.backendCalls ??= new Map<string, number>())

// Spec: counts every call, so the Next.js check can show a page reads each relation once, never once per row.
function counted<T, Id>(name: string, service: WritableService<T, Id>): WritableService<T, Id> {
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

function joined<T, Id, Extra extends object>(
  service: WritableService<T, Id>,
  extra: (row: T) => Extra,
): WritableService<T & Extra, Id> {
  const withExtra = (row: T): T & Extra => ({ ...row, ...extra(row) })
  return {
    ...service,
    list: async (query, context) => {
      const page = await service.list(query, context)
      return { ...page, items: page.items.map(withExtra) }
    },
    get: async (id, context) => withExtra(await service.get(id, context)),
    getMany: async (ids, context) => (await service.getMany!(ids, context)).map(withExtra),
    create: async (input, context) => withExtra(await service.create(input, context)),
    update: async (id, patch, context) => withExtra(await service.update(id, patch, context)),
  }
}

// Spec: the backend the server calls directly. In a real app these call the database or an internal API; the
// browser reaches them only through the route handlers in `app/api`. Next.js builds pages and route handlers into
// bundles of their own, each with its copy of this module, so the in-memory data lives on `globalThis` and both see
// the same rows.
const productRows = memoryService(product, { rows: seedProducts })

const customerRows = memoryService(customer, {
  seed: 7,
  count: 300,
  generate: { countryId: (rng) => rng.pick(seedCountries).id },
})

function countryOf(customerId: number): string | null {
  const found = customerRows.rows().find((row) => row.id === customerId)
  return seedCountries.find((row) => row.id === found?.countryId)?.name ?? null
}

const priceOf = (productId: number) => productRows.rows().find((row) => row.id === productId)?.price ?? null

const createBackend = () => ({
  countries: counted("countries", memoryService(country, { rows: seedCountries })),
  customers: counted("customers", customerRows),
  orders: withLiveEvents(
    counted(
      "orders",
      joined(
        memoryService(storedOrder, {
          seed: 7,
          count: 2000,
          generate: {
            number: (_rng, index) => `PO-${String(1001 + index)}`,
            customerId: (_rng, index) => (index % 300) + 1,
            assigneeId: (rng) => rng.pick([null, ...assignable.map((member) => member.id)]),
            cancelReason: () => undefined,
          },
        }),
        ({ customerId }) => ({ country: countryOf(customerId) }),
      ),
    ),
  ),
  products: counted("products", productRows),
  purchaseOrders: purchaseOrderService(() => productRows.rows()),
  orderLines: counted(
    "order-lines",
    joined(
      memoryService(storedOrderLine, {
        seed: 7,
        count: 6000,
        generate: {
          orderId: (_rng, index) => (index % 2000) + 1,
          productId: (rng) => rng.pick(seedProducts).id,
          quantity: (rng) => rng.int(1, 6),
        },
      }),
      ({ productId }) => ({ price: priceOf(productId) }),
    ),
  ),
})

export const backend = (globalThis.backend ??= createBackend())
