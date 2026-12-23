import { memoryService } from "@eskais/app-sdk"

import * as s from "./schemas"
import { cities, seedCountries, seedProducts, seedTags } from "./seed"

// Spec: `&latency=2000` makes every answer take that long, for a check that needs the rows after everything else.
const asked = Number(new URLSearchParams(window.location.search).get("latency"))
const latency = asked > 0 ? asked : ([80, 300] as const)

export const countryService = memoryService(s.country, { rows: seedCountries })

export const tagService = memoryService(s.tag, { rows: seedTags })

export const productService = memoryService(s.product, { rows: seedProducts })

export const customerService = memoryService(s.customer, {
  seed: 7,
  count: 120,
  latency,
  generate: { countryId: (rng) => rng.pick(seedCountries).id },
})

export const orderLineService = memoryService(s.orderLine, {
  seed: 7,
  count: 900,
  generate: {
    orderId: (rng) => rng.int(1, 300),
    productId: (rng) => rng.pick(seedProducts).id,
    quantity: (rng) => rng.int(1, 6),
  },
})

export const orderService = memoryService(s.order, {
  seed: 7,
  count: 300,
  latency,
  generate: {
    number: (_rng, index) => `PO-${String(1001 + index)}`,
    customerId: (_rng, index) => (index % 120) + 1,
    tagIds: (rng) => rng.pick([[], [1], [2], [1, 3], [4]]),
    shipping: (rng) => ({
      street: `Calle Mayor ${String(rng.int(1, 90))}`,
      city: rng.pick(cities),
      postcode: "28013",
    }),
  },
})

export function customerCountry(customerId: number): string | null {
  const customer = customerService.rows().find(({ id }) => id === customerId)
  return countryService.rows().find(({ id }) => id === customer?.countryId)?.name ?? null
}

export const productPrice = (productId: number): number | null =>
  productService.rows().find(({ id }) => id === productId)?.price ?? null
