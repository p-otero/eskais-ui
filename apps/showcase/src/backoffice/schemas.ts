import { z } from "zod"

export const CustomerStatus = { active: "activo", blocked: "bloqueado" } as const
export const OrderStatus = { pending: "pendiente", paid: "pagado", shipped: "enviado", cancelled: "cancelado" } as const

export const country = z.object({
  id: z.number(),
  code: z.string().length(2).meta({ title: "Código" }),
  name: z.string().meta({ title: "Nombre" }),
})

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Nombre" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "País" }),
  status: z.enum(CustomerStatus).meta({ title: "Estado" }),
  createdAt: z.iso.datetime(),
})

export const product = z.object({
  id: z.number(),
  name: z.string().min(1).meta({ title: "Producto" }),
  price: z.number().min(0).meta({ title: "Precio" }),
})

export const tag = z.object({ id: z.number(), name: z.string().min(2).max(30).meta({ title: "Nombre" }) })

export const address = z.object({
  street: z.string().min(1).meta({ title: "Calle" }),
  city: z.string().min(1).meta({ title: "Ciudad" }),
  postcode: z.string().min(1).meta({ title: "Código postal" }),
})

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  productId: z.number().meta({ title: "Producto" }),
  quantity: z.number().int().min(1).max(99).meta({ title: "Cantidad" }),
})

export const order = z.object({
  id: z.number(),
  number: z.string().min(1).meta({ title: "Número" }),
  customerId: z.number().meta({ title: "Cliente" }),
  tagIds: z.array(z.number()).meta({ title: "Etiquetas" }),
  status: z.enum(OrderStatus).meta({ title: "Estado" }),
  total: z.number().min(0).meta({ title: "Total" }),
  placedAt: z.iso.datetime().meta({ title: "Fecha" }),
  shipping: address.meta({ title: "Envío" }),
})

export type Country = z.infer<typeof country>
export type Customer = z.infer<typeof customer>
export type Product = z.infer<typeof product>
export type Tag = z.infer<typeof tag>
export type OrderLine = z.infer<typeof orderLine>
export type Order = z.infer<typeof order>
