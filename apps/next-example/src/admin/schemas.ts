import { defineValues } from "@eskais/app-sdk"
import { z } from "zod"

import { Tone } from "@/lib/tone"

export const customerStatus = defineValues({
  active: { label: "Active", tone: Tone.success },
  blocked: { label: "Blocked", tone: Tone.destructive },
})

export const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.info },
  shipped: { label: "Shipped", tone: Tone.success },
  cancelled: { label: "Cancelled", tone: Tone.neutral },
})

export const purchaseOrderStatus = defineValues({
  draft: { label: "Draft", tone: Tone.neutral },
  submitted: { label: "Submitted", tone: Tone.info },
  received: { label: "Received", tone: Tone.success },
})

export const country = z.object({
  id: z.number(),
  code: z.string().length(2),
  name: z.string(),
})
export type Country = z.infer<typeof country>

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.number(),
  taxId: z.string().max(20).optional(),
  status: z.enum(customerStatus.values),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Customer = z.infer<typeof customer>

export const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number().min(0),
  status: z.enum(orderStatus.values),
  placedAt: z.iso.datetime(),
  invoice: z.string().optional(),
  assigneeId: z.number().nullable(),
  cancelReason: z.string().optional(),
  country: z.string().nullable(),
})
export type Order = z.infer<typeof order>
export const storedOrder = order.omit({ country: true })

export const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  price: z.number().min(0),
  imageUrl: z.string().nullable().optional(),
  updatedAt: z.iso.datetime(),
})
export type Product = z.infer<typeof product>

export const productImageTypes = ["image/png", "image/jpeg", "image/webp"] as const
export const productImageMaxSize = 2_000_000

export const purchaseOrderLine = z.object({
  product: z.object({ id: z.number(), name: z.string() }),
  quantity: z.number().int().min(1),
  unitCost: z.number().min(0),
})

export const purchaseOrder = z.object({
  id: z.number(),
  number: z.string(),
  supplier: z.string().min(1).max(80),
  status: z.enum(purchaseOrderStatus.values),
  expectedDate: z.iso.date().nullable().optional(),
  lines: z.array(purchaseOrderLine),
  total: z.number(),
  createdAt: z.iso.datetime(),
})
export type PurchaseOrder = z.infer<typeof purchaseOrder>

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  productId: z.number(),
  quantity: z.number().int().min(1).max(99),
  price: z.number().nullable(),
})
export const storedOrderLine = orderLine.omit({ price: true })

export const seedProducts: Product[] = [
  { id: 1, name: "Silla Nórdica", price: 89, updatedAt: "2026-06-01T09:00:00.000Z" },
  { id: 2, name: "Mesa de roble", price: 420, updatedAt: "2026-06-01T09:00:00.000Z" },
  { id: 3, name: "Lámpara de pie", price: 129, updatedAt: "2026-06-01T09:00:00.000Z" },
  { id: 4, name: "Estantería modular", price: 260, updatedAt: "2026-06-01T09:00:00.000Z" },
]

export const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Alemania" },
  { id: 39, code: "IT", name: "Italia" },
]

export const seedPurchaseOrders: PurchaseOrder[] = [
  {
    id: 1,
    number: "PC-2001",
    supplier: "Maderas del Norte",
    status: purchaseOrderStatus.values.submitted,
    expectedDate: "2026-12-18",
    lines: [
      { product: { id: 1, name: "Silla Nórdica" }, quantity: 12, unitCost: 41 },
      { product: { id: 2, name: "Mesa de roble" }, quantity: 2, unitCost: 210 },
    ],
    total: 912,
    createdAt: "2026-11-28T09:00:00.000Z",
  },
]
