import { defineImport, ImportMode, ImportRowAction, type ServerImport } from "@eskais/app-sdk/files"
import { httpServiceError, ServiceFailure } from "@eskais/app-sdk"
import { z } from "zod"

import { customers, products } from "./resources"
import type { Product } from "./schemas"

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId", Country: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})

const importAnswer = z.object({
  created: z.number(),
  updated: z.number(),
  errors: z.array(z.object({ row: z.number(), property: z.string(), message: z.string() })),
  actions: z.array(z.enum([ImportRowAction.create, ImportRowAction.update])).default([]),
})

async function sendImport(rows: Partial<Product>[], dryRun: boolean, signal: AbortSignal) {
  const response = await fetch(`/api/products/import?dryRun=${String(dryRun)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rows }),
    signal,
  })
  const body: unknown = await response.json()
  if (!response.ok) throw new ServiceFailure(httpServiceError(response.status, body))
  return importAnswer.parse(body)
}

// Spec: the server validates the whole file in a dry run (`row` counts from 1), then saves every row or none; a
// refused commit names rows as `rows[2].price`, which the import reads back onto their lines.
const productServer: ServerImport<Product> = {
  async check(rows, { signal }) {
    const answer = await sendImport(rows, true, signal)
    return {
      created: answer.created,
      updated: answer.updated,
      issues: answer.errors.map((error) => ({ index: error.row - 1, field: error.property, message: error.message })),
      actions: answer.actions.map((action, index) => ({ index, action })),
    }
  },
  async commit(rows, { signal }) {
    const { created, updated } = await sendImport(rows, false, signal)
    return { created, updated }
  },
}

export const productImport = defineImport(products, {
  match: { Nombre: "name", Precio: "price", Product: "name" },
  server: productServer,
  localCheck: false,
})
