import { z } from "zod"

import { toServiceError } from "../src/entry/blocks.ts"
import {
  choiceField,
  data,
  defineResource,
  defineValues,
  memoryService,
  MobileSlot,
  relationField,
  SortDirection,
  textField,
  TextFormat,
  type ResourceCan,
  type ServiceError,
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

type BackofficeOptions = {
  count?: number
  versioned?: boolean
  softDelete?: boolean
  /** Verbs of the customers' `can`, over the fixture's own. */
  can?: ResourceCan<Customer>
}

export function backoffice(options: BackofficeOptions = {}) {
  const countryService = memoryService(country, { rows: seedCountries })
  const customerService = memoryService(customer, {
    seed: 7,
    count: options.count ?? 40,
    generate: { countryId: (rng) => rng.pick(seedCountries).id },
    versioned: options.versioned ?? false,
    softDelete: options.softDelete ?? false,
  })
  const countries = defineResource("countries", {
    one: "País",
    other: "Países",
    service: countryService,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      code: textField(),
      name: textField(),
    },
    can: { create: false, update: false, remove: false, export: false, import: false },
  })
  const customers = defineResource<Customer>()("customers", {
    one: "Cliente",
    other: "Clientes",
    schema: customer,
    service: customerService,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField({
        label: "Nombre",
        required: true,
        maxLength: 120,
        sortable: true,
        column: { mobile: MobileSlot.title },
      }),
      email: textField({ required: true, format: TextFormat.email, column: { mobile: MobileSlot.description } }),
      countryId: relationField(() => countries, {
        required: true,
        show: "name",
        load: true,
        filter: true,
        column: false,
      }),
      status: choiceField(
        defineValues({
          active: { label: "Active", tone: "success" },
          blocked: { label: "Blocked", tone: "destructive" },
        }),
        { required: true, filter: true },
      ),
      notes: textField({ format: TextFormat.multiline, maxLength: 2000, column: false }),
    },
    can: {
      remove: ({ row }) =>
        row?.status === CustomerStatus.active ? { allowed: false, reason: "Bloquéalo antes de borrarlo." } : true,
      ...options.can,
    },
    defaultSort: [{ field: "name", direction: SortDirection.asc }],
    description: (row) => row.email,
    audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  })
  return { countries, customers, countryService, customerService }
}

export const signal = () => new AbortController().signal

export async function failure(call: Promise<unknown>): Promise<ServiceError> {
  try {
    await call
  } catch (error) {
    return toServiceError(error)
  }
  throw new Error("Expected the call to fail.")
}
