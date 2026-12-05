import { ErrorFormat } from "@eskais/app-sdk"
import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { productsBackend } from "../../../../admin/product-query"
import { products } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(products, {
  service: backend.products,
  session: getSession,
  errorFormat: ErrorFormat.spring,
  query: productsBackend,
  requireSignIn: true,
})
