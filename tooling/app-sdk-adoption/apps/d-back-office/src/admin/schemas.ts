import { defineValues } from "@eskais/app-sdk"
import { z } from "zod"

export const customerTier = defineValues({
  standard: { label: "Standard", tone: "neutral" },
  key: { label: "Key account", tone: "violet" },
})

export const orderStatus = defineValues({
  draft: { label: "Draft", tone: "neutral" },
  submitted: { label: "Submitted", tone: "info" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "destructive" },
})

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1),
  email: z.email(),
  tier: z.enum(customerTier.values),
})
export type Customer = z.infer<typeof customer>

export const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number(),
  status: z.enum(orderStatus.values),
  submittedAt: z.string(),
  reason: z.string(),
  approvedBy: z.array(z.string()),
})
export type Order = z.infer<typeof order>

export const me = z.object({ id: z.string(), name: z.string(), permissions: z.array(z.string()) })
export type Me = z.infer<typeof me>
