import { z } from "zod"

import {
  toServiceError,
  type ServiceError,
  defineResource,
  FilterKind,
  memoryService,
  MobileSlot,
  ColumnKind,
  ResourceAction,
  SortDirection,
} from "../src/index.ts"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus]

export const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string() })
export type Country = z.infer<typeof country>

export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Nombre" }),
  email: z.email(),
  countryId: z.number(),
  status: z.enum(CustomerStatus),
  notes: z.string().max(2000).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Customer = z.infer<typeof customer>

export const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
  { id: 351, code: "PT", name: "Portugal" },
]

export function backoffice(options: { count?: number; versioned?: boolean; softDelete?: boolean } = {}) {
  const countryService = memoryService(country, { rows: seedCountries })
  const customerService = memoryService(customer, {
    seed: 7,
    count: options.count ?? 40,
    generate: { countryId: (rng) => rng.pick(seedCountries).id },
    versioned: options.versioned ?? false,
    softDelete: options.softDelete ?? false,
  })
  const countries = defineResource<Country>()({
    key: "countries",
    label: { one: "País", other: "Países" },
    schema: country,
    service: countryService,
    title: (row) => row.name,
    can: (action) => action === ResourceAction.list || action === ResourceAction.get,
  })
  const customers = defineResource<Customer>()({
    key: "customers",
    label: { one: "Cliente", other: "Clientes" },
    schema: customer,
    service: customerService,
    title: (row) => row.name,
    description: (row) => row.email,
    columns: [
      { key: "name", sortable: true, mobile: MobileSlot.title },
      { key: "email", mobile: MobileSlot.description },
      {
        key: "status",
        as: ColumnKind.status,
        tones: { [CustomerStatus.active]: "success", [CustomerStatus.blocked]: "destructive" },
      },
    ],
    filters: [
      { key: "status", as: FilterKind.select },
      { key: "countryId", resource: () => countries },
    ],
    defaultSort: [{ field: "name", direction: SortDirection.asc }],
    audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
    can: (action, row) =>
      action === ResourceAction.remove && row?.status === CustomerStatus.active
        ? { allowed: false, reason: "Bloquéalo antes de borrarlo." }
        : true,
  })
  return { countries, customers, countryService, customerService }
}

export const signal = () => new AbortController().signal

/** The `ServiceError` a call rejects with; fails the test when it resolves. */
export async function failure(call: Promise<unknown>): Promise<ServiceError> {
  try {
    await call
  } catch (error) {
    return toServiceError(error)
  }
  throw new Error("Expected the call to fail.")
}
