import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const

export const country = z.object({
  id: z.number(),
  code: z.string().length(2),
  name: z.string(),
})

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.number(),
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
})

export const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  price: z.number().min(0),
})

export const tag = z.object({ id: z.number(), name: z.string().min(2).max(30) })

export const address = z.object({
  street: z.string().min(1),
  city: z.string().min(1),
  postcode: z.string().min(1),
})

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  productId: z.number(),
  quantity: z.number().int().min(1).max(99),
})

export const order = z.object({
  id: z.number(),
  number: z.string().min(1),
  customerId: z.number(),
  tagIds: z.array(z.number()),
  status: z.enum(OrderStatus),
  total: z.number().min(0),
  placedAt: z.iso.datetime(),
  deliverOn: z.iso.date().optional(),
  shipping: address,
})

export type Country = z.infer<typeof country>
export type Customer = z.infer<typeof customer>
export type Product = z.infer<typeof product>
export type Tag = z.infer<typeof tag>
export type OrderLine = z.infer<typeof orderLine>
export type Order = z.infer<typeof order>
