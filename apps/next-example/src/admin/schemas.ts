import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const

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
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Customer = z.infer<typeof customer>

export const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number().min(0),
  status: z.enum(OrderStatus),
  placedAt: z.iso.datetime(),
  invoice: z.string().optional(),
})
export type Order = z.infer<typeof order>

export const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  price: z.number().min(0),
  updatedAt: z.iso.datetime(),
})
export type Product = z.infer<typeof product>

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  productId: z.number(),
  quantity: z.number().int().min(1).max(99),
})
export type OrderLine = z.infer<typeof orderLine>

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
