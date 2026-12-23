import {
  memoryService,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  type CreateInput,
  type ResourceService,
  type ServiceFieldError,
} from "@eskais/app-sdk"

import { purchaseOrderStatus, purchaseOrder, seedPurchaseOrders, type Product, type PurchaseOrder } from "./schemas"
import type { purchaseOrders } from "./purchase-orders"

type PurchaseOrderInput = CreateInput<typeof purchaseOrders>
type Filter = Record<string, unknown>

export type PurchaseOrderService = ResourceService<
  PurchaseOrder,
  number,
  Filter,
  PurchaseOrderInput,
  PurchaseOrderInput
>

function invalid(fields: ServiceFieldError[]): never {
  throw new ServiceFailure(serviceError(ServiceErrorKind.validation, "Validation failed.", { fields }))
}

// Spec: the server checks each line as Spring does and names it by its index (`lines[1].productId`), so the form
// puts the message on that line's cell.
function checkLines(input: PurchaseOrderInput, known: (id: number) => boolean) {
  const seen = new Set<number>()
  const fields: ServiceFieldError[] = []
  if (input.lines.length === 0) fields.push({ path: "lines", message: "Add at least one line." })
  for (const [index, line] of input.lines.entries()) {
    if (!known(line.productId)) fields.push({ path: `lines[${String(index)}].productId`, message: "Choose a product." })
    else if (seen.has(line.productId))
      fields.push({ path: `lines[${String(index)}].productId`, message: "This product is already on another line." })
    seen.add(line.productId)
  }
  if (fields.length > 0) invalid(fields)
}

const totalOf = (lines: PurchaseOrderInput["lines"]) =>
  Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0) * 100) / 100

export function purchaseOrderService(products: () => readonly Product[]): PurchaseOrderService {
  const memory = memoryService(purchaseOrder, { rows: seedPurchaseOrders })
  const known = (id: number) => products().some((row) => row.id === id)
  const linesOf = (input: PurchaseOrderInput) =>
    input.lines.map(({ productId, ...line }) => ({
      ...line,
      product: { id: productId, name: products().find((row) => row.id === productId)?.name ?? "" },
    }))
  return {
    ...memory,
    create(input, context) {
      checkLines(input, known)
      const number = `PC-${String(2001 + memory.rows().length)}`
      const createdAt = new Date().toISOString()
      const status = purchaseOrderStatus.values.draft
      return memory.create(
        { ...input, lines: linesOf(input), number, status, total: totalOf(input.lines), createdAt },
        context,
      )
    },
    async update(id, patch, context) {
      const current = await memory.get(id, context)
      if (current.status !== purchaseOrderStatus.values.draft)
        throw new ServiceFailure(serviceError(ServiceErrorKind.conflict, "Only draft orders can be edited."))
      checkLines(patch, known)
      return memory.update(id, { ...patch, lines: linesOf(patch), total: totalOf(patch.lines) }, context)
    },
  }
}

declare global {
  var productImages: Map<number, { type: string; bytes: ArrayBuffer; version: number }> | undefined
}

// Spec: images live in memory on `globalThis`, shared by the route handlers' bundles; a real server writes them to
// its object storage.
const images = (globalThis.productImages ??= new Map())

export function readProductImage(id: number) {
  return images.get(id)
}

export function storeProductImage(id: number, type: string, bytes: ArrayBuffer) {
  const version = (images.get(id)?.version ?? 0) + 1
  images.set(id, { type, bytes, version })
  return `/api/products/${String(id)}/image?v=${String(version)}`
}

export function dropProductImage(id: number) {
  images.delete(id)
}
