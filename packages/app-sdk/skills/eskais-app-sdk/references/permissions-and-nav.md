# Permissions and navigation

## Who may: `can`

Who may do what is decided by the backend and read by one `can` on each piece the frontend shows: an action, a resource, a column, a field, an export column, a nav item, a command, a workflow transition, a board's `move`, an assignee, a setting. Tables, forms, actions, navigation, routes and agents all ask it, through the session `app.as(user)` or the `DataLayer` gives them. Every check answers a `Decision`: allowed, or denied with a `reason` and the `rule` that decided. The blocks turn a control off with that reason as its tooltip, and an agent's step fails with it.

Never write `user.role === "admin"` around a button. Give the piece its `can` and let the blocks ask.

The contract is plain JSON, so any backend serves it (Spring, Go, Node):

- `GET /me` answers `{ permissions: string[] }`: the names the person holds.
- A row may carry `can: Record<actionKey, { allowed: boolean, reason?: string }>`: what the backend decided for that row, with its sentence.

`app-sdk openapi` writes both into the document the backend implements (`references/backend-contract.md`).

| `can` returns                | Result                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| `true`                       | allowed                                                                                     |
| `false`                      | denied, with the catalog's `notAllowed` sentence (translated; the app's catalog rewords it) |
| `{ allowed: false, reason }` | denied with that reason: the backend's shape, `Capability`                                  |
| `Hidden`                     | the control isn't rendered                                                                  |

A piece without `can` is allowed, and the server decides. An app that declares nothing is open.

**`can` blocks.** When it says no, nothing is sent: not a person's press, an agent's step, `app.as(user).run`, a workflow transition, a board's move, an update or a remove, whether the row is on the screen, cached or only an id. `check` and `run` always agree.

- **With no row** (⌘K, an agent's tool list, a header button, a select-all by query), a row action's `can` gets `row: undefined` and its answer stands. Write `row?.can?.refund`, and decide what no row means: `row === undefined || row.can?.refund` offers a bulk action on a select-all, and the backend refuses the rows it refuses.
- **By id**, a run or a write reads the row first and applies `can` to it.
- **Fresh rows** come from the cache: every write invalidates what it touched, and lists refetch by their policy. Nothing re-reads a row before a run.
- **The backend re-checks every call it gets.** A 403 or a 409 refreshes the rows the screen holds, so it catches up with the backend's answer.

## Permissions from the backend: `has` and `GET /me`

```ts
// admin/permissions.ts
export const Permission = {
  ordersExport: "orders.export",
  ordersRefund: "orders.refund",
  ordersWrite: "orders.write",
  customersBlock: "customers.block",
  settingsRead: "settings.read",
  cacheClear: "cache.clear",
  ordersRead: "orders.read",
  ordersCancel: "orders.cancel",
  ordersAudit: "orders.audit",
  invoicesIssue: "invoices.issue",
  customersWrite: "customers.write",
  membersInvite: "members.invite",
} as const

export type Me = { id: string; name: string; permissions: readonly string[] }

declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof Permission
    user: Me
  }
}
```

The browser reads the person from the backend:

```ts
// admin/api.ts
import type { Me } from "./permissions"

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  if (!response.ok) throw new Error(`${method} ${path} answered ${String(response.status)}`)
  return (await response.json()) as T
}

export const api = {
  me: () => call<Me>("/api/me"),
  exportOrders: () => call<{ url: string }>("/api/orders/export", "POST"),
  block: (id: number) => call<void>(`/api/customers/${String(id)}/block`, "POST"),
  refund: (id: number, input: { amount: number }) => call<void>(`/api/orders/${String(id)}/refund`, "POST", input),
}
```

```ts
// admin/who-may.ts
import {
  ActionScope,
  type CanContext,
  defineAction,
  defineApp,
  defineResource,
  Hidden,
  restService,
} from "@eskais/app-sdk"

import { money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { api } from "./api"
import { Permission } from "./permissions"

const mayWrite = ({ has }: CanContext) => has(Permission.ordersWrite)

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Order", readOnly: true }),
    total: money({ label: "Total", required: true }),
    margin: money({ label: "Margin", readOnly: true, can: ({ has }) => has(Permission.ordersAudit) || Hidden }),
  },
  can: { create: mayWrite, update: mayWrite, remove: Hidden },
})

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService("/api/customers"),
  title: (row) => row.name,
  fields: { id: number(), name: text({ label: "Name", required: true }) },
})

export const exportOrders = defineAction(orders, {
  id: "orders.export",
  label: "Send the export",
  scope: ActionScope.global,
  can: ({ has }) => has(Permission.ordersExport), // false: off, with the reason
  run: () => api.exportOrders(),
})

export const blockCustomer = defineAction(customers, {
  id: "customers.block",
  label: "Block",
  can: ({ has }) => has(Permission.customersBlock) || Hidden, // not rendered
  confirm: { tone: Tone.destructive },
  run: (row) => api.block(row.id),
})

export const app = defineApp({
  resources: [orders, customers],
  actions: [exportOrders],
  permissions: Permission,
  me: () => api.me(), // GET /me: { id, name, permissions: string[] }
})
```

- `permissions` is the app's names as an `as const` object. With `Register`, `has` takes only its values: `has("orders.exprt")` fails to compile, and `can` gets the registered `user` typed.
- `has(name)` reads `user.permissions`, as `GET /me` sent it. A name the backend sends that the app doesn't declare is never held, so a new permission on the server changes nothing until the app uses it, and asking for an undeclared one warns in development: register the names first, so a misspelt one doesn't compile.
- `me` is how the browser reads the person: `<DataLayer app={app}>` with no `user` calls it, and renders the screens as that person. Pass `user` when the server already has it (`<DataLayer app={app} user={user}>`); `app.as(user)` reads the same `permissions`.
- Every `can` gets `{ has, user }`; an action's also gets the `row` (a row action). A global action has no `row`. No `can` gets the input: whether it's valid is the schema's (`input`) and the server's to say.
- A resource's `can` has an answer or a function per verb: `list`, `get`, `create`, `update`, `remove`, `restore`, `export`, `import`, `history`. The function gets `{ row, has, user }`. A verb you leave out is allowed, as far as the service does it.
- A field's `can({ has, user })` answers `true` or `Hidden`, for the list and its filters, the forms, the record's page, a summary's figures, imports and exports: `can: ({ has }) => has(Permission.ordersMargin) || Hidden`. A plain boolean doesn't compile, and at run time anything but `true` hides the field, a `can` that throws too. Someone who sees it and can't change it is the resource's `locked: { margin: (values, { has }) => !has(Permission.ordersMargin) }`, or `readOnly: true`. The app's search, the history and every agent read leave it out too, also inside a relation or a line, and an agent that names it to filter, sort, export or write is refused as for a name that doesn't exist. While who's signed in loads it counts as hidden. A field nobody is ever shown is `data(schema)`, which takes no `can`.
- Hiding a field in the page never replaces the backend's own check: what the backend sends has already reached the browser. Leave a field the person mustn't read out of the answer.
- A 403 from a run is the server's decision: `run` resolves `{ ok: false, reason: ActionFailure.denied, decision }`, the decision `denied`, `rule: "server"`, with the server's sentence (`reason`, `message`, `detail` or `error` in the body) or the app's "not allowed" sentence. A body that is a `Decision` is taken as it is. A 401 is not a decision: the session ended.

## What the backend decides: a row's `can`

When the answer depends on the record (this order can't be refunded any more, the customer is blocked, it's past the window), the backend decides it and sends it on the row. The action reads it in one line:

```ts
// admin/refund.ts
// GET /api/orders answers [{ id: 7, state: "paid", total: 90, can: { refund: { allowed: false, reason: "Refunds close 30 days after payment." } } }]
import { data, defineAction, defineResource, restService, type Row } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { money, number, text } from "@/components/ui/fields"

import { api } from "./api"

const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Order", readOnly: true }),
    total: money({ label: "Total", readOnly: true }),
    can: data(z.optional(z.object({ refund: capability }))),
  },
})
export type Order = Row<typeof orders>

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  can: ({ row }) => row?.can?.refund, // the backend decided: { allowed, reason }
  input: { amount: money({ label: "Amount", required: true, min: 1 }) },
  error: { overTotal: "More than the order's total." },
  run: (row, input) => api.refund(row.id, input),
})
```

- The button is off with the backend's reason before anyone presses it, and an agent's step fails with it.
- A row action checked with no row (a header button, a check before the row loads) gets `row: undefined`: `row?.can?.refund` is `undefined`, which allows, and `has(…)` still refuses ("Who may: `can`").
- While `me()` loads every check is `unknown`, "Still checking who's signed in"; if it fails, checks stay `unknown`, the page offers a retry, and `useMe()` gives `{ status, error, retry }`. The person is never taken for anonymous on a failure.
- Combine both kinds in one `can`: `({ has, row }) => has(Permission.ordersRefund) && row?.can?.refund`.
- What `can` refuses is never sent, on a row the screen holds or one read by id (`app.as(user).run(refund, { on: 7 })` reads it first). The backend decides again on the call; its 403 or 409 refreshes the rows.

A state that gates a feature (a customer can't be invoiced without a tax id) is the backend's rule. It sends the answer on the row (`can.invoice`), and `can` passes it on: the button turns off with the reason, and the backend refuses the call if the row changed since. Don't compute business rules (a refund window, a credit limit) in the browser: its clock and its copy of the row aren't the backend's.

```ts
// admin/invoice.ts
// GET /api/accounts answers [{ id: 3, taxId: null, can: { invoice: { allowed: false, reason: "Add a tax id first." } } }]
import { data, defineAction, defineResource, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { number, text } from "@/components/ui/fields"

const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

export const accounts = defineResource("accounts", {
  one: "Account",
  other: "Accounts",
  service: restService("/api/accounts"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    taxId: text({ label: "Tax ID", nullable: true }),
    can: data(z.optional(z.object({ invoice: capability }))),
  },
})

export const invoice = defineAction(accounts, {
  id: "accounts.invoice",
  label: "Issue an invoice",
  can: ({ row }) => row?.can?.invoice,
  request: { path: "{id}/invoice" },
})
```

## `Hidden`: leave the control out

`false` shows a control off, with why: a person learns the feature exists and who to ask. `Hidden` leaves it out: the row menu, the toolbar, the palette and the agent's snapshot don't list it. Use it for what a person shouldn't know about, not for what they can't do yet.

```text
can: ({ has }) => has(Permission.customersBlock) || Hidden
```

A command, a nav item and a workflow transition take `Hidden` the same way. `action.visibleFor(target, { session })` answers whether it renders.

## Ask from your own code

`app.as(user)` is the app acting for someone, anywhere: a server, a test, a script. `app.as(user, { agent: { id, name, grant } })` is their agent, never allowed more than its person; `app.as(null)` is anonymous. The same user object gives the same actor.

```ts
// admin/refund-as.ts
import { DecisionKind, ResourceAction } from "@eskais/app-sdk"

import { app } from "./app"
import type { Me } from "./permissions"
import { orders, refund, type Order } from "./refund"

export async function refundAs(user: Me, order: Order, amount: number) {
  const clerk = app.as(user)
  // { kind: "denied", code: "refused", reason: "Refunds close 30 days after payment.", rule: "orders.refund:can" }
  const decision = clerk.check(refund, { on: order })
  const mayEdit = clerk.check([ResourceAction.update, orders], { on: order }).kind === DecisionKind.allowed
  const refunded =
    decision.kind === DecisionKind.allowed && (await clerk.run(refund, { on: order.id, input: { amount } }))
  // { ok: true, value } or { ok: false, reason, message, decision? }
  return { decision, mayEdit, refunded }
}
```

- A target is an action, or `[verbs, resource]` with a `ResourceAction` or a list of them (`[ResourceAction.update, orders]`).
- `check` takes the rows it decides on and answers a `Decision` at once, never a throw. Its `rule` says what decided: `orders.refund:can`, `orders:can`, or `server` for a 403.
- `run` takes rows or ids in `on` (ids are read through the resource first), runs through the app's audit log, and never rejects: `{ ok: true, value }`, or `{ ok: false, reason, message }` with the `decision` for `ActionFailure.denied`, as `useAction`'s run answers.

In React, `<DataLayer app={app}>` acts as `app.as(user)` for the person `me` read, and the hooks read it. `useAction(refund, { on: order }).decision` answers for an action, and its `props` go on a `Button`, which shows the reason in a tooltip; `usePermission(name)` answers whether the person holds a permission:

```tsx
// admin/export-link.tsx
"use client"

import { usePermission } from "@eskais/app-sdk/react"

import { Permission } from "./permissions"

export function ExportLink() {
  const mayExport = usePermission(Permission.ordersExport)
  if (!mayExport) return null
  return <a href="/api/orders/export.csv">Export</a>
}
```

Without a `DataLayer`, `useAction(action, { on, as: app.as(user) })` decides and runs as that user on its own `QueryClient`, as `useActionForm` does.

A definition answers for itself too, and the context always goes last, in one object:

- a check takes `{ session, notAllowed }` and answers a `Decision`: `resource.check(ResourceAction.update, row, { session })`, `action.check(target, { session })`, `nav.checkPath(path, { session })`;
- `app.as(user).run(action, { on, input })` parses the input, checks, and resolves `{ ok: true, value }` or `{ ok: false, reason, message }`, never rejecting; a service call takes `{ session, signal }`;
- a page effect is `attach({ router, session })`, and a hook takes `(definition, options?)`, the row as `on` and booleans as `{ enabled }`.

## Pending: approvals live in the backend

There is no approval logic in the frontend. When a call needs someone's approval, the backend keeps it and answers `202` with a reason:

```json
{ "reason": "A manager approves refunds over 500 €." }
```

- `run` resolves `{ ok: false, reason: ActionFailure.pending, message }`, `message` the backend's sentence. A `switch` over `result.reason` handles it beside `denied`, `invalid`, `unexpected` and the action's own `errors`; it shows as a warning notice with the reason, and the audit records `pending`, "Waiting for approval".
- The package's REST services turn a 202 into that result themselves, its `reason` (or `message`) as the sentence. A `run` of your own throws `new PendingError(reason)` for it.
- The approval inbox is a screen of the backend's, or a resource of your own over its endpoints: list the requests, and approve or reject with actions that carry `data-agent-confirm` through their `confirm`.
- An agent's step that waits for its person's yes is different: that is `needs-approval`, answered through the bridge's `allow` (`references/agent-governance.md`).

## Auth libraries

Sessions stay generic. App SDK reads who is signed in and what they hold; signing in, signing out and tokens stay with your auth library.

| Library                                | Adapter                                                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anything (Firebase Auth, your own JWT) | `GET /me` with `permissions`, through `defineApp({ me })`; or `createSession({ user, tenant, token, permissions })` (`references/session-and-app-state.md`) |
| Better Auth (React)                    | `useBetterAuthUser(authClient.useSession(), Permission, { roles })`: the user with the `permissions` its roles grant, for the `DataLayer`'s `user`          |
| Better Auth (anywhere)                 | `betterAuthUser(data, Permission, options)`: the same without React                                                                                         |
| Better Auth (server)                   | `betterAuthServerSession(auth, headers, options)`, or `betterAuthSession(data, options)`: a `Session` whose `has` asks the access control                   |

The `DataLayer` reads permissions from `user.permissions`, so hand it the user the library's roles grant:

```tsx
// admin/better-auth-providers.tsx
"use client"

import { DataLayer } from "@eskais/app-sdk/react"
import { useBetterAuthUser } from "@eskais/app-sdk/auth/react"
import { createAccessControl } from "better-auth/plugins/access"
import { createAuthClient } from "better-auth/react"
import type { ReactNode } from "react"

import { app } from "./app"
import { locale } from "./locale"
import { Permission } from "./permissions"

const access = createAccessControl({ customers: ["list", "create", "update", "block"], orders: ["list", "update"] })
const admin = access.newRole({ customers: ["list", "create", "update", "block"], orders: ["list", "update"] })
const clerk = access.newRole({ customers: ["list"], orders: ["list", "update"] })

export const authClient = createAuthClient()

const options = { roles: { admin, clerk } }

export function BetterAuthProviders({ children }: { children: ReactNode }) {
  const user = useBetterAuthUser(authClient.useSession(), Permission, options)
  return (
    <DataLayer app={app} user={user} locale={locale}>
      {children}
    </DataLayer>
  )
}
```

Each name of `Permission` is asked of Better Auth's access control: `customers.block` asks `{ customers: ["block"] }`, and the user holds the names its roles grant. Keep `options` stable (module scope or `useMemo`): a new object makes a new user. On the server, `betterAuthServerSession(auth, headers, options)` gives a session whose `has` asks the same.

Check on the server too. `resourceHandler` asks the resource's `can` with the request's session, and `navPage` doesn't read the data of a screen the session may not open.

## `defineNav`: one manifest for the shell

One manifest feeds the sidebar, mobile navigation, breadcrumb, ⌘K palette, keyboard shortcuts and document title.

```ts
// admin/nav.ts
import { count, defineNav, defineShortcuts, defineWords, Hidden, navItem } from "@eskais/app-sdk"
import { LayoutDashboardIcon, SettingsIcon } from "lucide-react"

import { CustomersList, OrdersList } from "./list-screens"
import { OrderPage } from "./order-page"
import { Permission } from "./permissions"
import { countries, customers, orders, orderStatus } from "./resources"

const words = defineWords("nav", {
  operations: "Operations",
  reference: "Reference",
  system: "System",
  dashboard: "Dashboard",
  settings: "Settings",
  newOrder: "New order",
  orders: "Orders",
})

export const nav = defineNav({
  items: [
    {
      group: "operations",
      label: words.operations,
      items: [
        navItem(customers, { shortcut: "g c", mobile: true, screens: { list: CustomersList } }),
        navItem(orders, {
          shortcut: "g o",
          mobile: true,
          badge: count(orders, { status: [orderStatus.values.pending] }),
          screens: { list: OrdersList, detail: OrderPage },
        }),
        { id: "dashboard", label: words.dashboard, icon: LayoutDashboardIcon, to: "/dashboard", shortcut: "g d" },
      ],
    },
    { group: "reference", label: words.reference, collapsible: true, items: [navItem(countries)] },
    {
      group: "system",
      label: words.system,
      items: [
        {
          id: "settings",
          label: words.settings,
          icon: SettingsIcon,
          to: "/settings",
          can: ({ has }) => has(Permission.settingsRead) || Hidden,
        },
      ],
    },
  ],
  shortcuts: defineShortcuts([
    {
      id: "orders.new",
      keys: "n",
      label: words.newOrder,
      group: words.orders,
      run: ({ router }) => router?.navigate(orders.paths.create()),
    },
  ]),
})
```

- `screens` are components of your own in place of a resource's pages ("Screens of your own" below); leave them out for the blocks' screens. `CustomersList` and `OrdersList` are in `nextjs.md`.
- `navItem(resource)` takes its id, label, icon, path, `list` permission and shortcut from the resource.
- `count(resource, filter)` is a live badge through the cache.
- `shortLabel` is a shorter name for the bottom bar and its More ("Orders" for "Purchase orders"); the sidebar, breadcrumb and palette keep `label`, and the palette matches both. Keep it inside the label so the link's name is the label.
- An item's `can` is a `ResourceAction` (asked of its resource) or a function of `{ has, user }`, as `settings` above. An item whose `can` refuses doesn't show.
- The manifest has **no router** here, so it also loads on the server. The browser binds it to the `DataLayer`'s router with `useRoutedNav(nav)`.
- `nav.checkPath(path, { session })` says whether a session may open a path. `NavScreen` and `navPage` ask it.

```tsx
// admin/shell.tsx
"use client"

import { useRoutedNav } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"

import { nav } from "./nav"

export function AdminShell({ brand, children }: { brand: ReactNode; children?: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={brand}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children ?? <NavScreen nav={nav} />}
      </div>
    </NavShell>
  )
}
```

`NavShell` brings the sidebar with favourites and counts, the mobile bar, the palette, the shortcuts and the dialogs host. `NavScreen` renders the current path's resource screen: `/customers`, `/customers/new`, `/customers/7` and `/customers/7/edit`. A path no resource has shows `NavNotFound` (its `fallback` replaces it), and one the session may not open `NavForbidden`. Both take a `title` (and `NavNotFound` a `description`, `NavForbidden` a `reason`); a record's `not-found.tsx` renders `<NavNotFound resource={tasks} />`, worded by `resources.tasks.notFound`. A resource with a `scope` (`tasks` under `projects`) adds its nested paths, `/projects/7/tasks`, served bound to the parent in the path. `NavGuard` wraps a page outside the manifest with the same check.

### Screens of your own

Replace a resource's list, create, record or edit page in the manifest, never with a route beside it: the route loses the permission check, the title, the breadcrumb, the missing-record page and, on Next.js, the prefetch.

```tsx
// admin/order-page.tsx
"use client"

import type { RecordScreenProps } from "@eskais/app-sdk"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceDetail } from "@/components/ui/resource-detail"

import { orderStatus, type Order } from "./resources"

export function OrderPage({ resource, id, row }: RecordScreenProps<Order, number>) {
  return (
    <PageLayout>
      {row.status === orderStatus.values.pending ? (
        <Alert>
          <AlertDescription>{row.number}</AlertDescription>
        </Alert>
      ) : null}
      <ResourceDetail resource={resource} id={id} />
    </PageLayout>
  )
}
```

| On the item                                 | Its component gets      | For                                                      |
| ------------------------------------------- | ----------------------- | -------------------------------------------------------- |
| `navItem(orders, { screens: { list } })`    | `resource`              | the list, or `create`                                    |
| `navItem(orders, { screens: { detail } })`  | `resource`, `id`, `row` | the record, or `edit`; it mounts once the record is read |
| `{ id, label, to, can, screen: TodayPage }` | `item`, `pathname`      | a page that belongs to no resource: Today, a queue       |

A page of no resource types its props as `NavPageProps` (`function TodayPage({ item, pathname }: NavPageProps)`); `pathname` is the path past the mount's `base`, the rest of it for an item with a `match`.

- Start from the block (`ResourcePage`, `ResourceDetail`, `ResourceForm` with the same `resource`) and change a part. The block finds the record already in the cache. Loading, missing, forbidden and failed records show the block's states before your component mounts.
- First look at whether an option covers it. On the record page: `detail: { sections: [{ id, title, content: (row) => … }] }` is a card of your own, and a `hasMany` with `mode: RowsMode.section` is its table always in view instead of a tab, `RowsMode.list` a read-only list (a log).
- `NavScreen`, `nav.routes()` (TanStack) and `navPage` read them from the manifest. A TanStack file route takes them as `resourceRoute.detail(orders, { screens: nav.screensOf(orders) })`.
- A page with a `screen` serves its exact `to`; a `match` on the item widens it.

### Your own shell

`defineNav` doesn't need `NavShell`. With a layout of your own, keep the manifest and read what you need from it:

| Need                          | Use                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| The breadcrumb                | the `nav-breadcrumb` block (`NavBreadcrumb nav={routed}`, it needs only `breadcrumb`), or `nav.trail(pathname)` |
| The document title            | `useDocumentTitle(nav, pathname)`, or `nav.documentTitle(pathname)`; `defineNav({ title })` words it            |
| The current page and the menu | `useNav(routed)`: `location`, `current`, `trail`, `items` (only those the session may open), `navigate(id)`     |
| Whether a path may open       | `nav.checkPath(pathname, { session })`, or `NavGuard` around a page                                             |
| The palette and shortcuts     | the `nav-command` block: `NavCommand nav={routed} commands search`, on its own                                  |

```tsx
// admin/own-shell.tsx
"use client"

import { resolveText } from "@eskais/app-sdk"
import { useDocumentTitle, useLocale, useNav, useRoutedNav } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"

import { nav } from "./nav"

export function OwnShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  const { location, current, items } = useNav(routed)
  const { locale } = useLocale()
  useDocumentTitle(nav, location.pathname)
  return (
    <div className="flex">
      <nav aria-label="Pages" className="flex flex-col">
        {items.map((item) => (
          <a key={item.id} href={item.to} aria-current={item.id === current?.id ? "page" : undefined}>
            {resolveText(item.label, locale)}
          </a>
        ))}
      </nav>
      <main className="flex flex-col">
        <NavBreadcrumb nav={routed} />
        {children}
      </main>
    </div>
  )
}
```

Use your router's link in place of `<a>` (`next/link`, TanStack's `Link`). Leave `documentTitle` to the framework where it titles pages (Next.js metadata).

## The app's palette: `defineCommand` and `defineSearch`

The app has one ⌘K palette: the manifest's pages, the global actions, commands of your own and the records a search finds. `NavShell` opens it, or `NavCommand` (the `nav-command` block) in a shell of your own.

```ts
// admin/commands.ts
import { defineCommand, defineSearch } from "@eskais/app-sdk/features"
import { z } from "zod"

import { Tone } from "@/lib/tone"

import { callJson } from "./http"
import { Permission } from "./permissions"
import { customers, orders } from "./resources"

export const clearCache = defineCommand({
  id: "cache.clear",
  label: "Clear the cache",
  can: ({ has }) => has(Permission.cacheClear),
  confirm: { title: "Clear the cache for everyone?", tone: Tone.destructive },
  run: ({ signal }) => callJson(z.undefined(), "/api/cache", { method: "DELETE", signal }),
})

export const search = defineSearch({
  resources: [
    { resource: customers, fields: ["name", "email"] },
    { resource: orders, fields: ["number"] },
  ],
})
```

```tsx
// admin/palette.tsx
"use client"

import { useRoutedNav } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { NavCommand } from "@/components/ui/nav-command"
import { NavShell } from "@/components/ui/nav-shell"

import { clearCache, search } from "./commands"
import { nav } from "./nav"

export function Admin({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} commands={[clearCache]} search={search}>
      {children}
    </NavShell>
  )
}

/** Or the palette alone, in a shell of your own. */
export function AdminPalette() {
  const routed = useRoutedNav(nav)
  return <NavCommand nav={routed} commands={[clearCache]} search={search} trigger="Search" shortcut="mod+k" />
}
```

- `can({ has, user })` answers as an action's: a command the person can't run shows off, with why, and `Hidden` leaves it out of the palette altogether.
- A command is a global action with a palette entry (`palette.keywords`, `group`): list it in `defineApp({ actions })` and run it like any action, `app.as(user).run(clearCache)`, with its `can` and the app's audit; `clearCache.check({ kind: TargetKind.none }, { session })` asks it.
- Records come from each resource's own search under the session, so the service scopes them to the tenant; rows the session can't `get` are left out. Typing waits 200 ms, a newer text cancels the request, and a resource that fails doesn't hide the others.
- A command with `confirm` (`true`, or its texts and `tone`) asks first; agents need a person's say-so for it. Agents `search(text)` and `run(value)` on the "Command palette" group.
- Render one palette: beside a `NavShell`, a `NavCommand` of your own takes `shortcuts={false}` and no `shortcut`, or the keys are registered twice.

## Typed state in the URL

For a dashboard's filters or tabs outside a resource's view, use `defineUrlState`. The value survives a reload and a shared link, and the server reads the same values.

```tsx
// admin/dashboard-filter.tsx
"use client"

import { defineUrlState } from "@eskais/app-sdk"
import { useText, useUrlState } from "@eskais/app-sdk/react"
import { z } from "zod"

import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control"

export const Period = { week: "week", month: "month", year: "year" } as const

export const dashboardFilter = z.object({ period: z.enum(Period).default(Period.month), page: z.number().default(1) })
export const dashboardState = defineUrlState(dashboardFilter)

const periods = [Period.week, Period.month, Period.year] as const

export function PeriodSwitch({ label }: { label: string }) {
  const t = useText()
  const [filter, setFilter] = useUrlState(dashboardFilter)
  return (
    <SegmentedControl
      aria-label={label}
      value={filter.period}
      onValueChange={(period) => {
        const chosen = periods.find((candidate) => candidate === period)
        if (chosen !== undefined) setFilter({ period: chosen, page: 1 })
      }}
    >
      {periods.map((period) => (
        <SegmentedControlItem key={period} value={period}>
          {t(`dashboard.periods.${period}`)}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
```

A Next.js server component reads the same values with `dashboardState.parse(await searchParams)`.

A URL a spec fixed takes `params`, by field: `defineUrlState(calendar, { params: { past: flagParam(), date: { name: "day" } } })` reads `?day=2027-03-20&past=1`. The schema still validates and sets the defaults; `omitDefault: false` keeps a default in the URL. Give `useUrlState` the same `params` object, declared once outside the component. See "Matching a backend's URL grammar" in `references/data-and-services.md`.

Without a schema library, give `defineUrlState` the params themselves: each one reads, writes and checks its own value, and the state is typed from them.

```ts
// admin/board-state.ts
import { booleanParam, defineUrlState, enumParam, numberParam, textListParam, textParam } from "@eskais/app-sdk"

export const View = { tasks: "tasks", board: "board", calendar: "calendar" } as const
const VIEWS = Object.values(View)

export const boardState = defineUrlState({
  view: enumParam(VIEWS, View.tasks),
  project: textParam(),
  page: numberParam(1, { min: 1, integer: true }),
  archived: booleanParam(),
  tags: textListParam([], { join: "," }),
})
```

- A value a param doesn't hold reads as its default; `textParam()`, `enumParam(values)` and `numberParam()` without a default read `null` when absent.
- `write` keeps each param where the URL had it, and adds a new one at the end. `order: UrlParamOrder.declared` rewrites them in declared order after the URL's other params, which is what a schema state does by default; a schema state takes `order: UrlParamOrder.kept` too.
- `useUrlState(boardState)` reads and writes it through the `DataLayer`'s router; `boardState.parse(location.search)` and `boardState.write(values, location.search)` without one.

## One app definition and its check

`defineApp` gathers what the app defines in one object, beside them (`admin/app.ts`), with no React in it. Every key is optional (`defineApp()` is an open app), and each definition keeps working on its own. The `DataLayer` takes it as `app` with the signed-in `user`, `app-sdk check` checks it, `app-sdk openapi` writes the backend's contract from it (`references/backend-contract.md`), and the Next.js helpers read it (`navPage(nav, { app })`, `resourceHandler(resource, { app })`).

```ts
// admin/app.ts
import { defineApp, MoneyUnits } from "@eskais/app-sdk"

import { api } from "./api"
import { locale, spanish } from "./locale"
import { Permission, type Me } from "./permissions"
import { countries, customers, orders } from "./resources"

export type User = Me

export const app = defineApp({
  resources: [customers, orders, countries],
  permissions: Permission,
  me: () => api.me(),
  locales: [locale, spanish],
  localeChoice: { persist: { cookie: "locale" } },
  money: { currency: "EUR", units: MoneyUnits.minor },
})
```

`money` is how the backend keeps amounts (`references/i18n-and-formatting.md`, "Money"). `locales` are the languages, the default first, and `localeChoice` how a person's is detected, kept and reported; `app.locales` is what `LocaleProvider` and `nextLocale` take (`references/i18n-and-formatting.md`). `permissions` and `me` say what the person holds, and each piece's `can` decides (above). `audit` goes here too (`references/agent-governance.md`). `actions` adds actions of no resource (each resource's own join them). With workspaces (`references/multi-tenancy.md`), `tenant: tenants` makes every resource the tenant's, and `shared: [countries]` lists those every tenant reads alike, whose requests carry none. `endpoints` and `threads` name what else the backend serves, for the contract. `services` are a Next.js server's, by resource key. The nav isn't part of it: pass it where it's drawn (`navPage(nav, { app })`, `checkApp(app, { nav })`).

`app.as(user)` is the app acting for a person (`{ agent }` for their agent, never allowed more): `check` and `run`, in "Ask from your own code" above.

Run `npx app-sdk check` (`pnpm exec`, `bunx`) after a step that adds a resource, an action, a nav item or a language, and in CI. It imports `app.ts`, `src/app.ts`, `lib/app.ts`, `src/lib/app.ts`, `admin/app.ts` or `src/admin/app.ts` (`--app <module>` for another), with its JSX and path aliases, and checks the nav too when that module also exports one, then runs `i18n check` and reads the sources. Errors fail it; `--strict` fails on warnings too. It needs nothing installed in a Vite 8 or Next.js project. In another one, when a module it imports has JSX or an `enum`, it stops with the file and the command that adds Rolldown: run that command once, then the check again.

| Code                          | Fix                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action-label`                | give the action a `label`; one that names a `msg` key needs it in every catalog                                                                                            |
| `untranslated-label`          | keep the word in the first language and give the others theirs with `translate(<definition>, "<language>", { … })`: a label, a description, a placeholder, a confirmation… |
| `unused-translation`          | write the sentence in the definition too, or take it out of the translation                                                                                                |
| `word-modules`                | the check couldn't read some words: keep them in a module Node can import, and export the app's languages or give them to `defineApp`                                      |
| `nav-missing-resource`        | add the resource to `defineApp`, or give the item its own `can`                                                                                                            |
| `destructive-without-confirm` | `confirm: { tone: "destructive", … }` (its button carries `data-agent-confirm`), or an `undo`                                                                              |
| `field-label`                 | give the field a `label`; one that names a `msg` key needs it in every catalog                                                                                             |
| `resource-name`               | write the resource's `one` and `other`, or give the language its own with `translate`: without them its key's English shows                                                |
| `action-request`              | use a `{name}` of the record or the input in the action's `path`, or a service with `request` (`restService`)                                                              |
| `tenant-transport`            | `restService(base, { tenant })`, or list the resource in `shared`                                                                                                          |
| `protected-title`             | write the `title`, `heading` or `description` with fields that have no `can`: everyone who reads the record's name sees them                                               |
| `unchecked-id`                | write the id as `number()` or `text()`: `data` with no schema can't say whether `/orders/7` is a number                                                                    |
| `raw-fetch`                   | read the records through a resource; a call that isn't records keeps its escape-hatch comment                                                                              |

A finding the check can't see through (a `can` that calls a helper returning a refusal) is a warning: read the code before you change it. In a test, `expect(checkApp(app, { nav })).toEqual([])` checks the definitions with no I/O.
