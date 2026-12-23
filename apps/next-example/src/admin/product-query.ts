import { defineQueryCodec, QueryPreset, SortSyntax } from "@eskais/app-sdk/auth"

import type { Product } from "./schemas"

type ProductFilter = Partial<Pick<Product, "name">>

/** The address bar: `/products?q=mesa&sort=-price&page=2`. */
export const productsUrl = defineQueryCodec<ProductFilter>({ sort: { syntax: SortSyntax.signed } })

/** What the browser asks `/api/products`: Spring's `?search=mesa&sort=unitPrice,desc&page=1&size=25`. */
export const productsBackend = defineQueryCodec<ProductFilter>({
  preset: QueryPreset.spring,
  search: "search",
  sort: { aliases: { unitPrice: "price" } },
})
