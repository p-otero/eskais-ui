import { defineValues } from "@eskais/app-sdk"
import { z } from "zod"

import { Tone } from "@/lib/tone"

export const customerStatus = defineValues({
  active: { label: "Activo", tone: Tone.success },
  blocked: { label: "Bloqueado", tone: Tone.destructive },
})

export const orderStatus = defineValues({
  pending: { label: "Pendiente", tone: Tone.warning },
  paid: { label: "Pagado", tone: Tone.info },
  shipped: { label: "Enviado", tone: Tone.success },
  cancelled: { label: "Cancelado", tone: Tone.neutral },
})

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
  status: z.enum(customerStatus.values),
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
  status: z.enum(orderStatus.values),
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
