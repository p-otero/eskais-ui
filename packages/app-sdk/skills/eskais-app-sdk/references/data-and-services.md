# Data and services

A resource is one kind of record: its schema, its service, and how it lists, reads and writes. Every block, hook, route and agent tool reads it. The samples below build the definitions the other references import from `@/admin/…`.

## Moving fetch + useState onto a resource

An app whose first screens load data by hand still gets resources: define them in the step you're in and move each old screen as you touch it. Never add a screen on the old pattern. The move is small: one resource, one `DataLayer` in the layout you already have, and a block or a hook in the screen. The existing shell, session, routes and other screens stay as they are; no `NavShell` is needed. A typical hand-written list:

```tsx
// admin/tasks-before.tsx
"use client"

import { useEffect, useState } from "react"

type Task = { id: number; title: string }

export function TasksBefore({ status, page }: { status: string; page: number }) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    fetch(`/api/tasks?status=${status}&page=${String(page)}`)
      .then((response) => response.json())
      .then((body: { items: Task[] }) => setTasks(body.items))
      .catch(() => setFailed(true))
  }, [status, page])
  return failed ? null : (
    <ul>
      {tasks.map((task) => (
        <li key={task.id}>{task.title}</li>
      ))}
    </ul>
  )
}
```

1. **Declare the resource once**, with the schema the screen already trusts and a service for the backend's shapes. The URL, page and error parsing the `useEffect` did by hand become options:

   ```ts
   // admin/resources.ts
   import { defineQueryCodec, defineResource, ErrorFormat, QueryPreset, restService } from "@eskais/app-sdk"

   import { task, type Task } from "./schemas"

   export const tasks = defineResource<Task>()({
     key: "tasks",
     schema: task,
     service: restService<Task, number>("/api/tasks", {
       errorFormat: ErrorFormat.rest,
       query: defineQueryCodec({ preset: QueryPreset.rest }),
     }),
   })
   ```

2. **Mount the `DataLayer` once** if the app has none yet: one client component around `children` in the layout you already have (`<DataProviders>{children}</DataProviders>` in `app/layout.tsx`), with `createDataClient()`, the router and the locale, and the session once there is one. Nothing else in the layout changes:

   ```tsx
   // admin/data-providers.tsx
   "use client"

   import { useNextRouter } from "@eskais/app-sdk/next"
   import { DataLayer } from "@eskais/app-sdk/react"
   import { useState, type ReactNode } from "react"

   import { createDataClient } from "@/components/ui/server-data"

   import { locale } from "./locale"

   export function DataProviders({ children }: { children: ReactNode }) {
     const router = useNextRouter()
     const [client] = useState(() => createDataClient())
     return (
       <DataLayer client={client} router={router} locale={locale}>
         {children}
       </DataLayer>
     )
   }
   ```

3. **Replace the screen.** The whole list, with its filter in the URL, is `ResourcePage resource={tasks}` or `ResourceTable resource={tasks}`. A list of your own keeps its markup and swaps the state for the hook:

   ```tsx
   // after: admin/tasks-screen.tsx
   const { view } = useView(tasks)
   const list = useResourceList(tasks, { view })
   // list.rows, list.isLoading, list.error; view.setFilter("status", status) writes the URL
   ```

4. **Move the writes** to `useResourceMutations(tasks)` or a `defineAction`, so a save refreshes every list that shows the record.
5. **Delete what the resource now does**: the `useEffect`, the loading and error state, the query string, the error-body parsing. Keep the screen's markup and words.

Do one screen at a time; the rest of the app keeps working, since a resource and a bare `fetch` don't share state. Once two screens show the same records, both should be on the resource.

**A server component that fetches by hand** moves the same way. This is the server version of the list above:

```tsx
// app/(signed-in)/projects/page.tsx, before
import { cookies } from "next/headers"

export default async function ProjectsPage() {
  const cookie = (await cookies()).toString()
  const response = await fetch(`${process.env.BACKEND_URL}/api/projects?page=1`, { headers: { cookie } })
  const { items } = (await response.json()) as {
    items: { id: number; name: string }[]
  }
  return (
    <ul>
      {items.map((project) => (
        <li key={project.id}>{project.name}</li>
      ))}
    </ul>
  )
}
```

It becomes the resource above, a service that forwards the request's cookie, and `resourcePage` in the same file. The list is still in the HTML the server sends, now with paging, sorting, filters in the URL, forms and refreshes (`references/nextjs.md`, "Where each piece goes", has each file; `app-next-backend` writes them):

```tsx
// app/(signed-in)/projects/[[...path]]/page.tsx
import { resourcePage } from "@eskais/app-sdk/next/server"

import { getSession } from "@/admin/backend-session"
import { projects } from "@/admin/projects"
import { ProjectsScreen } from "@/admin/projects-screen"
import { serverServices } from "@/admin/server-services"

const page = resourcePage(projects, {
  render: () => <ProjectsScreen />,
  session: getSession,
  signIn: "/sign-in",
  services: serverServices,
})

export default page.Page
```

### Why not to stop early

The step that touches a screen moves it. These reasons for leaving the move to a later step don't hold:

- **"It needs app-wide integration"**: it needs one `DataLayer` around the screens that use resources, in the layout you already have. No `NavShell`, no new routes, no other screen changes.
- **"Limited scope"**: the scope is the screen you're building, and so is the move. A brief that names a screen asks for that screen to work, and a resource is how it works here.
- **"A follow-up"**: nobody comes back to move it, and each screen added on the old pattern is one more to move, without the cache, session scope, permissions, error policy or refreshes.

### What checks it

- `eskais/data-through-resource` (the `lint-rules` item) reports each of these shapes as an error in a project that depends on `@eskais/app-sdk` or has this skill: a `fetch` to `/api` or to `${backend}/api` (in a component, a server component or a page), a server component that calls a service's `list()` and draws the rows, a `QueryClient` of your own, or a `useEffect` + `fetch` + `useState` load. Fix the code, don't silence it. Only a call that isn't records (sign-in with a provider, an upload, a third-party API) keeps its `fetch`, with `// oxlint-disable-next-line eskais/data-through-resource -- <why>` on the line before.
- With the mockup CLI in the project, `npx eskais-mockup inspect` prints `app-sdk <version>  resources <count>  data-layer <files>`. A `warning` line under it (App SDK installed with no resource, no `DataLayer`, a raw `fetch` outside a resource, a `QueryClient` of your own) is work to do before you report. Without the CLI, search the sources for `defineResource`, `fetch(` and `new QueryClient`.

## App SDK or `server-data`

Eskais UI has two data layers, one on top of the other. Pick one per app:

| Layer                                 | For                                                                                                                          | Declares a record with                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| App SDK                               | screens over data in an app: resources, lists, records, forms, permissions, session, navigation                              | `defineResource<T>()({ key, schema, service })` from `@eskais/app-sdk`         |
| `server-data` (the `eskais-ui` skill) | one table, list or combobox over a custom source, with no app around it: a widget in a page that otherwise doesn't list data | `defineServerResource({ key, fetch })` from `@/components/ui/use-server-query` |

- App SDK sits on `server-data`: `ResourceTable` is a `ServerDataTable`, `ResourceList` a `ServerList`, `ResourceCombobox` a `ServerCombobox`, and `DataLayer client={createDataClient()}` is the same query cache. An existing `PageSource` becomes a service with `fromPageSource`.
- Don't mix them for the same records. A `useServerQuery`, `useSourceMutation` or `ServerDataTable` over records that are also a resource skips its session scope, permissions, error policy and refreshes. Use a single block or a hook of App SDK instead.
- Never make a `QueryClient` beside the `DataLayer`'s, also to cache or abort a list: the blocks and hooks share its cache, and a superseded load already aborts.

## A list as its spec draws it

A spec that names its own columns, filters and words is still a `ResourcePage` or a `ResourceTable`: each of those is an option. Never draw a `<table>` with your own sort buttons, checkbox and pager because the default looks different.

```tsx
// admin/devices.tsx
import { ColumnKind, defineQueryCodec, defineResource, FilterKind, flagParam, msg, restService } from "@eskais/app-sdk"
import { z } from "zod"

const device = z.object({
  id: z.number(),
  name: z.string(),
  room: z.string().nullable(),
  battery: z.number(),
  price: z.number(),
  offline: z.boolean(),
})
type Device = z.infer<typeof device>
type DeviceFilter = { offline?: boolean }

export const devicesUrl = defineQueryCodec<DeviceFilter>({ params: { offline: flagParam() } })

export const devices = defineResource<Device>()({
  key: "devices",
  schema: device,
  service: restService<Device, number, DeviceFilter>("/api/devices"),
  title: (row) => row.name,
  columns: [
    { key: "name", sortable: true, link: true },
    { key: "room" },
    { key: "battery", sortable: true, cell: (row) => `${String(row.battery)}%${row.battery < 20 ? " · Low" : ""}` },
    { key: "price", as: ColumnKind.currency, currency: "EUR" },
  ],
  filters: [{ key: "offline", as: FilterKind.checkbox, label: msg("devices.offlineOnly") }],
})
```

```tsx
// admin/devices-screen.tsx
"use client"

import { defineView } from "@eskais/app-sdk"
import { useLocalized, useText } from "@eskais/app-sdk/react"

import { PageHeader } from "@/components/ui/page-header"
import { ResourceTable } from "@/components/ui/resource-table"
import { ServerDataTableFilterUi, ServerDataTableFooter } from "@/components/ui/server-data-table"

import { devices, devicesUrl } from "./devices"

const view = defineView(devices, { codec: devicesUrl, size: 20 })

export function DevicesScreen() {
  const t = useText()
  const resource = useLocalized(devices)
  return (
    <div className="flex flex-col gap-group">
      <PageHeader title={resource.label(2)} actions={<a href="/devices/new">{t("devices.add")}</a>} />
      <ResourceTable
        resource={devices}
        view={view}
        toolbar={false}
        filterUi={ServerDataTableFilterUi.bar}
        footer={ServerDataTableFooter.page}
        labels={{ emptyTitle: t("devices.noMatches"), searchPlaceholder: () => t("devices.search") }}
      />
    </div>
  )
}
```

| The spec asks for                                     | Option                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| a checkbox, "Offline only", `?offline=1`              | `filters: [{ key: "offline", as: FilterKind.checkbox }]` and `flagParam()` in the URL's codec     |
| a note beside a value ("12% · Low"), or an element    | the column's `cell: (row) => …`: text or JSX                                                      |
| the name as a link, a currency, a status pill         | `link: true`, `as: ColumnKind.currency`, `as: ColumnKind.status`                                  |
| a column's heading                                    | `resources.devices.fields.battery` in the catalog                                                 |
| filters always visible above the table, "Page 2 of 5" | `filterUi={ServerDataTableFilterUi.bar}`, `footer={ServerDataTableFooter.page}`                   |
| no views, columns or export                           | `toolbar={false}`                                                                                 |
| its own sentence when nothing matches                 | `labels={{ emptyTitle }}`; the status under the table says "0 results" (`labels={{ noResults }}`) |
| other links or buttons in the header                  | `ResourcePage headerActions`, or your own `PageHeader` over `ResourceTable`                       |
| "12 of 40 online" or a total, over every row          | the resource's `summary` ("What a list says beside its rows" below)                               |
| a screen of its own, also in the Next.js starter      | `navItem(devices, { screens: { list: DevicesScreen } })` in `admin/nav.ts`                        |

"Lists: options, nested resources, links and filters" and "Matching a backend's URL grammar" below have the rest. Draw your own markup over `useResourceList` only for something that isn't a table of records: a map, a feed, cards in a dashboard.

## Schemas and enums

Enums are `as const` objects, never bare string unions, so code compares with `OrderStatus.paid`.

```ts
// admin/schemas.ts
import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export const OrderStatus = {
  pending: "pending",
  paid: "paid",
  shipped: "shipped",
  cancelled: "cancelled",
} as const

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
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Customer = z.infer<typeof customer>

export const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number().min(0),
  status: z.enum(OrderStatus),
  placedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type Order = z.infer<typeof order>

export const orderLine = z.object({
  id: z.number(),
  orderId: z.number(),
  product: z.string(),
  quantity: z.number().int().min(1),
})
export type OrderLine = z.infer<typeof orderLine>
```

An enum's labels, tones and order are declared once with `defineValues`, never as `statusLabels`, `statusTones` and `statusOptions` maps in each screen. A column, its field and its filter, a `ValueBadge` and a workflow's states read it:

```ts
// admin/values.ts
import { defineValues } from "@eskais/app-sdk"

import { Tone } from "@/lib/tone"

import { OrderStatus } from "./schemas"

export const orderStatus = defineValues(OrderStatus, {
  messages: "resources.orders.values.status",
  tones: {
    [OrderStatus.pending]: Tone.warning,
    [OrderStatus.paid]: Tone.info,
    [OrderStatus.shipped]: Tone.success,
    [OrderStatus.cancelled]: Tone.neutral,
  },
})
```

- A label is `labels[value]`, then `<messages>.<value>` in the catalog, then the value. `useLocalized(orderStatus)` words it in the `DataLayer`'s language: `label(value)`, `tone(value)`, `options({ all, only, except })` for a select or a filter, `parse(raw)` for a URL value, and `schema` to validate one.
- On a resource, `{ key: "status", values: orderStatus }` gives the column its labels and tones (a status pill), and the field and the filter of the same key their options. A column's `tones` and `valueLabels` still work, and still win.

## Resources

`defineResource<T>()({ … })` is curried: give the row type, and the id, filter, relations and key are inferred. Columns, fields and filters you leave out come from the schema. Column keys are checked against the row and its relations (`"customer.name"`).

```ts
// admin/resources.ts
import {
  Align,
  belongsTo,
  ColumnKind,
  defineResource,
  FilterKind,
  hasMany,
  Idempotency,
  MobileSlot,
  msg,
  ResourceAction,
  restService,
  RowsMode,
  SortDirection,
} from "@eskais/app-sdk"
import { GlobeIcon, PackageIcon, UsersIcon } from "lucide-react"

import { Tone } from "@/lib/tone"

import {
  country,
  customer,
  CustomerStatus,
  order,
  orderLine,
  type Country,
  type Customer,
  type Order,
  type OrderLine,
} from "./schemas"
import { orderStatus } from "./values"

export const countries = defineResource<Country>()({
  key: "countries",
  icon: GlobeIcon,
  schema: country,
  service: restService<Country, number>("/api/countries", { batch: true }),
  title: (row) => row.name,
  can: (action) =>
    action === ResourceAction.list ||
    action === ResourceAction.get || {
      allowed: false,
      reason: msg("countries.readOnly"),
    },
  staleTime: 60 * 60_000,
})

export const customers = defineResource<Customer>()({
  key: "customers",
  icon: UsersIcon,
  schema: customer,
  service: restService<Customer, number>("/api/customers", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.email,
  relations: {
    country: belongsTo(() => countries, { key: "countryId" }),
    orders: hasMany("orders", { foreignKey: "customerId" }),
  },
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "country.name", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [CustomerStatus.active]: Tone.success,
        [CustomerStatus.blocked]: Tone.destructive,
      },
    },
    { key: "createdAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [{ key: "name" }, { key: "email" }, { key: "country" }, { key: "taxId" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.select }, { key: "country" }],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: msg("customers.blockFirst") }
      : true,
})

export const orderLines = defineResource<OrderLine>()({
  key: "order-lines",
  schema: orderLine,
  service: restService<OrderLine, number>("/api/order-lines", { batch: true }),
  title: (row) => row.product,
})

export const orders = defineResource<Order>()({
  key: "orders",
  icon: PackageIcon,
  schema: order,
  service: restService<Order, number>("/api/orders", { batch: true }),
  title: (row) => row.number,
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    lines: hasMany(() => orderLines, {
      foreignKey: "orderId",
      mode: RowsMode.inline,
    }),
  },
  columns: [
    { key: "number", sortable: true, mobile: MobileSlot.title },
    { key: "customer", mobile: MobileSlot.description },
    {
      key: "total",
      as: ColumnKind.currency,
      align: Align.end,
      sortable: true,
      mobile: MobileSlot.meta,
    },
    { key: "status", values: orderStatus },
    { key: "placedAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  filters: [{ key: "status", as: FilterKind.multiSelect }, { key: "customer" }],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  refresh: { interval: 20_000, onFocus: true },
  concurrency: { version: (row) => row.updatedAt },
})
```

- `key` is stable. It names the cache entries, the agents' tools, saved views, the routes (`/customers`) and the catalog's `resources.<key>` texts.
- `can(action, row)` runs after the session's permissions. Without a row it answers for the resource (the New button, a route); with one, for that record. Return a refusal with a `msg()` reason, never `false`.
- `relations` are read in batches (`getMany`, or `?ids=` with `batch: true`), never one request per row:
  - `belongsTo` is the related title in a column and a combobox in forms;
  - `hasMany` is a tab on the record page (`/customers/7/orders`); `mode` changes it: `RowsMode.section` is its table always in view under the values, `RowsMode.list` a read-only list there, `RowsMode.inline` rows edited in the form;
  - `manyToMany` is chips;
  - `embeds(schema)` is a subdocument (`shipping.city`), or a list of them. On the record page each shows formatted like a table's column, with the kind its form field (`FieldKind.currency`) or its type gives; `embeds(z.array(line), { columns: [{ key: "price", as: ColumnKind.currency, currency: "USD" }, { key: "quantity" }] })` picks, orders and words the columns (`resource.embeddedColumns("lines")` reads them).
- `detail: { tabs, sections, aside }` adds to the record page. `detail: { primary: "orders.markPaid" }` names the action it highlights; while that can't run on the record, Edit is the highlighted button, and the other actions go in a "More actions" menu. `detail: { editable: true }` makes `/products/7` the record's edit form, with its actions, delete, conflict alert, history and tabs around it, for a session that may update it; one that can't sees the values. `<ResourceDetail editable>` does it for one page. `routes: { base, create, edit, list, detail }` renames segments or replaces a screen with your component; a nav item's `screens` does it without an import cycle (`permissions-and-nav.md`, "Screens of your own").
- `refresh` reloads lists and the record page on an interval or on focus. With the default `NewRows.hold`, new rows wait behind "Show N new rows" instead of moving the table.

## Assignment

A record "assigned to" a user (`assigneeId`, or `null`) is one `assignee` declaration: the filter's **Me** and **Unassigned**, the form's `null`, the "Unassigned" cell and an "Assign to me" action that writes the session's user. Never write `<option value="me">` or `row.assignee?.name ?? "Unassigned"` by hand.

```ts
// admin/tickets.ts
import { defineAssignee, defineResource, defineValues, restService, type Option, type Resource } from "@eskais/app-sdk"
import { z } from "zod"

import { Tone } from "@/lib/tone"

export const TicketStatus = {
  open: "open",
  pending: "pending",
  closed: "closed",
} as const

export const ticket = z.object({
  id: z.number(),
  subject: z.string(),
  status: z.enum(TicketStatus),
  assigneeId: z.number().nullable(),
})
export type Ticket = z.infer<typeof ticket>

export const agents: readonly Option[] = [
  { value: "7", label: "Ana Ruiz" },
  { value: "9", label: "Marc Soler" },
]

const agentName = (id: number | null) => agents.find((agent) => agent.value === String(id))?.label

export const ticketStatus = defineValues(TicketStatus, {
  messages: "resources.tickets.values.status",
  tones: {
    [TicketStatus.open]: Tone.info,
    [TicketStatus.pending]: Tone.warning,
    [TicketStatus.closed]: Tone.neutral,
  },
})

export const ticketAssignee = defineAssignee<Ticket>()({
  resource: (): Resource<Ticket, number> => tickets,
  key: "assigneeId",
  parse: Number,
})

export const tickets = defineResource<Ticket>()({
  key: "tickets",
  schema: ticket,
  service: restService<Ticket, number>("/api/tickets"),
  title: (row) => row.subject,
  columns: [
    { key: "subject" },
    { key: "status", values: ticketStatus },
    ticketAssignee.column({ cell: (row) => agentName(row.assigneeId) }),
  ],
  filters: [{ key: "status" }, ticketAssignee.filter(agents)],
  actions: (): readonly unknown[] => [ticketAssignee.assignToMe],
})
```

- The filter's values are `AssigneeToken.me` and `AssigneeToken.none`. A backend that takes other tokens gets them through `ticketAssignee.param` in its `defineQueryCodec` (`tokens: { none: "unassigned" }`); one that stores ids reads the filter through `ticketAssignee.filterFor(filter, context.session)` in its route handler's service.
- In a form or a select, `fieldOptions(agents)` starts with "Unassigned" as `""`, and `value(raw)` turns `""` back into `null`.
- `assignToMe` writes `session.user.id` (or `me(session)`), and refuses "It's already assigned to you." and, without a user, "Only a signed-in user can take it."
- `resource` is a function so the resource's own columns and filters can use the helper.

## Services

A service is a `ResourceService`: `list`, `get`, `create`, `update` and `remove` are required, and `count`, `getMany`, `restore`, `export` and `versionOf` are optional. Every method takes a `CallContext` (`signal`, `session`, `idempotencyKey`). Pass `signal` to `fetch`.

| Backend                         | Use                                                                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Plain REST                      | `restService(base, { batch, query, paths, pageBase, params, filterParams, read, updateMethod, version, errorFormat, mapError })` |
| Spring Data                     | `springService(base, { springFilter, slice, query, paths, version, errorFormat })`                                               |
| Prototype, tests, demos         | `memoryService(schema, { seed, count, latency, failRate, versioned })`                                                           |
| A read-only API, report or log  | `readOnlyService({ capabilities, list, get })`: every write is refused with a reason                                             |
| An existing Eskais `PageSource` | `fromPageSource(source, { get, create, update, remove })`                                                                        |
| Anything else                   | an object with the contract's methods; throw `problemDetailError(response)` on a failed response                                 |

```ts
// admin/services.ts
import {
  isPagePosition,
  memoryService,
  PagePositionKind,
  problemDetailError,
  readOnlyService,
  restService,
  type CallContext,
  type Page,
  type Query,
} from "@eskais/app-sdk"
import { z } from "zod"

import { customer, type Customer } from "./schemas"

export const customerApi = restService<Customer, number>("/api/v2/customers", {
  batch: { size: 50 },
  pageBase: 0,
  params: { page: "page", size: "limit", search: "q" },
  updateMethod: "PUT",
})

export const demoCustomers = memoryService(customer, {
  seed: 7,
  count: 200,
  latency: [80, 400],
  versioned: true,
})

const auditEntry = z.object({
  id: z.string(),
  actor: z.string(),
  message: z.string(),
  at: z.iso.datetime(),
})
export type AuditEntry = z.infer<typeof auditEntry>

async function getJson(url: string, { signal, session }: CallContext): Promise<unknown> {
  const response = await fetch(url, {
    signal,
    headers: { authorization: `Bearer ${(await session?.token?.()) ?? ""}` },
  })
  if (!response.ok) throw await problemDetailError(response)
  return response.json()
}

export const auditLog = readOnlyService<AuditEntry, string>({
  capabilities: { position: PagePositionKind.page },
  async list(query: Query<Record<string, unknown>>, context: CallContext): Promise<Page<AuditEntry>> {
    const page = isPagePosition(query.position) ? query.position.page : 1
    const body = z
      .object({ items: z.array(auditEntry), total: z.number() })
      .parse(await getJson(`/api/audit?page=${String(page)}&size=${String(query.size)}`, context))
    return {
      items: body.items,
      total: body.total,
      hasMore: page * query.size < body.total,
    }
  },
  async get(id, context) {
    return auditEntry.parse(await getJson(`/api/audit/${encodeURIComponent(id)}`, context))
  },
})
```

Swap a resource's service for `memoryService` while the API doesn't exist yet; the screens don't change.

### A real backend

No backend yet, or one you specify: `npx app-sdk openapi` writes its contract from the resources (`references/backend-contract.md`).

Don't write an `api.ts` that maps errors, versions or paths by hand: the service options cover them. Read the backend's contract (its error bodies, how it checks versions, where the list lives), then pick a row:

| The backend                                                                  | Service         | `errorFormat`        | `version`                                                                         | `paths`                                                     |
| ---------------------------------------------------------------------------- | --------------- | -------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Plain REST: `{ message, code }`, 422 `errors: [{ field, code, message }]`    | `restService`   | `ErrorFormat.rest`   | `bodyVersion()`: `version` in the body, 409 `version_conflict` with `current`     | only when an operation isn't at the base                    |
| Plain REST that checks `If-Match`                                            | `restService`   | `ErrorFormat.rest`   | `ifMatchVersion()`: 412 then the form reads again                                 | as above                                                    |
| Spring Data REST: 400 `errors: [{ entity, property, … }]`, `If-Match`/`ETag` | `springService` | `ErrorFormat.spring` | `ifMatchVersion()`, or `{ read: VersionRead.field, quote: true }` without `ETag`s | `list: "/api/products/search/filter"` when it filters there |
| Your own Next.js route (`resourceHandler`)                                   | `restService`   | default (`auto`)     | the resource's `concurrency`                                                      | none                                                        |

```ts
// admin/backend-services.ts
import { bodyVersion, ErrorFormat, ifMatchVersion, restService, springService } from "@eskais/app-sdk"

import type { Customer, Order } from "./schemas"

export const orderApi = restService<Order, number>("/api/orders", {
  errorFormat: ErrorFormat.rest,
  version: bodyVersion(),
})

export const customerApi = springService<Customer, number>("/api/customers", {
  errorFormat: ErrorFormat.spring,
  version: ifMatchVersion(),
  paths: { list: "/api/customers/search/filter" },
})
```

- The presets put a nested field error (`lines[2].quantity`, `rows[2].sku`) on the form's own field, `lines.2.quantity`.
- Each `code` the backend sends (`required`, `unknown_email`) is worded in the catalog under `errors.codes`, with the field's label as `{field}`; the server's own message shows when there is none (first with `messageSource: ErrorMessage.server`). See "Which sentence a field shows" in actions-and-errors.md.
- `paths` takes `list`, `count`, `create`, `get`, `update` and `remove`; an item path is a base the id goes after, or `(id) => string`. One service, not one for reading and one for writing.
- A 428 (a write without its version) is a `conflict` with the code `precondition_required`, never an edit conflict.
- The rest of the contract is declared once too: its query (`query: defineQueryCodec({ preset: QueryPreset.rest })`, or `QueryPreset.spring`) and the address bar's (the view's `codec`) in "Matching a backend's URL grammar" below, its session with `backendSession` (`session-and-app-state.md`), and the words of its codes in the catalog.

## Screens

`ResourcePage` is a whole screen. It has:

- a header with New, Import and Export;
- scopes as tabs;
- the table, which becomes a card list on narrow screens (`narrow={NarrowLayout.table}` keeps the table, scrolling sideways), under one row with search, filters, views, columns and export (`toolbar`: `false` leaves out the last three, a node replaces them), which the bulk actions take while rows are selected;
- search, filters and saved views in the URL;
- row and bulk actions;
- create and edit forms. A saved create goes back to the list; `afterCreate={AfterCreate.detail}` (or `AfterCreate.edit`, from `@/components/ui/resource-page`) opens the new record instead, and `onCreated(row)` runs after it.

```tsx
// admin/customers-screen.tsx
"use client"

import { FileFormat, ResourceDetailMode, ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { customers } from "./resources"

export function CustomersScreen() {
  return (
    <ResourcePage
      resource={customers}
      form={ResourceFormMode.drawer}
      detail={ResourceDetailMode.page}
      exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }}
      refresh={{ interval: 30_000 }}
    />
  )
}
```

Use the single blocks for a screen of your own: a master and its detail, a record with a related list, or a form on its own page.

```tsx
// admin/customer-panel.tsx
"use client"

import { ResourceFormMode } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"

import { countries, customers, orders } from "./resources"

export function CustomerPanel({ id }: { id: number }) {
  const t = useText()
  const [countryId, setCountryId] = useState<number | null>(null)
  return (
    <div className="flex flex-col gap-group">
      <ResourceDetail resource={customers} id={id} sections={[{ id: "contact", fields: ["email", "country.name"] }]} />
      <ResourceTable
        resource={orders}
        filter={{ customerId: id }}
        columns={["number", "total", "status"]}
        toolbar={false}
      />
      <ResourceForm
        resource={customers}
        id={id}
        mode={ResourceFormMode.dialog}
        trigger={<Button variant="outline">{t("customers.edit")}</Button>}
        fields={["name", "email"]}
      />
      <ResourceCombobox resource={countries} value={countryId} onValueChange={setCountryId} />
    </div>
  )
}
```

`useText` is App SDK's catalog hook (`references/i18n-and-formatting.md`): every text in a sample comes from the catalog.

- `ResourceForm`:
  - without `id` it creates;
  - `mode` is `inline` (the default), `dialog`, `drawer` or `page`;
  - server field errors land on their fields;
  - a conflicting save opens the conflict dialog;
  - `draft` keeps unsaved changes.
- `ResourceTable filter` is fixed (master–detail) and never shows; `ResourcePage baseFilter` does the same for a whole page.
- `ResourceList plain` is a read-only list of records (`ul` and `li`, never a listbox): no views picker, no search, items that don't open, and each item's `actions` (a Revoke button) as its only controls. For a short list under a form, like pending invitations.
- `ResourceCombobox create` (`true` or `CreateMode.form`) offers "Create “x”" for a missing record.

## Views

A view is a list's state: filter, search, sort, page, size, columns, scope and selection. It lives in the URL, with presets and saved views.

```ts
// admin/views.ts
import { defineView, localViews, msg, SortDirection } from "@eskais/app-sdk"

import { orders } from "./resources"
import { OrderStatus } from "./schemas"

export const orderViews = defineView(orders, {
  scopes: [
    {
      id: "pending",
      label: msg("orders.scopes.pending"),
      filter: { status: [OrderStatus.pending] },
      count: true,
    },
    {
      id: "paid",
      label: msg("orders.scopes.paid"),
      filter: { status: [OrderStatus.paid] },
    },
  ],
  presets: [
    {
      id: "big",
      label: msg("orders.presets.big"),
      state: { sort: [{ field: "total", direction: SortDirection.desc }] },
    },
  ],
  size: 50,
  store: localViews(),
})
```

Pass it as `ResourcePage view={orderViews}`. Saved views stay in this browser with `localViews()`.

To share views with the team, keep them on the backend: `defineView(orders, { store: restViews("/api/views", { tenant }), sharing: viewSharing })`. `viewSharing = defineViewSharing({ roles, teams, audiences, canShare, canManage })` holds the rules: only a view's owner changes, shares or deletes it (or whoever `canManage` allows), a share needs `ViewUse.share` (map it in `definePermissions`' `uses`) and reaches only groups `audiences` offers. The table's views menu gets a Share submenu, says "Shared with …", and agents call `shareView(id, ["sales"])` on the list; a refusal fails with why. The backend keeps the views and applies the same rules again, as the OpenAPI contract describes (`GET /api/views?resource=`, `PUT` and `DELETE /api/views/:id`).

### Links to a view

`view.url(state, options)` is the exact address of a list in a given state: the list's path and the query the view writes to the address bar, with its own `codec` and `urlPrefix`, so the link opens on that filter, search, sort, page and scope. `state` applies over the list's first state, not the one on screen; pass `view.getState()` for what the person sees.

```ts
// admin/order-links.ts
import { hashRouter, SortDirection } from "@eskais/app-sdk"

import { OrderStatus } from "./schemas"
import { orderViews } from "./views"

orderViews.url({
  filter: { status: [OrderStatus.pending] },
  sort: [{ field: "total", direction: SortDirection.desc }],
  page: 2,
})
// "/orders?sort=total.desc&page=2&status=pending"

orderViews.url({ scope: "paid" }, { router: hashRouter() }) // "#/orders?scope=paid"
orderViews.url({ search: "acme" }, { path: "/admin/orders", search: "?tab=open" }) // keeps tab=open
```

- An unknown filter or scope, or a page below 1, throws the tagged refusal (`url isn't available: no filter named "x".`), so a link never points at a state the list can't open.
- Never build a list's query by hand (`?status=${…}`): the codec decides names, sort syntax and the first page's number, and a hand-written link drifts from it.
- For a link outside the app (an email, a notification), make it absolute: `new URL(orderViews.url(state), origin).href`.
- Agents get it from the list itself: `ResourcePage` and `ResourceTable` expose `link` on the "Orders list" group, which answers the absolute URL of the view now, or of `{ filter, search, sort, page, scope }` over the first state, and refuses an unknown filter with why. An action of your own that answers with a link returns `view.url(...)` from its `run`.

## Matching a backend's URL grammar

A list's query has two directions, and each takes a `defineQueryCodec`: what the address bar shows (the view's `codec`) and what the service sends (`restService`'s or `springService`'s `query`). Never hand-roll either: declare the grammar the spec and the contract give.

| Need                                                   | Grammar                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `assignee` in the URL, `assigneeId` sent               | `params: { assignee: { name: "assigneeId" } }` on the backend's codec                 |
| `lowStock=1` in the URL, `true` sent                   | `params: { lowStock: flagParam() }` on the URL's; the backend's default writes `true` |
| `me`/`none` tokens for app values                      | `tokenParam({ unassigned: "none" })`                                                  |
| `assigneeId=a,b`                                       | `listParam({ join: "," })`                                                            |
| `sort=-sla`                                            | `sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } }`                   |
| `sort=name,asc&sort=price,desc`                        | `preset: QueryPreset.rest` (pages from 1) or `QueryPreset.spring` (from 0)            |
| `price` in the app, `unitPrice` sent                   | `sort: { aliases: { unitPrice: "price" } }` on the backend's codec                    |
| other names for page and size                          | `page: { name: "p", size: "per_page" }`                                               |
| `offset=50&limit=25`                                   | `page: { style: PageStyle.offset }` (names: `page: { name: "skip", size: "take" }`)   |
| `sortField=name&sortOrder=DESC`                        | `sort: { syntax: SortSyntax.pair, directions: { asc: "ASC", desc: "DESC" } }`         |
| the list somewhere else than the writes                | `restService(base, { paths: { list: "/api/products/search/filter" } })`               |
| URL state that isn't a list (`date`, `kind`, `past=1`) | `defineUrlState(schema, { params: { past: flagParam() } })`                           |

```ts
// admin/ticket-query.ts
import {
  defineQueryCodec,
  flagParam,
  PageStyle,
  QueryPreset,
  restService,
  SortSyntax,
  springService,
} from "@eskais/app-sdk"

type Ticket = { id: number; subject: string; slaDueAt: string }
type TicketFilter = { status?: string; assignee?: string }

export const ticketsUrl = defineQueryCodec<TicketFilter>({
  sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } },
})

export const ticketService = restService<Ticket, number, TicketFilter>("/api/tickets", {
  query: defineQueryCodec<TicketFilter>({
    preset: QueryPreset.rest,
    params: { assignee: { name: "assigneeId" } },
  }),
})

type Product = { id: number; sku: string; unitPrice: number }
type ProductFilter = { lowStock?: boolean }

export const productsUrl = defineQueryCodec<ProductFilter>({
  sort: { syntax: SortSyntax.signed },
  params: { lowStock: flagParam() },
})

export const productService = springService<Product, number, ProductFilter>("/api/products", {
  paths: { list: "/api/products/search/filter" },
  query: defineQueryCodec<ProductFilter>({
    preset: QueryPreset.spring,
    sort: { aliases: { unitPrice: "price", stockOnHand: "onHand" } },
  }),
})

type Member = { id: string; name: string; role: string }

export const memberService = restService<Member, string>("/api/members", {
  query: defineQueryCodec({
    page: { style: PageStyle.offset },
    sort: { syntax: SortSyntax.pair, directions: { asc: "ASC", desc: "DESC" } },
  }),
})
```

- `/tickets?assignee=me&sort=-sla&page=2` asks `/api/tickets?assigneeId=me&sort=slaDueAt,desc&size=25&page=2`; `/products?lowStock=1&sort=-price&page=3` asks `/api/products/search/filter?lowStock=true&sort=unitPrice,desc&size=25&page=2`; page 3 of members sorted by name descending asks `/api/members?sortField=name&sortOrder=DESC&limit=25&offset=50`. The view's state in between is the app's own: `slaDueAt`, `true`, page 3.
- Pass the URL's codec as `ResourcePage view={{ codec: ticketsUrl }}` (or `defineView(resource, { codec })`), and the same one to `navPage`'s `view` so the server render reads the same page.
- A Next.js route that serves the list takes the backend's codec too: `resourceHandler(resource, { query })`.
- Without a codec nothing changes: the URL keeps `sort=name.asc` and `restService` keeps its own options. `QueryPreset.app` is that default.
- `PageStyle.offset` writes `(page - 1) × size` and reads an offset as the page it falls in; the response's `total` still gives the page count. `SortSyntax.pair` sends the first sort column only, as most backends that take two params sort by one; `repeat: true` sends a `sortField`/`sortOrder` pair per column, in order. `name` and `order` rename the two params.
- The registry's `createUrlCodec(schema, { grammar })` and `ServerDataTable urlState={{ adapter, grammar }}` take the same grammar object (`params`, `search`, `sort`, `page`, `preset`), so the filter components work over a fixed URL too, offset paging and the two-param sort included: `page: { style: "offset" }` and `sort: { syntax: "pair", directions, order, repeat }` (`UrlPageStyle` and `UrlSortSyntax` from `url-grammar` hold the same values).
- `resourceHandler` caps the size at `maxPageSize` and serves from the requested row: `offset=500&limit=500` under a cap of 100 answers rows 500 to 599, and an offset that isn't a multiple of the served size reads the two pages around it.

## Hooks

Use them for your own widgets: a dashboard card, a feed, an inline toggle. They share the cache with the blocks, are keyed by the session's user and organization, and follow the resource's refresh policy.

```tsx
// admin/pending-orders.tsx
"use client"

import { useFormat, useLocalized, useResourceCount, useResourceList, useView } from "@eskais/app-sdk/react"

import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"

import { orders } from "./resources"
import { OrderStatus } from "./schemas"

const pending = { status: [OrderStatus.pending] }

export function PendingOrders() {
  const resource = useLocalized(orders)
  const fmt = useFormat({ currency: "EUR" })
  const { view } = useView(orders, undefined, { url: false, size: 10 })
  const list = useResourceList(orders, { view, filter: pending })
  const count = useResourceCount(orders, pending)
  if (list.isLoading) return <Skeleton className="h-control" />
  return (
    <section className="flex flex-col gap-items" aria-label={resource.label(2)}>
      <Badge>{fmt.number(count.count ?? 0)}</Badge>
      <ul className="flex flex-col gap-items">
        {list.rows.map((row) => (
          <li key={row.id} className="flex justify-between gap-inline">
            <span>{resource.title(row)}</span>
            <span>{fmt.currency(row.total)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
```

Write through `useResourceMutations`, never a bare `fetch`: it fails with the reason when the resource's `can` or the session refuses, goes through the error policy, sends the version, and refreshes every list that shows the record.

```tsx
// admin/ship-switch.tsx
"use client"

import { useLocalized, useResourceMutations } from "@eskais/app-sdk/react"

import { Switch } from "@/components/ui/switch"

import { orders } from "./resources"
import { OrderStatus, type Order } from "./schemas"

export function ShipSwitch({ order }: { order: Order }) {
  const resource = useLocalized(orders)
  const { update } = useResourceMutations(orders)
  return (
    <Switch
      aria-label={resource.fieldLabel("status")}
      checked={order.status === OrderStatus.shipped}
      onCheckedChange={(shipped) =>
        void update(
          order.id,
          { status: shipped ? OrderStatus.shipped : OrderStatus.paid },
          { optimistic: true, version: order.updatedAt },
        )
      }
    />
  )
}
```

| Hook                                                            | Gives                                                                                                             |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `useResourceList(resource, { view, filter, refresh })`          | `rows`, `summary`, `total`, `isLoading`, `isFetching`, `error`, `refetch`, `newRows`, `showNewRows`               |
| `useResource(resource, id, { paths, refresh })`                 | `row`, `version`, `isLoading`, `error`, `refetch`; `paths` reads relations with it, `refresh: { interval }` polls |
| `useResourceCount(resource, filter, { refresh: { interval } })` | a count, for tabs, badges and a polled "3 new tickets"; a 429 keeps the last count                                |
| `useResourceOptions(resource, { filter, label, value })`        | every row of a small resource as `{ value, label }` options, cached; `truncated` past `limit`                     |
| `useResourceFeed(resource, { filter, sort, size })`             | an endless list: `rows`, `hasMore`, `loadMore()`                                                                  |
| `useResourceMutations(resource)`                                | `create`, `update(id, patch, { version, optimistic })`, `remove`, `restore`                                       |
| `useView(resource, view?, options)`                             | the snapshot (`state`, `selection`, `views`) and `view`, attached to the router                                   |

Word what a widget shows through `useLocalized(resource)` (`label`, `title`, `fieldLabel`), `useLabels` and `useFormat`, never from raw values.

## Lists: options, nested resources, links and filters

Don't write a loop that reads every page for a select's options. `useResourceOptions` reads all of them (at the service's `maxPageSize`, up to `limit`, 1000 by default, with a development warning past it) and caches them per filter and session:

```tsx
import { defineResource, restService } from "@eskais/app-sdk"
import { useResourceOptions } from "@eskais/app-sdk/react"
import { z } from "zod"

import { NativeSelect } from "@/components/ui/native-select"

const supplier = z.object({
  id: z.number(),
  name: z.string(),
  active: z.boolean(),
})
type Supplier = z.infer<typeof supplier>

const suppliers = defineResource<Supplier>()({
  key: "suppliers",
  schema: supplier,
  service: restService<Supplier, number>("/api/suppliers"),
})

export function SupplierSelect(props: { value: string; onChange: (value: string) => void }) {
  const { options } = useResourceOptions(suppliers, {
    filter: { active: true },
    label: (row) => row.name,
  })
  return <NativeSelect options={options} value={props.value} onValueChange={(value) => props.onChange(value ?? "")} />
}
```

`ResourceCombobox all` does the same inside a form: a `Select` of every row instead of a server search. `listAll(resource, context, { filter, max })` is the read without React.

### What a list says beside its rows

An endpoint that answers `{ items, total, slots, inUse }`, an amount over the whole filter or a count per status is still a resource. Declare the extra data as its `summary`; never leave the resource for a `useQuery` and a table of your own because of it.

```ts
// admin/bays.ts
import { defineResource, msg, restService } from "@eskais/app-sdk"
import { z } from "zod"

const bay = z.object({ id: z.string(), order: z.string(), minutes: z.number() })
type Bay = z.infer<typeof bay>

export const bays = defineResource<Bay>()({
  key: "bays",
  schema: bay,
  service: restService<Bay, string>("/api/bays"), // { items, total, slots, inUse }
  columns: [{ key: "order" }, { key: "minutes" }],
  refresh: { interval: 5_000 },
  summary: {
    schema: z.object({ slots: z.number(), inUse: z.number() }),
    line: msg("bays.summary"), // "{inUse} of {slots} slots in use"
  },
})
```

- `line` is a sentence above the list, `stats: ["held", { key: "amount", as: ColumnKind.currency }]` figures, and `totals: { total: "amount" }` a last row under the table, in that column's format.
- It's typed: `useResourceList(bays).summary?.inUse` is a number. It's cached and refreshed with its page, and it covers every row that matches the filter.
- The service finds it in the answer's `summary` or beside the page's own members; nested elsewhere, `read` sets `summary`. In a test or a mockup, `memoryService(schema, { summary: (rows) => ({ slots: 4, inUse: rows.length }) })`.
- Its words can live in the catalog: `resources.bays.summary`, and `resources.bays.fields.summary.<field>` for the figures' labels.

### A day of bookings by time slot

Bookings, appointments or shifts by day, time and room go on `ResourceSchedule` (`shadcn add @eskais/resource-schedule`), not on a grid of slots built by hand. It reads the day's rows with `useResourceOptions` and a date filter (`{ [start]: { from: day, to: day } }` by default, `filter(day)` for your own), places each by its start and end fields (instants, or `"09:30"` for a `FieldKind.time` field) and side by side by a column field. A press on a free slot opens the resource's create form with that slot's start, end and column; a press on a booking opens its edit form:

```tsx
// admin/room-bookings.tsx
import { defineResource, restService } from "@eskais/app-sdk"
import { useResourceOptions } from "@eskais/app-sdk/react"
import { useState } from "react"
import { z } from "zod"

import { ResourceSchedule } from "@/components/ui/resource-schedule"

const place = z.object({ id: z.number(), name: z.string() })
const booking = z.object({
  id: z.number(),
  title: z.string().min(1),
  placeId: z.number(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
})

export const places = defineResource<z.infer<typeof place>>()({
  key: "places",
  schema: place,
  service: restService<z.infer<typeof place>, number>("/api/places"),
  title: (row) => row.name,
})

export const bookings = defineResource<z.infer<typeof booking>>()({
  key: "bookings",
  schema: booking,
  service: restService<z.infer<typeof booking>, number>("/api/bookings"),
  title: (row) => row.title,
  fields: [{ key: "title" }, { key: "placeId" }, { key: "startsAt" }, { key: "endsAt" }],
})

export function RoomBookings() {
  const [day, setDay] = useState("2026-12-10")
  const rooms = useResourceOptions(places)
  return (
    <ResourceSchedule
      resource={bookings}
      day={day}
      onDayChange={setDay}
      start="startsAt"
      end="endsAt"
      column="placeId"
      columns={rooms.options}
      startHour={8}
      endHour={20}
    />
  )
}
```

`defaults(slot)` builds the new record's values yourself, `onOpen(row)` replaces the edit form, `isSlotDisabled(slot)` keeps slots (past ones) from being booked and `timeZone` sets the clock instants are read on. Without a resource, `DaySchedule` (`@eskais/day-schedule`) takes the bookings as data, and `day-schedule-time` has the time helpers (`parseTime`, `timeText`, `spanOnDay`, `slotTimes`, `overlaps`, `instantOf`): don't write your own.

A collection under a parent (`GET /api/projects/{id}/tasks`) is one resource with a `scope`. Put the parent's id in the service's path, and give the item paths their own base:

```ts
import { defineResource, restService } from "@eskais/app-sdk"
import { z } from "zod"

const project = z.object({ id: z.number(), name: z.string() })
const task = z.object({
  id: z.number(),
  projectId: z.number(),
  title: z.string(),
})
type Project = z.infer<typeof project>
type Task = z.infer<typeof task>
type TaskFilter = { projectId?: number; status?: string }
type TaskInput = { projectId: number; title: string }

export const projects = defineResource<Project>()({
  key: "projects",
  schema: project,
  service: restService<Project, number>("/api/projects"),
})

export const tasks = defineResource<Task>()({
  key: "tasks",
  schema: task,
  service: restService<Task, number, TaskFilter, TaskInput>("/api/projects/{projectId}/tasks", {
    paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks" },
  }),
  scope: { parent: () => projects, key: "projectId" },
})

export const launchTasks = tasks.at(7).paths.list() // "/projects/7/tasks"
```

- `{projectId}` comes from the list's filter or the create's body, and leaves the query and the body. A function of the filter (`list: (filter) => …`) works too.
- `batch` and `restore` by ids have no filter to fill `{projectId}` from: give them `paths.getMany` and `paths.restore`.
- Serve it from `app/api/projects/[projectId]/tasks/[[...id]]/route.ts` with `resourceHandler(tasks)`: the id comes from `[[...id]]`, and `projectId` scopes every read and goes into every create.
- `tasks.at(7)` is the resource bound to project 7: it lists only that project's tasks, sends `projectId: 7` on create, drops the project column, field and filter, and its paths are `/projects/7/tasks`, `/projects/7/tasks/new` and `/projects/7/tasks/12`.
- `NavScreen` and `navPage` serve those nested paths once `projects` is in the manifest; the scoped resource needs no nav item. Link to a task from elsewhere with `tasks.paths.record(row)`, which nests it under its own project.
- Without a nested collection, a `hasMany` tab on the parent's page still works: its table is fixed to the parent and its form starts with the parent's id.

A column with `editable: true` edits in the table, with the editor of the form's field of the same key: Enter or F2 opens it, Enter or Tab saves, Escape puts the value back. Text, textarea, email, number, currency, select, radio, date and `belongsTo` fields do; a field that is `readOnly`, or a session without `update`, keeps the value and says why. The save is the resource's update, optimistic, with the record's version; a refusal says what the server said of the field, worded as in a form. A person types a number as the app's language writes it: `1.234,50` in Spanish, where `93.50` works too and `1.234` is 1234. Agents call `editCell(id, column, value)` on the list, with a number or plain text (`"1.234"` is 1.234 in every language).

A press on a row opens its record, except on a control in it. The title's column is a link to the same page by itself (the column of `titleField`, or the first whose value is the title); `link: true` puts the link on another column. A resource with no page per record gets `ResourceTable onRowOpen={false} inlineActions` (or `ResourcePage detail={false} form={false} inlineActions`): rows don't open, and edit, the row's actions and Delete are buttons in a group named "Actions for <title>". `edit={false}` on `ResourceTable` leaves Edit out (`ResourcePage form={false}` does too). `filterUi={ServerDataTableFilterUi.bar}` on either shows every declared filter (checkbox, tokens, `allLabel` included) as a labelled control above the table, kept in the view and the URL like the chips, with a reset button while one is set; `filterToolbar` puts a filter UI of your own in its place, and `footer={ServerDataTableFooter.page}` says "Page 1 of 3". `selectionBar={SelectionBarVisibility.always}` keeps the bar of bulk actions with no row selected ("0 selected", its actions off), for a screen whose bulk actions stay in view. A currency column shows `currency: "USD"` on the column, or the locale's (`defineLocale(code, { currency: "USD" })`).

Filters the blocks draw besides selects and ranges:

| Filter                                                                                                                                     | Draws                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `{ key: "lowStock", as: FilterKind.checkbox }`                                                                                             | one checkbox; checked filters by `true`, unchecked by nothing |
| `{ key: "status", allLabel: msg("…allStatuses") }`                                                                                         | the select's clearing choice says "All statuses"              |
| `{ key: "assigneeId", resource: () => users, tokens: [{ value: "me", label: msg("…me") }, { value: "none", label: msg("…unassigned") }] }` | Me, Unassigned, then every user by name                       |

Write tokens and checkboxes to the backend's words with the codec: `tokenParam({ me: "me", unassigned: "none" })`, `flagParam({ on: "overdue" })`.

`useResourceCount` with the service's `count` shares its request with the total of a `ResourceTable` that shows the same filter. A count that isn't the table's total ("new since") goes in `read: { key: "new", count: (filter, context) => … }`, never on the service; for the list's "N new rows" notice, in `refresh.newRowsCount` (`references/async-and-live.md`).

## A conversation on a record: replies and internal notes

A ticket's (or a claim's, an order's) replies and notes are a `defineThread` under the record's resource, drawn by `ResourceThread` (`npx shadcn@latest add @eskais/resource-thread`). Never write the message list, the Reply/Note switch, the Cmd/Ctrl+Enter handler or the `{ message, ticket }` wrapper by hand, and never use the `Conversation` block for it: that one is a chat log with an AI agent.

```tsx
// admin/ticket-messages.ts
import { defineResource, defineThread, msg, restService, restThread, ThreadMessageKind } from "@eskais/app-sdk"
import { z } from "zod"

const ticket = z.object({
  id: z.number(),
  subject: z.string(),
  status: z.enum(["open", "pending", "closed"]),
})
export type Ticket = z.infer<typeof ticket>

export const tickets = defineResource<Ticket>()({
  key: "tickets",
  schema: ticket,
  service: restService<Ticket, number>("/api/tickets"),
  title: (row) => row.subject,
})

export const ticketMessages = defineThread(tickets, {
  id: "messages",
  source: restThread({
    url: (id) => `/api/tickets/${String(id)}/messages`,
    recordKey: "ticket",
  }),
  can: {
    [ThreadMessageKind.note]: (_ticket, session) =>
      session?.user ? true : { allowed: false, reason: msg("tickets.staffOnly") },
  },
})
```

```tsx
// app/tickets/[id]/ticket-thread.tsx
import { ResourceThread } from "@/components/ui/resource-thread"

import { ticketMessages, type Ticket } from "../../../admin/ticket-messages"

export function TicketThread({ ticket }: { ticket: Ticket }) {
  return <ResourceThread thread={ticketMessages} id={ticket.id} row={ticket} />
}
```

- `restThread` reads `GET url?page=&size=` newest first (an array, or `{ items | messages, total, hasMore, nextCursor }`) and posts `POST url` with `{ kind, body }`. Messages may be `{ id, kind | internal | visibility, body | text, at | createdAt, author: { id, name, role } }`; `map` reads any other shape, `body: (input) => …` sends another.
- A post that answers `{ message, ticket }` (the ticket's status changed with the reply) updates the ticket everywhere: its page, the lists. `recordKey` names where the record is; default `record`.
- Reading needs the ticket's `ResourceAction.get`, posting the kind's `can` or the ticket's `ResourceAction.update`. A kind the session can't post is off; `kinds: [ThreadMessageKind.reply]` offers replies only.
- A 422 `{ errors: [{ field: "body", message }] }` shows under the text, which stays. Agents `reply(text)`, `note(text)` and `loadMore()`.
- Your own layout: `useThread(thread, id, { row })` gives `messages` (oldest first), `can(kind)`, `post({ kind, body })`, `loadMore()`; `ResourceThreadComposer` is the composer alone. Words are the catalog's `thread.*`.
