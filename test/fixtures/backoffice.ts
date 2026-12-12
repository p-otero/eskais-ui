import {
  ActionScope,
  ActionTargetKind,
  ColumnKind,
  createSession,
  defineAction,
  defineNav,
  defineResource,
  FilterKind,
  memoryRouter,
  memoryService,
  MobileSlot,
  navItem,
  ResourceAction,
  SortDirection,
  type ActionTarget,
} from "@eskais/app-sdk"
import { z } from "zod"

const CustomerStatus = { active: "active", blocked: "blocked" } as const

const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string() })
type Country = z.infer<typeof country>

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Nombre" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "País" }),
  status: z.enum(CustomerStatus).meta({ title: "Estado" }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
type Customer = z.infer<typeof customer>

const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
]

function backoffice(
  options: { count?: number; path?: string; readOnly?: boolean; statusLabels?: Record<string, string> } = {},
) {
  const countryService = memoryService(country, { rows: seedCountries })
  const customerService = memoryService(customer, {
    seed: 7,
    count: options.count ?? 30,
    generate: { countryId: (rng) => rng.pick(seedCountries).id },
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
      { key: "status", as: ColumnKind.status, tones: { active: "success", blocked: "destructive" } },
    ],
    fields: [
      { key: "name" },
      { key: "email" },
      { key: "countryId", resource: () => countries },
      { key: "status", ...(options.statusLabels ? { valueLabels: options.statusLabels } : {}) },
    ],
    filters: [
      { key: "status", as: FilterKind.select },
      { key: "countryId", as: FilterKind.resource, resource: () => countries },
    ],
    defaultSort: [{ field: "name", direction: SortDirection.asc }],
    audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
    can: (action, row) =>
      action === ResourceAction.remove && row?.status === CustomerStatus.active
        ? { allowed: false, reason: "Bloquéalo antes de borrarlo." }
        : true,
  })
  const idsOf = (target: ActionTarget<Customer>) =>
    target.kind === ActionTargetKind.row
      ? [target.row.id]
      : target.kind === ActionTargetKind.rows
        ? target.rows.map((row) => row.id)
        : []
  const blockCustomer = defineAction<Customer>({
    id: "customers.block",
    label: "Bloquear",
    resource: customers,
    scope: [ActionScope.row, ActionScope.bulk],
    confirm: { tone: "destructive", description: "Bloquea al cliente" },
    can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true),
    run: async (target, _input, { signal }) => {
      await Promise.all(
        idsOf(target).map((id) => customerService.update(id, { status: CustomerStatus.blocked }, { signal })),
      )
    },
    success: "Bloqueado",
  })
  const router = memoryRouter(options.path ?? "/customers")
  const session = createSession({
    user: { name: "Ana" },
    can: (action) =>
      options.readOnly === true && action !== ResourceAction.list && action !== ResourceAction.get
        ? { allowed: false, reason: "Solo lectura." }
        : action === "settings.read"
          ? { allowed: false, reason: "Solo administración." }
          : true,
  })
  const nav = defineNav({
    router,
    items: [
      { group: "operations", label: "Operación", items: [navItem(customers, { shortcut: "g c" })] },
      { group: "reference", label: "Datos maestros", collapsible: true, items: [navItem(countries)] },
      {
        group: "system",
        label: "Sistema",
        items: [{ id: "settings", label: "Ajustes", to: "/settings", can: "settings.read" }],
      },
    ],
  })
  nav.attach({ session })
  return { customers, countries, customerService, blockCustomer, router, session, nav }
}

export { backoffice, CustomerStatus }
export type { Country, Customer }
