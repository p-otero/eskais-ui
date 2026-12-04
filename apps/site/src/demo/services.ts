import {
  ErrorReason,
  memoryService,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  type MemoryService,
} from "@eskais/app-sdk"

import {
  country,
  customer,
  CustomerStatus,
  order,
  OrderStatus,
  product,
  seedCountries,
  seedProducts,
  type Order,
} from "./schemas"

const minute = 60_000
const customerCount = 40
const orderCount = 160
const firstOrderNumber = 1000

const statuses = [
  OrderStatus.pending,
  OrderStatus.pending,
  OrderStatus.paid,
  OrderStatus.paid,
  OrderStatus.shipped,
  OrderStatus.shipped,
  OrderStatus.shipped,
  OrderStatus.cancelled,
]

const startedAt = Date.now()

export const countryService = memoryService(country, { rows: seedCountries })

export const customerService = memoryService(customer, {
  seed: 11,
  count: customerCount,
  latency: [60, 220],
  now: new Date(startedAt),
  generate: {
    countryId: (rng) => rng.pick(seedCountries).id,
    taxId: (rng) => (rng.bool(0.6) ? `B${String(rng.int(10_000_000, 99_999_999))}` : undefined),
    status: (rng) => (rng.bool(0.9) ? CustomerStatus.active : CustomerStatus.blocked),
  },
})

export const productService = memoryService(product, {
  rows: seedProducts,
  latency: [60, 200],
})

function rejectStaleUpdates<T extends { updatedAt: string }, Id>(service: MemoryService<T, Id>): MemoryService<T, Id> {
  return {
    ...service,
    async update(id, patch, context) {
      if (context.version !== undefined) {
        const current = await service.get(id, context)
        if (current.updatedAt !== context.version)
          throw new ServiceFailure(
            serviceError(ServiceErrorKind.conflict, "The record changed since it was read.", {
              status: 409,
              reason: ErrorReason.editConflict,
              current,
            }),
          )
      }
      return service.update(id, patch, context)
    },
  }
}

const orderRows = memoryService(order, {
  seed: 23,
  count: orderCount,
  latency: [80, 300],
  now: new Date(startedAt),
  generate: {
    number: (_rng, index) => `SO-${String(firstOrderNumber + orderCount - index)}`,
    customerId: (rng) => rng.int(1, customerCount),
    total: (rng) => rng.int(25, 2_400),
    status: (rng) => rng.pick(statuses),
    placedAt: (rng, index) => new Date(startedAt - index * 3 * 60 * minute - rng.int(1, 150) * minute).toISOString(),
  },
})

export const orderService = rejectStaleUpdates(orderRows)

/** The next order as the shop's checkout would place it: a pending order from a known customer. */
export function placeOrder(): Promise<Order> {
  const rows = orderService.rows()
  const number = Math.max(firstOrderNumber, ...rows.map((row) => Number(row.number.slice(3)))) + 1
  const customerId = (number % customerCount) + 1
  return orderService.create(
    {
      number: `SO-${String(number)}`,
      customerId,
      total: 40 + ((number * 37) % 900),
      status: OrderStatus.pending,
      placedAt: new Date().toISOString(),
    },
    { signal: new AbortController().signal },
  )
}
