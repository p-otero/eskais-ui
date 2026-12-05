import { ErrorFormat, restService } from "@eskais/app-sdk"

import { productsBackend } from "./product-query"
import type { Customer, Product } from "./schemas"

export const customerService = restService<Customer, number>("/api/customers", { batch: true })

export const productService = restService<Product, number>("/api/products", {
  batch: true,
  errorFormat: ErrorFormat.spring,
  query: productsBackend,
})
