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
  updatedAt: z.iso.datetime(),
})
export type Order = z.infer<typeof order>

export const product = z.object({
  id: z.number(),
  sku: z.string().min(3).max(20),
  name: z.string().min(1).max(80),
  price: z.number().min(0),
  stock: z.number().int().min(0),
  image: z.string().optional(),
  updatedAt: z.iso.datetime(),
})
export type Product = z.infer<typeof product>

export const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "France" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Deutschland" },
  { id: 39, code: "IT", name: "Italia" },
]

const catalog: readonly [string, string, number][] = [
  ["CHR-001", "Nordic chair", 89],
  ["TBL-002", "Oak table", 420],
  ["LMP-003", "Floor lamp", 129],
  ["SHF-004", "Modular shelf", 260],
  ["RUG-005", "Wool rug", 199],
  ["MIR-006", "Round mirror", 75],
  ["SOF-007", "Two-seat sofa", 890],
  ["DSK-008", "Standing desk", 540],
  ["STL-009", "Bar stool", 64],
  ["BED-010", "Bed frame", 610],
  ["CBN-011", "Bedside cabinet", 145],
  ["PLT-012", "Plant stand", 39],
]

const seededAt = "2026-11-02T09:00:00.000Z"

export const seedProducts: Product[] = catalog.map(([sku, name, price], index) => ({
  id: index + 1,
  sku,
  name,
  price,
  stock: (index * 7) % 23,
  updatedAt: seededAt,
}))
