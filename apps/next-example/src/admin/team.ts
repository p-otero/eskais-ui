import type { Option } from "@eskais/app-sdk"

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

export const memberName = (id: number | null) => assignable.find((member) => member.id === id)?.name
