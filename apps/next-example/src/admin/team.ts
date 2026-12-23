import { defineResource, Hidden, memoryService, recordSchema, type Option } from "@eskais/app-sdk"

import { number, text } from "@/components/ui/fields"

import type { Account } from "./account"
import { Role } from "./permissions"

export const accounts: readonly Account[] = [
  { id: 1, name: "Ana Ruiz", email: "ana@backoffice.example", role: Role.admin },
  { id: 2, name: "Marc Soler", email: "marc@backoffice.example", role: Role.manager },
  { id: 3, name: "Lucía Vidal", email: "lucia@backoffice.example", role: Role.clerk },
  { id: 4, name: "Pau Ferrer", email: "pau@backoffice.example", role: Role.viewer },
]

export const assignable = accounts.filter((account) => account.role !== Role.viewer)

export const teamOptions: readonly Option[] = assignable.map((member) => ({
  value: String(member.id),
  label: member.name,
}))

const fields = { id: number(), name: text({ label: "Name" }) }

/** Who an order can be assigned to. */
export const team = defineResource("team", {
  one: "Team member",
  other: "Team",
  service: memoryService(recordSchema(fields), { rows: assignable.map(({ id, name }) => ({ id, name })) }),
  title: (row) => row.name,
  fields,
  can: { create: Hidden, update: Hidden, remove: Hidden },
})
