# Data and services

Where records come from and how screens show them: services, lists, views, hooks. How to declare a resource and its fields is in `fields.md`, which defines the `@/admin/resources` the samples below import.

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

1. **Declare the resource once**, with its fields and a service for the backend's shapes. The URL, page and error parsing the `useEffect` did by hand become options:

   ```ts
   // admin/resources.ts
   import { data, defineResource, ErrorFormat, restService } from "@eskais/app-sdk"
   import { defineQueryCodec, QueryPreset } from "@eskais/app-sdk/auth"
   import { z } from "zod/mini"

   import { choice, text } from "@/components/ui/fields"

   import { taskStatus } from "./values"

   export const tasks = defineResource("tasks", {
     one: "Task",
     other: "Tasks",
     service: restService("/api/tasks", {
       errorFormat: ErrorFormat.rest,
       query: defineQueryCodec({ preset: QueryPreset.rest }),
     }),
     title: (row) => row.title,
     fields: {
       id: number(),
       title: text({ label: "Title", required: true, sortable: true }),
       status: choice(taskStatus, { label: "Status", filter: true }),
     },
   })
   ```

2. **Mount the `DataLayer` once** if the app has none yet: one client component around `children` in the layout you already have (`<DataProviders>{children}</DataProviders>` in `app/layout.tsx`), with `createDataClient()`, the router and the locale, and the `app` and its signed-in `user` once there is one. Nothing else in the layout changes:

   ```tsx
   // admin/data-providers.tsx
   "use client"

   import { useNextRouter } from "@eskais/app-sdk/next"
   import { DataLayer } from "@eskais/app-sdk/react"
   import type { ReactNode } from "react"

   import { locale } from "./locale"

   export function DataProviders({ children }: { children: ReactNode }) {
     const router = useNextRouter()
     return (
       <DataLayer router={router} locale={locale}>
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

| Layer                                 | For                                                                                                                          | Declares a record with                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| App SDK                               | screens over data in an app: resources, lists, records, forms, permissions, session, navigation                              | `defineResource(key, { one, other, fields, service, title })` from `@eskais/app-sdk` |
| `server-data` (the `eskais-ui` skill) | one table, list or combobox over a custom source, with no app around it: a widget in a page that otherwise doesn't list data | `defineServerResource({ key, fetch })` from `@/components/ui/use-server-query`       |

- App SDK sits on `server-data`: `ResourceTable` is a `ServerDataTable`, `ResourceList` a `ServerList`, `ResourceCombobox` a `ServerCombobox`, and `DataLayer client={createDataClient()}` is the same query cache. An existing `PageSource` becomes a service with `fromPageSource`.
- Don't mix them for the same records. A `useServerQuery`, `useSourceMutation` or `ServerDataTable` over records that are also a resource skips its session scope, permissions, error policy and refreshes. Use a single block or a hook of App SDK instead.
- Never make a `QueryClient` beside the `DataLayer`'s, also to cache or abort a list: the blocks and hooks share its cache, and a superseded load already aborts.

## A list as its spec draws it

A spec that names its own columns, filters and words is still a `ResourcePage` or a `ResourceTable`: each of those is an option. Never draw a `<table>` with your own sort buttons, checkbox and pager because the default looks different.

```tsx
// admin/devices.tsx
import { defineResource, restService, withUi, numberField } from "@eskais/app-sdk"
import { defineQueryCodec, flagParam } from "@eskais/app-sdk/auth"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { flag, money, number, text } from "@/components/ui/fields"

const battery = withUi(numberField, {
  cell: ({ value }: FieldCellProps<number>) => `${String(value)}%${value < 20 ? " · Low" : ""}`,
  control: lazyControl(() => import("@/components/ui/field-number-control")),
})

export const devicesUrl = defineQueryCodec<{ offline?: boolean }>({ params: { offline: flagParam() } })

export const devices = defineResource("devices", {
  one: "Device",
  other: "Devices",
  service: restService("/api/devices"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    room: text({ label: "Room", nullable: true }),
    battery: battery({ label: "Battery", readOnly: true, sortable: true }),
    price: money({ label: "Price" }),
  },
  filters: { offline: flag({ label: "Offline only" }) },
})
```

```tsx
// admin/devices-screen.tsx
"use client"

import { defineView, defineWords } from "@eskais/app-sdk"
import { useLocalized, useText } from "@eskais/app-sdk/react"

import { PageHeader } from "@/components/ui/page-header"
import { ResourceTable } from "@/components/ui/resource-table"
import { ServerDataTableFilterUi, ServerDataTableFooter } from "@/components/ui/server-data-table"

import { devices, devicesUrl } from "./devices"

const view = defineView(devices, { codec: devicesUrl, size: 20 })
const words = defineWords("devices-screen", {
  add: "Add a device",
  noMatches: "No device matches.",
  search: "Search devices",
})

export function DevicesScreen() {
  const resource = useLocalized(devices)
  const t = useText()
  return (
    <div className="flex flex-col gap-group">
      <PageHeader title={resource.label(2)} actions={<a href="/devices/new">{t(words.add)}</a>} />
      <ResourceTable
        resource={devices}
        view={view}
        filterUi={ServerDataTableFilterUi.bar}
        footer={ServerDataTableFooter.page}
        labels={{ emptyTitle: t(words.noMatches), searchPlaceholder: () => t(words.search) }}
      />
    </div>
  )
}
```

| The spec asks for                                     | Option                                                                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| a checkbox, "Offline only", `?offline=1`              | `filters: { offline: flag({ label: "Offline only" }) }` and `flagParam()` in the URL's codec                                |
| other words for a value                               | the field's `display: (value, row) => …`                                                                                    |
| a note beside a value ("12% · Low"), or an element    | a field with its own cell: `withUi(number, { cell })` (`fields.md`)                                                         |
| a value the backend doesn't send ("Balance")          | the field `balance: money({ label: "Balance", computed: true })` and `computed: { balance: (row) => row.total - row.paid }` |
| a status pill, a badge, plain text                    | `choice(values, { look: ChoiceLook.status })`, `badge`, `text`                                                              |
| the link on another column                            | `column: { link: true }` on its field                                                                                       |
| filters always visible above the table, "Page 2 of 5" | `filterUi={ServerDataTableFilterUi.bar}`, `footer={ServerDataTableFooter.page}`                                             |
| Export, a columns menu, saved views                   | `exporter`, `columnMenu`, `savedViews`: none shows unless you ask                                                           |
| its own sentence when nothing matches                 | `labels={{ emptyTitle }}`; the status under the table says "0 results" (`labels={{ noResults }}`)                           |
| other links or buttons in the header                  | `ResourcePage headerActions`, or your own `PageHeader` over `ResourceTable`                                                 |
| "12 of 40 online" or a total, over every row          | the resource's `summary` ("What a list says beside its rows" below)                                                         |
| a screen of its own, also in the Next.js starter      | `navItem(devices, { screens: { list: DevicesScreen } })` in `admin/nav.ts`                                                  |

A computed field reads the loaded row, so it sorts the loaded page (or the server, by the name its `sortable` gives) and has no filter and no OpenAPI parameter. A figure over every row, or a sum over related records, comes from the backend: a field, or the resource's `summary`.

"Lists: options, nested resources, links and filters" and "Matching a backend's URL grammar" below have the rest. Draw your own markup over `useResourceList` only for something that isn't a table of records: a map, a feed, cards in a dashboard.

## Values: an enum with its words

`defineValues` says each value once, with its label and its tone. The column, the form, the filter, a `ValueBadge`, a board and a workflow read them:

```ts
// admin/values.ts
import { defineValues } from "@eskais/app-sdk"

import { Tone } from "@/lib/tone"

export const taskStatus = defineValues({
  open: { label: "Open", tone: Tone.info },
  done: { label: "Done", tone: Tone.success },
})

export const priority = defineValues({ low: "Low", normal: "Normal", urgent: "Urgent" })
```

- Code compares with `taskStatus.values.open`, never with `"open"`.
- `taskStatus.list` is every value in its order, `label(value)` and `tone(value)` read one, `options({ only, except, all })` fills a select, `parse(raw)` reads a URL's value and `schema` checks one.
- `useLocalized(taskStatus)` gives them in the reader's language. Another language is `translate(taskStatus, "es", { open: "Abierta", done: "Hecha" })`.

## Reads that aren't lists: `defineQuery`

An overview, a computed value or a status to poll has no rows and no ids. `defineQuery` names it: its data is what `read` returns, under the key you give, so a read moves here without changing either.

```ts
// lib/overview.ts
import { defineQuery, QueryAnswer } from "@eskais/app-sdk"
import { z } from "zod"

const overviewSchema = z.object({ open: z.number(), late: z.number() })

export const overview = defineQuery({
  key: ["overview"],
  read: async ({ signal }) => {
    const response = await fetch("/api/overview", { signal })
    if (response.status === 304) return QueryAnswer.unchanged // keeps what this session read last
    return overviewSchema.parse(await response.json())
  },
  schema: overviewSchema,
  refresh: { interval: 8_000, onFocus: true },
})
```

On your own TanStack Query, `@eskais/app-sdk/query` turns a query, a metric or an action into plain options; your own options go beside them:

```tsx
// components/overview-tile.tsx
import { defineAction, defineApp, defineQuery } from "@eskais/app-sdk"
import { mutationOptionsOf, queryOptionsOf } from "@eskais/app-sdk/query"
import { useMutation, useQuery } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"

type User = { id: string }

const overview = defineQuery({
  key: ["overview"],
  read: async ({ signal }) => (await (await fetch("/api/overview", { signal })).json()) as { open: number },
})
const remind = defineAction({
  id: "orders.remind",
  run: async (input: { orderId: number }, { signal }) => {
    await fetch(`/api/orders/${String(input.orderId)}/remind`, { method: "POST", signal })
  },
})
const app = defineApp({ actions: [remind] })

export function OverviewTile({ user, onSent }: { user: User; onSent: () => void }) {
  const me = app.as(user)
  const { data } = useQuery(queryOptionsOf(overview, { me }))
  const send = useMutation({ ...mutationOptionsOf(remind, { me }), onSuccess: onSent })
  return <Button onClick={() => send.mutate({ input: { orderId: 7 } })}>{data?.open ?? 0} open: remind</Button>
}
```

`queryOptionsOf` keys the data under the query's key followed by the person's tenant and user, so two people never share a copy; `invalidateQueries({ queryKey: ["overview"] })` still reaches every copy, and an exact `getQueryData` reads `queryOptionsOf(overview, { me }).queryKey`. `mutate({ on, input })` runs through `me.run`: the input is parsed, the action's `can` applies, and the audit records it; then the action's resource (its lists, records and metrics), the resources showing it and its `invalidates` refresh in the mutation's client (pass `client` beside `me` on TanStack Query before 5.89). A failed write is sent again only when the action is `Idempotency.idempotent` or `key` (one key for every try) and the failure may be retried.

Under a `DataLayer` whose app reads `me()`, the session's user is `null` until it answers. Act as the layer's session and wait for `useMe()`, or the figure is read once as nobody and again as the person:

```tsx
// components/revenue-tile.tsx
import { defineApp, defineQuery, SessionStatus } from "@eskais/app-sdk"
import { queryOptionsOf } from "@eskais/app-sdk/query"
import { useMe, useSession } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"

type User = { id: string }

const revenue = defineQuery({
  key: ["stats", "revenue"],
  read: async ({ signal }) => (await (await fetch("/api/stats/revenue", { signal })).json()) as { total: number },
})
const app = defineApp({ me: async () => (await (await fetch("/api/me")).json()) as User })

export function RevenueTile() {
  const session = useSession<User>()
  const me = app.as(session?.user ?? null, { tenant: session?.tenant })
  const known = useMe().status === SessionStatus.answered
  const { data } = useQuery({ ...queryOptionsOf(revenue, { me }), enabled: known })
  return <p>{data?.total ?? 0}</p>
}
```

Unlike `run`, a mutation rejects when the action fails, because TanStack's `onError`, `error` and retries need a thrown error. The error is an `ActionMutationError<E>`, a `ServiceFailure` that `useMutation` types: its `message` is the person's sentence, `fields` the server's field errors, `cause` what your service threw (`error.cause instanceof ApiError`), `reason` and `failure` are the run's, for the same `switch` as `run`'s result (`send.error?.reason === ActionFailure.pending`, or one of the action's own `errors`), and `decisionOf(error)` is the refusal when the app refused the run (`decisionOf(send.error)?.kind === DecisionKind.denied`).

## What else a resource takes

`fields.md` has the resource, its fields and its rules. The rest:

- `can` has an answer per verb: `can: { update: ({ row, has }) => …, remove: Hidden }`. Each answers `true`, `false` (the catalog's "no permission"), `{ allowed: false, reason }` or `Hidden`. Without a row it answers for the resource (the New button, a route); with one, for that record (`permissions-and-nav.md`). `resource.visibleFor(verb, row, { session })` says whether to offer it at all.
- `actions` is what its record's page, the palette and agents offer. Give a function when they name the resource in turn: `actions: () => [markPaid, refund]`. The first one is the page's main button. Up to three, with Edit and Delete, are all buttons; with more, the first and Edit stay and the rest go in "More actions".
- `detail: { tabs, sections, aside }` adds to the record's page. `detail: { editable: true }` makes the page the record's own form.
- `refresh` reloads lists and the record's page on an interval or on focus. New rows wait behind "Show N new rows" instead of moving the table (`newRows: NewRows.hold`, the default).
- `concurrency: { version: (row) => row.updatedAt }` makes a stale save open the conflict dialog.
- `history: ListHistory.replace` keeps a list's changes out of the browser's history. By default Back undoes a page, a filter or a sort.
- `routes: { base, create, edit }` renames the path's segments. A screen of your own goes on the nav item (`permissions-and-nav.md`, "Screens of your own").

## Assignment

A record "assigned to" a person or nobody is a nullable relation. `assigneeTokens` puts Me and Unassigned in its filter, `unassigned` is what nobody reads as, both in the app's language, and `defineAssignee` gives the action that takes the record:

```ts
// admin/tickets.ts
import { defineResource, defineValues, Filter, restService, type AnyResource, type Row } from "@eskais/app-sdk"
import { assigneeTokens, defineAssignee, unassigned } from "@eskais/app-sdk/features"

import { choice, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const ticketStatus = defineValues({
  open: { label: "Open", tone: Tone.info },
  pending: { label: "Pending", tone: Tone.warning },
  closed: { label: "Closed", tone: Tone.neutral },
})

export const agents = defineResource("agents", {
  one: "Agent",
  other: "Agents",
  service: restService("/api/agents"),
  title: (row) => row.name,
  fields: { id: number(), name: text({ label: "Name" }) },
})

export const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: restService("/api/tickets"),
  title: (row) => row.subject,
  fields: {
    id: number(),
    subject: text({ label: "Subject", required: true }),
    status: choice(ticketStatus, { label: "Status", filter: Filter.multiple }),
    assignee: relation(() => agents, {
      label: "Assignee",
      show: "name",
      input: "assigneeId",
      nullable: true,
      column: { empty: unassigned },
      filter: { tokens: assigneeTokens },
    }),
  },
  actions: () => [ticketAssignee.assignToMe],
})
export type Ticket = Row<typeof tickets>

export const ticketAssignee = defineAssignee<Ticket>()({
  resource: (): AnyResource => tickets,
  key: "assignee",
  parse: Number,
})
```

`key` is the field's. `assignToMe` writes the signed-in person's id under the field's `input`, and is off, with why, on a record that is already theirs. Keep the `: AnyResource` annotation: the resource and its assignee name each other. `ticketAssignee.isMine(row, user)` and `ticketAssignee.filterFor(…)` are for screens of your own.

The filter sends `assigneeId=me` and `assigneeId=none`. For a backend with other words, rename them in its query: `params: { assigneeId: tokenParam({ none: "unassigned" }) }`.

## Services

A resource can do what its service does. `restService`, `springService` and `memoryService` write, so `orders.service.update(id, patch, context)` is there to call. `readOnlyService` takes `list`, `get` or both and writes nothing: the resource refuses `create`, `update` and `remove`, and a service with only `get` is one record, which `ResourceTable`, `ResourceList` and `ResourcePage` don't take:

```ts
// lib/subscription.ts
import { defineResource, readOnlyService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { number, text } from "@/components/ui/fields"

const subscriptionSchema = z.object({ id: z.string(), plan: z.string(), seats: z.number() })

export const subscription = defineResource("subscription", {
  one: "Subscription",
  other: "Subscriptions",
  service: readOnlyService({
    get: async (_id: string, { signal }) =>
      subscriptionSchema.parse(await (await fetch("/api/subscription", { signal })).json()),
  }),
  title: (row) => row.plan,
  fields: {
    id: text(),
    plan: text({ label: "Plan" }),
    seats: number({ label: "Seats" }),
  },
}) // <ResourceTable resource={subscription} /> doesn't compile; ResourceRecord does
```

It's one record at its own path: `navItem(subscription)` links to `/subscription`, which `NavScreen` shows as the record's page, read with `get("")` (the service ignores the id), and an item that asks the session for `get`, not `list`. `/subscription/edit` edits it when the service can update; `/subscription/<id>` still reads a record by id.

A service you type yourself as `ResourceService` may lack a write: call `writesOf(service).create(…)`, which refuses the write it lacks as `forbidden`, or type it `WritableService`.

A service is a `ResourceService`: `list` and `get` are required, `create`, `update` and `remove` are optional (a resource refuses a write its service lacks), and `count`, `getMany`, `restore`, `export` and `versionOf` are optional. Every method takes a `CallContext` (`signal`, `session`, `idempotencyKey`). Pass `signal` to `fetch`.

| Backend                         | Use                                                                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Plain REST                      | `restService(base, { batch, query, paths, pageBase, params, filterParams, read, updateMethod, version, errorFormat, mapError })` |
| Spring Data                     | `springService(base, { springFilter, slice, query, paths, version, errorFormat })`                                               |
| Prototype, tests, demos         | `memoryService({ seed, count, latency, failRate, versioned })`                                                                   |
| A read-only API, report or log  | `readOnlyService({ list, get })`: every write is refused with a reason; `capabilities` only says how `list` pages                |
| An existing Eskais `PageSource` | `fromPageSource(source, { get, create, update, remove })`                                                                        |
| Anything else                   | an object with the contract's methods; throw `problemDetailError(response)` on a failed response                                 |

```ts
// admin/services.ts
import {
  PagePositionKind,
  problemDetailError,
  readOnlyService,
  restService,
  type CallContext,
  type Page,
  type Query,
} from "@eskais/app-sdk"
import { z } from "zod/mini"

export const customerApi = restService("/api/v2/customers", {
  batch: { size: 50 },
  pageBase: 0,
  params: { page: "page", size: "limit", search: "q" },
  updateMethod: "PUT",
})

const auditEntry = z.object({ id: z.string(), actor: z.string(), message: z.string(), at: z.iso.datetime() })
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
    const page = "page" in query.position ? query.position.page : 1
    const body = z
      .object({ items: z.array(auditEntry), total: z.number() })
      .parse(await getJson(`/api/audit?page=${String(page)}&size=${String(query.size)}`, context))
    return { items: body.items, total: body.total, hasMore: page * query.size < body.total }
  },
  async get(id, context) {
    return auditEntry.parse(await getJson(`/api/audit/${encodeURIComponent(id)}`, context))
  },
})
```

With no API yet, `memoryService` makes up the records its resource's fields say. Swap the service later; the screens don't change:

```ts
// admin/rooms.ts
import { defineResource, memoryService } from "@eskais/app-sdk"

import { number, text } from "@/components/ui/fields"

export const rooms = defineResource("rooms", {
  one: "Room",
  other: "Rooms",
  service: memoryService({ seed: 7, count: 200, latency: [80, 400], versioned: true }),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    seats: number({ label: "Seats", required: true, integer: true, min: 1 }),
  },
})
```

In a resource it saves a relation as a backend does: a body with `customer_id: 9` gives the row `customer: { id, name }`, read from the related resource's service; an id nobody has is a 422 at that field, and a filter by `customer_id` finds the row. A line's own relations are saved as sent.

### A real backend

`restService` reads a list answered as an array, or with its rows in `items`, `data` or `content` and how many there are in `total`, `totalElements` or `meta.total`. `app-sdk contract` accepts the same shapes. Give it a `read` only for another one, whose shape the contract then doesn't check.

No backend yet, or one you specify: `npx app-sdk openapi` writes its contract from the resources (`references/backend-contract.md`).

Don't write an `api.ts` that maps errors, versions or paths by hand: the service options cover them. Read the backend's contract (its error bodies, how it checks versions, where the list lives), then pick a row:

| The backend                                                                  | Service         | `errorFormat`        | `version`                                                                     | `paths`                                                     |
| ---------------------------------------------------------------------------- | --------------- | -------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Plain REST: `{ message, code }`, 422 `errors: [{ field, code, message }]`    | `restService`   | `ErrorFormat.rest`   | `bodyVersion()`: `version` in the body, 409 `version_conflict` with `current` | only when an operation isn't at the base                    |
| Plain REST that checks `If-Match`                                            | `restService`   | `ErrorFormat.rest`   | `ifMatchVersion()`: 412 then the form reads again                             | as above                                                    |
| Spring Data REST: 400 `errors: [{ entity, property, … }]`, `If-Match`/`ETag` | `springService` | `ErrorFormat.spring` | `ifMatchVersion()`, or `{ read: "field", quote: true }` without `ETag`s       | `list: "/api/products/search/filter"` when it filters there |
| Your own Next.js route (`resourceHandler`)                                   | `restService`   | default (`auto`)     | the resource's `concurrency`                                                  | none                                                        |

```ts
// admin/backend-services.ts
import { bodyVersion, ErrorFormat, ifMatchVersion, restService } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

export const orderApi = restService("/api/orders", {
  errorFormat: ErrorFormat.rest,
  version: bodyVersion(),
})

export const customerApi = springService("/api/customers", {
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

- a header with the heading, and New when the service creates and `can` allows it;
- the table, which becomes a card list on narrow screens (`narrow={NarrowLayout.table}` keeps the table, scrolling sideways), under one row with the search and the declared filters. The bulk actions take that row while rows are selected;
- search, filters, sort and page in the URL, so Back undoes them;
- the record's page, with Edit and Delete when the service writes and `can` allows them;
- create and edit forms. A saved create opens the new record, or goes back to the list when it has no page to open (`detail={false}`, or a `can` that refuses `get`); `ResourceScreen` does the same. `afterCreate={AfterCreate.list}` (or `AfterCreate.edit`, from `@/components/ui/resource-page`) says otherwise, and `onCreated(row)` runs after it.

Nothing else shows until you ask for it, each in one way:

| To show                                       | Declare                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------- |
| actions in each row's menu                    | `rowActions={[blockCustomer]}`                                                              |
| Edit, Delete or "View history" in that menu   | their verb in `rowActions`: `ResourceAction.update`; without listing when rows open no page |
| actions on the selected rows, with checkboxes | `bulkActions={[blockCustomer, ResourceAction.remove]}`                                      |
| Export                                        | `exporter`: `true` for CSV, `{ formats }` for a menu, or a `defineExport`                   |
| Import                                        | `importer`: a `defineImport`                                                                |
| the menu that shows and hides columns         | `columnMenu`                                                                                |
| saved views                                   | `presets` in the view, or `savedViews`                                                      |
| a record's history                            | `audit: { history }` in the resource                                                        |
| scopes as tabs                                | `scopes`, or `scopes` in the view                                                           |
| a bar of your own above the table             | `toolbar={<OrdersBar />}`                                                                   |

`Hidden` from the resource's `can` leaves a verb out: `can: { remove: ({ has }) => has(Permission.customersDelete) || Hidden }` shows no Delete anywhere to a person without the permission, and its path shows the forbidden page. `false` or a reason keeps it, off, with why.

```tsx
// admin/customers-screen.tsx
"use client"

import { ResourceAction, ResourceDetailMode, ResourceFormMode } from "@eskais/app-sdk"
import { FileFormat } from "@eskais/app-sdk/files"

import { ResourcePage } from "@/components/ui/resource-page"

import { customers } from "./resources"

export function CustomersScreen() {
  return (
    <ResourcePage
      resource={customers}
      form={ResourceFormMode.drawer}
      detail={ResourceDetailMode.page}
      exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }}
      columnMenu
      rowActions={[ResourceAction.update]}
      refresh={{ interval: 30_000 }}
    />
  )
}
```

`ResourceScreen` is the other screens on their own: the record's page, its edit form and the form for a new one, each at its path. `detail` takes `ResourceDetail`'s props, and `RelatedList` adds the first few records of another resource under the values:

```tsx
// admin/customer-screen.tsx
"use client"

import { RelatedList } from "@/components/ui/resource-related-list"
import { ResourceScreen } from "@/components/ui/resource-screen"

import { customers, orders, type Customer } from "./resources"

function recentOrders(customer: Customer) {
  return <RelatedList resource={orders} title="Recent orders" filter={{ customerId: customer.id }} size={5} />
}

export function CustomerScreen() {
  return (
    <ResourceScreen
      resource={customers}
      detail={{
        subtitle: "email",
        sections: [{ title: "Address", fields: ["country"] }],
        after: recentOrders,
      }}
    />
  )
}
```

`after` is a function of the record, declared outside the screen: `react/no-unstable-nested-components` reports one written inside it.

A create opens the new record; `onCreated` replaces that. A record that doesn't exist, one the person can't see and a failed load each get a state of their own, the last with Retry, and a form the person may not use is the forbidden page.

Use the single blocks for a screen of your own: a master and its detail, or a form on its own page.

```tsx
// admin/customer-panel.tsx
"use client"

import { defineWords, ResourceFormMode } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"

import { countries, customers, orders } from "./resources"

const words = defineWords("customer-panel", { edit: "Edit the customer" })

export function CustomerPanel({ id }: { id: number }) {
  const t = useText()
  return (
    <div className="flex flex-col gap-group">
      <ResourceDetail resource={customers} id={id} sections={[{ title: "Contact", fields: ["email", "country"] }]} />
      <ResourceTable resource={orders} filter={{ customerId: id }} columns={["number", "total", "status"]} />
      <ResourceForm
        resource={customers}
        id={id}
        mode={ResourceFormMode.dialog}
        trigger={<Button variant="outline">{t(words.edit)}</Button>}
        fields={["name", "email"]}
      />
      <ResourceCombobox resource={countries} name="countryId" defaultValue={null} />
    </div>
  )
}
```

A screen's sentences go in `defineWords`, and `useText` reads them in the person's language: `t(words.edit)` (`i18n-and-formatting.md`).

- `ResourceForm`:
  - without `id` it creates;
  - `mode` is `inline` (the default), `dialog`, `drawer` or `page`;
  - server field errors land on their fields;
  - a conflicting save opens the conflict dialog;
  - `draft` keeps unsaved changes.
- `ResourceTable filter` is fixed (master–detail) and never shows; `ResourcePage baseFilter` does the same for a whole page.
- `ResourceList plain` is a read-only list of records (`ul` and `li`, never a listbox): no views picker, no search, items that don't open, and each item's `actions` (a Revoke button) as its only controls. For a short list under a form, like pending invitations.
- `ResourceCombobox getLabel` names its records with something other than the resource's `title`.
- `ResourceCombobox` on its own holds the choice: `defaultValue` starts it, `name` sends the id with the `<form>` around it and `onValueChange(id)` reports it; `value` with `onValueChange` holds it yourself.
- `ResourceCombobox create` (`true` or `CreateMode.form`) offers "Create “x”" for a missing record.

## Views

A view is a list's state: filter, search, sort, page, size, columns, scope and selection. It lives in the URL, with presets and saved views.

```ts
// admin/views.ts
import { defineView, localViews, SortDirection } from "@eskais/app-sdk"

import { orders, orderStatus } from "./resources"

export const orderViews = defineView(orders, {
  scopes: [
    { id: "pending", label: "Pending", filter: { status: [orderStatus.values.pending] }, count: true },
    { id: "paid", label: "Paid", filter: { status: [orderStatus.values.paid] } },
  ],
  presets: [
    { id: "big", label: "Largest first", state: { sort: [{ field: "total", direction: SortDirection.desc }] } },
  ],
  size: 50,
  store: localViews(),
})
```

Pass it as `ResourcePage view={orderViews}`. A view with `presets` shows the views menu; without them, `savedViews` does. Saved views stay in this browser with `localViews()`.

The scopes' tabs load apart, beside the list's first page; a route that opens on a list with scopes saves that trip by starting them with its own code: `void import("@/components/ui/resource-page-scopes")` in its loader or `onIntent`.

To share views with the team, keep them on the backend: `defineView(orders, { store: restViews("/api/views", { tenant }), sharing: viewSharing })`. `viewSharing = defineViewSharing({ roles, teams, audiences, canShare, canManage })` holds the rules: only a view's owner changes, shares or deletes it (or whoever `canManage` allows), a share asks `canShare` (default: anyone may, and the backend decides) and reaches only groups `audiences` offers. The table's views menu gets a Share submenu, says "Shared with …", and agents call `shareView(id, ["sales"])` on the list; a refusal fails with why. The backend keeps the views and applies the same rules again, as the OpenAPI contract describes (`GET /api/views?resource=`, `PUT` and `DELETE /api/views/:id`).

### Links to a view

`view.url(state, options)` is the exact address of a list in a given state: the list's path and the query the view writes to the address bar, with its own `codec` and `urlPrefix`, so the link opens on that filter, search, sort, page and scope. `state` applies over the list's first state, not the one on screen; pass `view.getState()` for what the person sees.

```ts
// admin/order-links.ts
import { hashRouter, SortDirection } from "@eskais/app-sdk"

import { orderStatus } from "./resources"
import { orderViews } from "./views"

orderViews.url({
  filter: { status: [orderStatus.values.pending] },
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
import { defineQueryCodec, flagParam, PageStyle, QueryPreset, SortSyntax } from "@eskais/app-sdk/auth"
import { restService } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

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

import { orders, orderStatus } from "./resources"

const pending = { status: [orderStatus.values.pending] }

export function PendingOrders() {
  const resource = useLocalized(orders)
  const fmt = useFormat()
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

import { orders, orderStatus, type Order } from "./resources"

export function ShipSwitch({ order }: { order: Order }) {
  const resource = useLocalized(orders)
  const { update } = useResourceMutations(orders)
  return (
    <Switch
      aria-label={resource.fieldLabel("status")}
      checked={order.status === orderStatus.values.shipped}
      onCheckedChange={(shipped) =>
        void update(
          order.id,
          { status: shipped ? orderStatus.values.shipped : orderStatus.values.paid },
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
// admin/room-select.tsx
import { useResourceOptions } from "@eskais/app-sdk/react"

import { NativeSelect } from "@/components/ui/native-select"

import { rooms } from "./rooms"

export function RoomSelect(props: { value: string; onChange: (value: string) => void }) {
  const { options } = useResourceOptions(rooms, { label: (row) => row.name })
  return <NativeSelect options={options} value={props.value} onValueChange={(value) => props.onChange(value ?? "")} />
}
```

`ResourceCombobox all` does the same inside a form: a `Select` of every row instead of a server search.

### What a list says beside its rows

An endpoint that answers `{ items, total, slots, inUse }`, an amount over the whole filter or a count per status is still a resource. Declare the extra data as its `summary`; never leave the resource for a `useQuery` and a table of your own because of it.

```ts
// admin/bays.ts
import { defineResource, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { number, text } from "@/components/ui/fields"

export const bays = defineResource("bays", {
  one: "Bay",
  other: "Bays",
  service: restService("/api/bays"), // { items, total, slots, inUse }
  title: (row) => row.order,
  fields: {
    id: text(),
    order: text({ label: "Order" }),
    minutes: number({ label: "Minutes" }),
  },
  refresh: { interval: 5_000 },
  summary: {
    schema: z.object({ slots: z.number(), inUse: z.number() }),
    line: "{inUse} of {slots} slots in use",
  },
})
```

- `line` is a sentence above the list, `stats: { held: number({ label: "On hold" }), amount: money({ label: "Total" }) }` the figures, each shown as its field shows it, and `totals: { total: "amount" }` a last row under the table, in that column's format.
- It's typed: `useResourceList(bays).summary?.inUse` is a number. It's cached and refreshed with its page, and it covers every row that matches the filter.
- The service finds it in the answer's `summary` or beside the page's own members; nested elsewhere, `read` sets `summary`. In a test or a mockup, `memoryService(schema, { summary: (rows) => ({ slots: 4, inUse: rows.length }) })`.

### A day of bookings by time slot

Bookings, appointments or shifts by day, time and room go on `ResourceSchedule` (`shadcn add @eskais/resource-schedule`), not on a grid of slots built by hand. It reads the day's rows with `useResourceOptions` and a date filter (`{ [start]: { from: day, to: day } }` by default, `filter(day)` for your own), places each by its start and end fields (instants, or `"09:30"` for a `time` field) and side by side by a column field. A press on a free slot opens the resource's create form with that slot's start, end and column; a press on a booking opens its edit form:

```tsx
// admin/room-bookings.tsx
import { defineResource, restService } from "@eskais/app-sdk"
import { useResourceOptions } from "@eskais/app-sdk/react"

import { datetime, number, relation, text } from "@/components/ui/fields"
import { ResourceSchedule } from "@/components/ui/resource-schedule"

import { rooms } from "./rooms"

export const bookings = defineResource("bookings", {
  one: "Booking",
  other: "Bookings",
  service: restService("/api/bookings"),
  title: (row) => row.title,
  fields: {
    id: number(),
    title: text({ label: "Title", required: true }),
    roomId: relation(() => rooms, { label: "Room", show: "name", load: true, required: true }),
    startsAt: datetime({ label: "Starts", required: true }),
    endsAt: datetime({ label: "Ends", required: true }),
  },
})

export function RoomBookings() {
  const { options } = useResourceOptions(rooms)
  return (
    <ResourceSchedule
      resource={bookings}
      defaultDay="2026-12-10"
      start="startsAt"
      end="endsAt"
      column="roomId"
      columns={options}
      startHour={8}
      endHour={20}
    />
  )
}
```

It keeps the day it shows, from `defaultDay`, and its previous and next buttons move it; `onDayChange(day)` tells you, and `day` instead of `defaultDay` holds it yourself (with `onDayChange` to keep the buttons). `defaults(slot)` builds the new record's values yourself, `onOpen(row)` replaces the edit form, `isSlotDisabled(slot)` keeps slots (past ones) from being booked and `timeZone` sets the clock instants are read on. Without a resource, `DaySchedule` (`@eskais/day-schedule`) takes the bookings as data, and `day-schedule-time` has the time helpers (`parseTime`, `timeText`, `spanOnDay`, `slotTimes`, `overlaps`, `instantOf`): don't write your own.

### A calendar of records

Meetings, shifts or visits across days and weeks go on `ResourceCalendar` (`shadcn add @eskais/resource-calendar`), not on a month grid built by hand. It reads the days shown with a date filter (`{ [start]: { from, to } }` by default, `filter({ from, to })` for your own), places each record by its start and end fields (datetime fields, or date fields for all-day records), and shows a record with a `recurrence` field on each of its dates. A drag saves the new times at once with the record's version; a refusal or a newer record puts it back and says why. A press on empty time adds a record named in place, and a press on an event opens its edit form. It shows one view, the week or `defaultView`; `views={[CalendarView.week, CalendarView.month]}` (from `@/components/ui/event-calendar`) adds the switch between them:

```tsx
// admin/meetings.tsx
import { defineResource, defineValues, restService } from "@eskais/app-sdk"

import { choice, datetime, number, recurrence, text } from "@/components/ui/fields"
import { ResourceCalendar } from "@/components/ui/resource-calendar"
import { Tone } from "@/lib/tone"

const meetingKind = defineValues({
  internal: { label: "Internal", tone: Tone.info },
  client: { label: "Client", tone: Tone.violet },
})

export const meetings = defineResource("meetings", {
  one: "Meeting",
  other: "Meetings",
  service: restService("/api/meetings"),
  title: (row) => row.title,
  fields: {
    id: number(),
    title: text({ label: "Title", required: true }),
    kind: choice(meetingKind, { label: "Kind" }),
    startsAt: datetime({ label: "Starts", required: true }),
    endsAt: datetime({ label: "Ends", required: true }),
    repeat: recurrence({ label: "Repeats", nullable: true, series: { start: "startsAt" } }),
  },
})

export function Meetings() {
  return (
    <ResourceCalendar
      resource={meetings}
      start="startsAt"
      end="endsAt"
      tone={(row) => (row.kind === meetingKind.values.client ? "violet" : "info")}
    />
  )
}
```

Only a repeating record's own date moves; the other dates follow its form. A repeating record whose first date is before the days shown needs a `filter` that still returns it. Without a resource, `EventCalendar` (`@eskais/event-calendar`) takes the events as data.

A collection under a parent (`GET /api/projects/{id}/tasks`) is one resource with a `scope`. Put the parent's id in the service's path, and give the item paths their own base:

```ts
// admin/project-tasks.ts
import { defineResource, restService } from "@eskais/app-sdk"

import { number, relation, text } from "@/components/ui/fields"

export const projects = defineResource("projects", {
  one: "Project",
  other: "Projects",
  service: restService("/api/projects"),
  title: (row) => row.name,
  fields: { id: number(), name: text({ label: "Name", required: true }) },
})

export const projectTasks = defineResource("tasks", {
  one: "Task",
  other: "Tasks",
  service: restService("/api/projects/{projectId}/tasks", {
    paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks" },
  }),
  title: (row) => row.title,
  fields: {
    id: number(),
    projectId: relation(() => projects, { label: "Project", show: "name", load: true, required: true, filter: true }),
    title: text({ label: "Title", required: true }),
  },
  scope: { parent: () => projects, key: "projectId" },
})

export const launchTasks = projectTasks.at(7).paths.list() // "/projects/7/tasks"
```

- `{projectId}` comes from the list's filter or the create's body, and leaves the query and the body. A function of the filter (`list: (filter) => …`) works too.
- `batch` and `restore` by ids have no filter to fill `{projectId}` from: give them `paths.getMany` and `paths.restore`.
- Serve it from `app/api/projects/[projectId]/tasks/[[...id]]/route.ts` with `resourceHandler(tasks)`: the id comes from `[[...id]]`, and `projectId` scopes every read and goes into every create.
- `tasks.at(7)` is the resource bound to project 7: it lists only that project's tasks, sends `projectId: 7` on create, drops the project column, field and filter, and its paths are `/projects/7/tasks`, `/projects/7/tasks/new` and `/projects/7/tasks/12`.
- `NavScreen` and `navPage` serve those nested paths once `projects` is in the manifest; the scoped resource needs no nav item. Link to a task from elsewhere with `tasks.paths.record(row)`, which nests it under its own project.
- Without a nested collection, a `hasMany` tab on the parent's page still works: its table is fixed to the parent and its form starts with the parent's id.

A field with `column: { editable: true }` edits in the table, with its form's control: Enter or F2 opens it, Enter or Tab saves, Escape puts the value back. Text, number, money, choice, date and relation fields do; a field that is `readOnly`, or a session without `update`, keeps the value and says why. The save is the resource's update, optimistic, with the record's version; a refusal says what the server said of the field, worded as in a form. A person types a number as the app's language writes it: `1.234,50` in Spanish, where `93.50` works too and `1.234` is 1234. Agents call `editCell(id, column, value)` on the list, with a number or plain text (`"1.234"` is 1.234 in every language). Every editable cell is named by its column and the record's title before its value ("Status, Ship it Blocked"), so a screen reader, an agent or a test finds it by column (`getByRole("button", { name: /^Status, Ship it/ })`).

A press on a row opens its record, except on a control in it. The title's column is a link to the same page by itself (the first whose value is the title); `column: { link: true }` puts the link on another column. A resource with no page per record gets `ResourceTable onRowOpen={false} inlineActions` (or `ResourcePage detail={false} form={false} inlineActions`): rows don't open, and edit, the row's actions and Delete are buttons in a group named "Actions for <title>". `edit={false}` on `ResourceTable` leaves Edit out (`ResourcePage form={false}` does too). `filterUi={ServerDataTableFilterUi.bar}` on either shows every declared filter (checkbox, tokens, `allLabel` included) as a labelled control above the table, kept in the view and the URL like the chips, with a reset button while one is set; `filterToolbar` puts a filter UI of your own in its place, and `footer={ServerDataTableFooter.page}` says "Page 1 of 3". `selectionBar={SelectionBarVisibility.always}` keeps the bar of bulk actions with no row selected ("0 selected", its actions off), for a screen whose bulk actions stay in view.

`filter: true` asks for one value, and a number, money or a date for a range. `Filter.multiple` takes several. Beyond those:

| Filter                                                                                                   | Draws                                            |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `filters: { lowStock: flag({ label: "Low stock" }) }`                                                    | one checkbox; checked filters, unchecked doesn't |
| `status: choice(orderStatus, { filter: { allLabel: "All statuses" } })`                                  | the choice that clears it, in your words         |
| `assignee: relation(() => agents, { show: "name", filter: { tokens: [{ value: "me", label: "Me" }] } })` | Me, then every agent by name                     |
| `status: choice(orderStatus, { filter: { by: Filter.multiple, initial: ["pending"] } })`                 | a list that opens filtered                       |

Write tokens and checkboxes to the backend's words with the codec: `tokenParam({ me: "me", unassigned: "none" })`, `flagParam({ on: "overdue" })`.

`useResourceCount` with the service's `count` shares its request with the total of a `ResourceTable` that shows the same filter. A count that isn't the table's total ("new since") goes in `read: { key: "new", count: (filter, context) => … }`, never on the service; for the list's "N new rows" notice, in `refresh.newRowsCount` (`references/async-and-live.md`).

## A conversation on a record: replies and internal notes

A ticket's (or a claim's, an order's) replies and notes are a `defineThread` under the record's resource, drawn by `ResourceThread` (`npx shadcn@4.23.0 add @eskais/resource-thread`). Never write the message list, the Reply/Note switch, the Cmd/Ctrl+Enter handler or the `{ message, ticket }` wrapper by hand, and never use the `Conversation` block for it: that one is a chat log with an AI agent.

```ts
// admin/ticket-messages.ts
import { defineThread, restThread, ThreadMessageKind } from "@eskais/app-sdk/features"

import { tickets } from "./tickets"

export const ticketMessages = defineThread(tickets, {
  id: "messages",
  source: restThread({
    url: (id) => `/api/tickets/${String(id)}/messages`,
    recordKey: "ticket",
  }),
  can: {
    [ThreadMessageKind.note]: (_ticket, session) =>
      session?.user ? true : { allowed: false, reason: "Only the team writes notes." },
  },
})
```

```tsx
// app/tickets/[id]/ticket-thread.tsx
import { ResourceThread } from "@/components/ui/resource-thread"

import { ticketMessages } from "@/admin/ticket-messages"
import type { Ticket } from "@/admin/tickets"

export function TicketThread({ ticket }: { ticket: Ticket }) {
  return <ResourceThread thread={ticketMessages} id={ticket.id} row={ticket} />
}
```

- `restThread` reads `GET url?page=&size=` newest first (an array, or `{ items | messages, total, hasMore, nextCursor }`) and posts `POST url` with `{ kind, body }`. Messages may be `{ id, kind | internal | visibility, body | text, at | createdAt, author: { id, name, role } }`; `map` reads any other shape, `body: (input) => …` sends another.
- A post that answers `{ message, ticket }` (the ticket's status changed with the reply) updates the ticket everywhere: its page, the lists. `recordKey` names where the record is; default `record`.
- Reading needs the ticket's `ResourceAction.get`, posting the kind's `can` or the ticket's `ResourceAction.update`. A kind the session can't post is off; `kinds: [ThreadMessageKind.reply]` offers replies only.
- A 422 `{ errors: [{ field: "body", message }] }` shows under the text, which stays. Agents `reply(text)`, `note(text)` and `loadMore()`.
- Your own layout: `useThread(thread, id, { row })` gives `messages` (oldest first), `can(kind)`, `post({ kind, body })`, `loadMore()`; `ResourceThreadComposer` is the composer alone. Words are the catalog's `thread.*`.
