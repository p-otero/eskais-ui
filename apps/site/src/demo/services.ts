import { memoryService } from "@eskais/app-sdk"

import {
  country,
  customer,
  customerStatus,
  order,
  orderStatus,
  product,
  seedCountries,
  seedProducts,
  type Order,
} from "./schemas"

const minute = 60_000
const day = 24 * 60 * minute
const customerCount = 40
const orderCount = 160
const firstOrderNumber = 1000

const statuses = [
  orderStatus.values.pending,
  orderStatus.values.pending,
  orderStatus.values.paid,
  orderStatus.values.paid,
  orderStatus.values.shipped,
  orderStatus.values.shipped,
  orderStatus.values.shipped,
  orderStatus.values.cancelled,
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
    status: (rng) => (rng.bool(0.9) ? customerStatus.values.active : customerStatus.values.blocked),
    createdAt: (rng) => new Date(startedAt - rng.int(60, 460) * day).toISOString(),
    updatedAt: (rng) => new Date(startedAt - rng.int(1, 59) * day).toISOString(),
  },
})

/** The country of an order's customer, which a backend would send with the order. */
export function customerCountry(customerId: number): string | undefined {
  const countryId = customerService.rows().find((row) => row.id === customerId)?.countryId
  return seedCountries.find((entry) => entry.id === countryId)?.name
}

export const productService = memoryService(product, {
  rows: seedProducts,
  latency: [60, 200],
})

export const orderService = memoryService(order, {
  seed: 23,
  versioned: true,
  count: orderCount,
  latency: [80, 300],
  now: new Date(startedAt),
  generate: {
    number: (_rng, index) => `SO-${String(firstOrderNumber + orderCount - index)}`,
    customerId: (rng) => rng.int(1, customerCount),
    total: (rng) => rng.int(25, 2_400),
    status: (rng) => rng.pick(statuses),
    placedAt: (rng, index) => new Date(startedAt - index * 3 * 60 * minute - rng.int(1, 150) * minute).toISOString(),
    updatedAt: (rng, index) => new Date(startedAt - (index * 3 * 60 + rng.int(0, 1)) * minute).toISOString(),
  },
})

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
      status: orderStatus.values.pending,
      placedAt: new Date().toISOString(),
    },
    { signal: new AbortController().signal },
  )
}
