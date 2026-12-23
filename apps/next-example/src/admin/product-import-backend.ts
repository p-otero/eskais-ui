import { ImportRowAction } from "@eskais/app-sdk/files"
import { isRecord } from "@eskais/app-sdk/blocks"
import { type CallContext, type WritableService } from "@eskais/app-sdk"

import type { Product } from "./schemas"

export type ImportProblem = { row: number; property: string; message: string }

export type ImportAnswer = {
  dryRun: boolean
  created: number
  updated: number
  errors: ImportProblem[]
  /** What saving each row would do, in the file's order. */
  actions: ImportRowAction[]
}

const maxRows = 1000

function textOf(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

// Spec: the shape of the bench's Spring backend: a dry run answers every row's problems by its number from 1; a
// commit with any problem saves nothing and answers 400 with `rows[i].field`, `i` from 0.
export async function importProducts(
  service: WritableService<Product, number>,
  rows: readonly unknown[],
  dryRun: boolean,
  context: CallContext,
): Promise<{ status: number; body: unknown }> {
  if (rows.length === 0 || rows.length > maxRows)
    return {
      status: 400,
      body: { errors: [{ property: "rows", message: "The file must have from 1 to 1000 products." }] },
    }
  const stored = await service.list({ filter: {}, sort: [], size: maxRows, position: { page: 1 } }, context)
  const byName = new Map(stored.items.map((row) => [row.name.toLowerCase(), row]))
  const seen = new Set<string>()
  const errors: ImportProblem[] = []
  const plan = rows.map((raw, index) => {
    const row = index + 1
    const name = textOf(isRecord(raw) ? raw.name : undefined)
    const price = isRecord(raw) ? raw.price : undefined
    const existing = byName.get(name.toLowerCase())
    if (name === "") errors.push({ row, property: "name", message: "Name is required." })
    else if (seen.has(name.toLowerCase()))
      errors.push({ row, property: "name", message: "This name appears more than once in the file." })
    seen.add(name.toLowerCase())
    if (price !== undefined && (typeof price !== "number" || price < 0))
      errors.push({ row, property: "price", message: "Price must be 0 or more." })
    if (price === undefined && !existing)
      errors.push({ row, property: "price", message: "A new product needs a price." })
    return { name, price: typeof price === "number" ? price : undefined, existing }
  })
  const created = plan.filter((entry) => !entry.existing).length
  const actions = plan.map((entry) => (entry.existing ? ImportRowAction.update : ImportRowAction.create))
  const answer: ImportAnswer = { dryRun, created, updated: plan.length - created, errors, actions }
  if (dryRun) return { status: 200, body: answer }
  if (errors.length > 0)
    return {
      status: 400,
      body: {
        errors: errors.map((error) => ({
          property: `rows[${String(error.row - 1)}].${error.property}`,
          message: error.message,
        })),
      },
    }
  const updatedAt = new Date().toISOString()
  for (const entry of plan) {
    // oxlint-disable-next-line no-await-in-loop -- Perf: the in-memory backend saves one row at a time, as a transaction would
    if (entry.existing) await service.update(entry.existing.id, { price: entry.price, updatedAt }, context)
    // oxlint-disable-next-line no-await-in-loop -- Perf: as above
    else await service.create({ name: entry.name, price: entry.price ?? 0, updatedAt }, context)
  }
  return { status: 200, body: answer }
}
