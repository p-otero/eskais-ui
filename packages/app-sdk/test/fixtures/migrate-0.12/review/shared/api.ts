import { queryOptions } from "@tanstack/react-query"
import { z } from "zod"

const capability = z.object({ allowed: z.boolean(), reason: z.string().optional() })

export const orderSchema = z.object({
  id: z.number(),
  number: z.string(),
  total: z.number(),
  state: z.enum(["open", "paid", "refunded"]),
  can: z.object({ refund: capability }),
})
export type Order = z.infer<typeof orderSchema>

const meSchema = z.object({ id: z.number(), name: z.string(), permissions: z.array(z.string()) })
export type Me = z.infer<typeof meSchema>

const problem = z.object({ message: z.string() })

async function parsed<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  if (!response.ok) {
    const body = problem.safeParse(await response.json().catch(() => null))
    throw new Error(body.success ? body.data.message : `Request failed (${String(response.status)})`)
  }
  return schema.parse(await response.json())
}

export const orderKeys = { all: ["orders"] as const }

export const ordersQuery = queryOptions({
  queryKey: orderKeys.all,
  queryFn: async ({ signal }) => parsed(await fetch("/api/orders", { signal }), z.array(orderSchema)),
})

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async ({ signal }) => parsed(await fetch("/api/me", { signal }), meSchema),
})

export async function refundOrder(id: number): Promise<Order> {
  return parsed(await fetch(`/api/orders/${String(id)}/refund`, { method: "POST" }), orderSchema)
}

export async function exportOrders(): Promise<Blob> {
  const response = await fetch("/api/orders/export")
  if (!response.ok) throw new Error(`Export failed (${String(response.status)})`)
  return response.blob()
}

export function save(blob: Blob, name: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}
