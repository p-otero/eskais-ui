import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const

export const country = z.object({
  id: z.number(),
  code: z.string().length(2).meta({ title: "Código" }),
  name: z.string().meta({ title: "Nombre" }),
})
export type Country = z.infer<typeof country>

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Nombre" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "País" }),
  status: z.enum(CustomerStatus).meta({ title: "Estado" }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Customer = z.infer<typeof customer>

export const order = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Número" }),
  customerId: z.number().meta({ title: "Cliente" }),
  total: z.number().min(0).meta({ title: "Total" }),
  status: z.enum(OrderStatus).meta({ title: "Estado" }),
  placedAt: z.iso.datetime(),
})
export type Order = z.infer<typeof order>

export const product = z.object({
  id: z.number(),
  name: z.string().min(1).meta({ title: "Producto" }),
  price: z.number().min(0).meta({ title: "Precio" }),
})
export type Product = z.infer<typeof product>

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  productId: z.number().meta({ title: "Producto" }),
  quantity: z.number().int().min(1).max(99).meta({ title: "Cantidad" }),
})
export type OrderLine = z.infer<typeof orderLine>

export const seedProducts: Product[] = [
  { id: 1, name: "Silla Nórdica", price: 89 },
  { id: 2, name: "Mesa de roble", price: 420 },
  { id: 3, name: "Lámpara de pie", price: 129 },
  { id: 4, name: "Estantería modular", price: 260 },
]

export const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Alemania" },
  { id: 39, code: "IT", name: "Italia" },
]
