import { defineValues } from "@eskais/app-sdk"
import { z } from "zod"

import { planValues } from "./plans"

export const memberRole = defineValues({ owner: "Owner", admin: "Admin", member: "Member" })

export const invoiceStatus = defineValues({
  paid: { label: "Paid", tone: "success" },
  open: { label: "Open", tone: "info" },
  failed: { label: "Failed", tone: "destructive" },
})

export const member = z.object({
  id: z.number(),
  name: z.string().trim().min(1),
  email: z.email(),
  role: z.enum(memberRole.values),
})
export type Member = z.infer<typeof member>

export const project = z.object({ id: z.number(), name: z.string().trim().min(1) })
export type Project = z.infer<typeof project>

export const invoice = z.object({
  id: z.number(),
  number: z.string(),
  amount: z.number().int(),
  status: z.enum(invoiceStatus.values),
  issuedAt: z.string(),
})
export type Invoice = z.infer<typeof invoice>

export const subscription = z.object({
  id: z.number(),
  plan: z.enum(planValues.values),
  renewsAt: z.string(),
  cardLast4: z.string(),
})
export type Subscription = z.infer<typeof subscription>
