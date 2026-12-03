import {
  ActionScope,
  ActionTargetKind,
  Align,
  ColumnKind,
  createSession,
  defineAction,
  defineImport,
  defineResource,
  FilterKind,
  ImportMode,
  memoryService,
  MobileSlot,
  ResourceAction,
  SortDirection,
  type ActionTarget,
} from "@eskais/app-sdk"
import { GlobeIcon, PackageIcon, TagIcon, UsersIcon } from "lucide-react"
import { z } from "zod"

import { PageLayout } from "@/components/ui/page-layout"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceTable } from "@/components/ui/resource-table"

import { Tone } from "@/lib/tone"

const CustomerStatus = { active: "active", blocked: "blocked" } as const
const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const

const country = z.object({
  id: z.number(),
  code: z.string().length(2).meta({ title: "Código" }),
  name: z.string().meta({ title: "Nombre" }),
})
type Country = z.infer<typeof country>

const segment = z.object({ id: z.number(), name: z.string().min(2).max(40).meta({ title: "Nombre" }) })
type Segment = z.infer<typeof segment>

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Nombre" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "País" }),
  country: country.optional(),
  segmentId: z.number().optional().meta({ title: "Segmento" }),
  status: z.enum(CustomerStatus).meta({ title: "Estado" }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
type Customer = z.infer<typeof customer>

const order = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Número" }),
  customerId: z.number().meta({ title: "Cliente" }),
  total: z.number().min(0).meta({ title: "Total" }),
  status: z.enum(OrderStatus).meta({ title: "Estado" }),
  placedAt: z.iso.datetime(),
})
type Order = z.infer<typeof order>

const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "España" },
  { id: 33, code: "FR", name: "Francia" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Alemania" },
  { id: 39, code: "IT", name: "Italia" },
]

const countryService = memoryService(country, { rows: seedCountries })

const seedSegments: Segment[] = [
  { id: 1, name: "Pymes" },
  { id: 2, name: "Grandes cuentas" },
  { id: 3, name: "Sector público" },
]

const segmentService = memoryService(segment, { rows: seedSegments })

const customerService = memoryService(customer, {
  seed: 7,
  count: 300,
  latency: [80, 400],
  generate: {
    countryId: (rng) => rng.pick(seedCountries).id,
    segmentId: (rng) => rng.pick(seedSegments).id,
  },
  expand: (row) => ({ ...row, country: seedCountries.find((entry) => entry.id === row.countryId) }),
})

const orderService = memoryService(order, {
  seed: 7,
  count: 2000,
  latency: [80, 300],
  generate: { customerId: (rng) => rng.int(1, 300) },
})

const countries = defineResource<Country>()({
  key: "countries",
  label: { one: "País", other: "Países" },
  icon: GlobeIcon,
  schema: country,
  service: countryService,
  title: (row) => row.name,
  description: (row) => row.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get,
  staleTime: 60 * 60_000,
})

const segments = defineResource<Segment>()({
  key: "segments",
  label: { one: "Segmento", other: "Segmentos" },
  icon: TagIcon,
  schema: segment,
  service: segmentService,
  title: (row) => row.name,
})

const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Cliente", other: "Clientes" },
  icon: UsersIcon,
  schema: customer,
  service: customerService,
  title: (row) => row.name,
  description: (row) => row.email,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "country.name", label: "País", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive },
    },
    { key: "createdAt", label: "Alta", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [
    { key: "name" },
    { key: "email" },
    { key: "countryId", resource: () => countries, label: "País" },
    { key: "segmentId", resource: () => segments, label: "Segmento", create: true },
    { key: "status" },
  ],
  shortcuts: { list: "g c", create: "n" },
  filters: [
    { key: "status", as: FilterKind.select },
    { key: "countryId", label: "País", as: FilterKind.resource, resource: () => countries },
  ],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  actions: (): readonly unknown[] => [blockCustomer],
  routes: { detail: CustomerDetail },
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: "Bloquéalo antes de borrarlo." }
      : true,
})

const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Pedido", other: "Pedidos" },
  icon: PackageIcon,
  schema: order,
  service: orderService,
  title: (row) => row.number,
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "total", as: ColumnKind.currency, align: Align.end, sortable: true, mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [OrderStatus.pending]: Tone.warning,
        [OrderStatus.paid]: Tone.info,
        [OrderStatus.shipped]: Tone.success,
        [OrderStatus.cancelled]: Tone.neutral,
      },
    },
    { key: "placedAt", label: "Fecha", as: ColumnKind.relativeTime, sortable: true },
  ],
  filters: [
    { key: "status", as: FilterKind.multiSelect },
    { key: "customerId", label: "Cliente", as: FilterKind.resource, resource: () => customers },
  ],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  actions: (): readonly unknown[] => [cancelOrder],
})

const signal = () => new AbortController().signal

function customerIds(target: ActionTarget<Customer>) {
  if (target.kind === ActionTargetKind.row) return [target.row.id]
  if (target.kind === ActionTargetKind.rows) return target.rows.map((row) => row.id)
  return []
}

const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  label: "Bloquear",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: "¿Bloquear al cliente?",
    description: "Bloquea al cliente",
    confirmLabel: "Bloquear",
  },
  can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true),
  shortcut: "b",
  run: async (target) => {
    await Promise.all(
      customerIds(target).map((id) =>
        customerService.update(id, { status: CustomerStatus.blocked }, { signal: signal() }),
      ),
    )
  },
  optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
  undo: async (target) => {
    await Promise.all(
      customerIds(target).map((id) =>
        customerService.update(id, { status: CustomerStatus.active }, { signal: signal() }),
      ),
    )
  },
  invalidates: [orders],
  success: (_, count) => (count === 1 ? "Cliente bloqueado" : `${String(count)} clientes bloqueados`),
})

const cancelOrder = defineAction<Order>({
  id: "orders.cancel",
  label: "Cancelar pedido",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: {
    tone: Tone.destructive,
    title: "¿Cancelar el pedido?",
    description: "Cancela el pedido",
    confirmLabel: "Cancelar pedido",
  },
  can: (row) =>
    row && row.status !== OrderStatus.pending
      ? { allowed: false, reason: "Solo se cancelan pedidos pendientes." }
      : true,
  run: async (target) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(
      rows.map((row) => orderService.update(row.id, { status: OrderStatus.cancelled }, { signal: signal() })),
    )
  },
  optimistic: (row) => ({ ...row, status: OrderStatus.cancelled }),
  success: "Pedido cancelado",
})

function customerOrders(row: Customer) {
  return <ResourceTable resource={orders} filter={{ customerId: row.id }} toolbar={false} />
}

function CustomerDetail({ id }: { id: number }) {
  return (
    <PageLayout>
      <ResourceDetail
        resource={customers}
        id={id}
        tabs={[
          {
            id: "orders",
            label: "Pedidos",
            content: customerOrders,
          },
        ]}
      />
    </PageLayout>
  )
}

const session = createSession({
  user: { name: "Ana Ruiz" },
  can: (action) => (action === "settings.read" ? { allowed: false, reason: "Solo administración." } : true),
})

const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})

const orderScopes = [
  { id: "pending", label: "Pendientes", filter: { status: [OrderStatus.pending] }, count: true },
  { id: "all", label: "Todos", filter: {} },
]

export {
  blockCustomer,
  cancelOrder,
  countries,
  customerImport,
  customers,
  orders,
  orderScopes,
  OrderStatus,
  segments,
  session,
}
export type { Country, Customer, Order, Segment }
