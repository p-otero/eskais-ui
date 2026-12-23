import {
  createSession,
  defineBulkAction,
  defineNav,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  MobileSlot,
  navItem,
  SortDirection,
  TextFormat,
  type CanContext,
} from "@eskais/app-sdk"
import { z } from "zod"

import { choice, data, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

const CustomerStatus = { active: "active", blocked: "blocked" } as const
const Permission = { customersWrite: "customers.write", settingsRead: "settings.read" } as const
const readOnlyReason = { allowed: false, reason: "Solo lectura." } as const

const customerStatus = defineValues({
  active: { label: "Activo", tone: Tone.success },
  blocked: { label: "Bloqueado", tone: Tone.destructive },
})
const writer = ({ has }: CanContext) => has(Permission.customersWrite) || readOnlyReason

const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string() })
type Country = z.infer<typeof country>

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.number(),
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
type Customer = z.infer<typeof customer>

const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
]

function backoffice(options: { count?: number; path?: string; readOnly?: boolean } = {}) {
  const countryService = memoryService(country, { rows: seedCountries })
  const customerService = memoryService(customer, {
    seed: 7,
    count: options.count ?? 30,
    generate: { countryId: (rng) => rng.pick(seedCountries).id },
  })
  const countries = defineResource("countries", {
    one: "País",
    other: "Países",
    service: countryService,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      code: text({ label: "Código" }),
      name: text({ label: "Nombre" }),
    },
    can: { create: false, update: false, remove: false, export: false, import: false },
  })
  const customers = defineResource("customers", {
    one: "Cliente",
    other: "Clientes",
    service: customerService,
    title: (row) => row.name,
    description: (row) => row.email,
    fields: {
      id: data(z.number()),
      name: text({
        label: "Nombre",
        required: true,
        maxLength: 120,
        sortable: true,
        column: { mobile: MobileSlot.title },
      }),
      email: text({
        label: "Email",
        format: TextFormat.email,
        required: true,
        column: { mobile: MobileSlot.description },
      }),
      countryId: relation(() => countries, {
        label: "País",
        show: "name",
        load: true,
        required: true,
        filter: true,
        column: false,
      }),
      status: choice(customerStatus, { label: "Estado", required: true, filter: true }),
      createdAt: data(z.iso.datetime()),
      updatedAt: data(z.iso.datetime()),
    },
    defaultSort: [{ field: "name", direction: SortDirection.asc }],
    audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
    can: {
      create: writer,
      update: writer,
      export: writer,
      import: writer,
      remove: ({ has, row }) =>
        !has(Permission.customersWrite)
          ? readOnlyReason
          : row?.status !== CustomerStatus.active || { allowed: false, reason: "Bloquéalo antes de borrarlo." },
    },
  })
  const blockCustomer = defineBulkAction(customers, {
    id: "customers.block",
    label: "Bloquear",
    confirm: { tone: "destructive", description: "Bloquea al cliente" },
    can: ({ row, has }) =>
      !has(Permission.customersWrite)
        ? readOnlyReason
        : row?.status === CustomerStatus.blocked
          ? { allowed: false, reason: "Ya está bloqueado." }
          : true,
    batch: async (rows, _input, { signal }) => {
      await Promise.all(
        rows.map((row) => customerService.update(row.id, { status: CustomerStatus.blocked }, { signal })),
      )
    },
    success: "Bloqueado",
  })
  const router = memoryRouter(options.path ?? "/customers")
  const session = createSession({
    user: { name: "Ana", permissions: options.readOnly === true ? [] : [Permission.customersWrite] },
  })
  const nav = defineNav({
    router,
    items: [
      { group: "operations", label: "Operación", items: [navItem(customers, { shortcut: "g c" })] },
      { group: "reference", label: "Datos maestros", collapsible: true, items: [navItem(countries)] },
      {
        group: "system",
        label: "Sistema",
        items: [
          {
            id: "settings",
            label: "Ajustes",
            to: "/settings",
            can: ({ has }) => has(Permission.settingsRead) || { allowed: false, reason: "Solo administración." },
          },
        ],
      },
    ],
  })
  nav.attach({ session })
  return { customers, countries, customerService, blockCustomer, router, session, nav }
}

export { backoffice, CustomerStatus, Permission }
export type { Country, Customer }
