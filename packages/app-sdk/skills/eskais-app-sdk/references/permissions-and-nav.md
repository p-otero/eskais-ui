# Permissions and navigation

## One `can`, asked everywhere

A `Session` says who is signed in and what they may do. Its `can(action, subject)` is the one place permissions live. Tables, forms, actions, navigation, routes and agents all ask it. Answer `true` or a refusal with a reason; the blocks turn the control off with that reason as its tooltip, and an agent's step fails with it.

Never write `user.role === "admin"` around a button. Declare the rule once and let the blocks ask.

## `definePermissions`: roles and per-record rules

Name your app's own operations, map the built-in uses to them, and grant them by role. **Anything not granted is refused** (deny by default).

```ts
// admin/permissions.ts
import { definePermissions, msg, ResourceAction } from "@eskais/app-sdk"

import type { Order } from "./schemas"

export const Op = { read: "read", write: "write", approve: "approve", configure: "configure" } as const
export type Op = (typeof Op)[keyof typeof Op]

export const Role = { admin: "admin", manager: "manager", clerk: "clerk", viewer: "viewer" } as const
export type Role = (typeof Role)[keyof typeof Role]

export type User = { id: string; name: string; role: Role }
export type Claims = { role: Role }

const approvalLimit = 5_000
const readOnly = { allowed: false, reason: msg("permissions.readOnly") } as const
const adminOnly = { allowed: false, reason: msg("permissions.adminOnly") } as const

export const permissions = definePermissions({
  operations: Op,
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.get]: Op.read,
    [ResourceAction.export]: Op.read,
    [ResourceAction.history]: Op.read,
    [ResourceAction.create]: Op.write,
    [ResourceAction.update]: Op.write,
    [ResourceAction.remove]: Op.write,
    [ResourceAction.restore]: Op.write,
    [ResourceAction.import]: Op.write,
    "orders.markPaid": Op.write,
    "settings.read": Op.configure,
  },
  roles: (claims: Claims) => claims.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, write: true, approve: true, configure: true },
      [Role.manager]: { read: true, write: true, approve: true, configure: () => adminOnly },
      [Role.clerk]: { read: true, write: true, configure: () => adminOnly },
      [Role.viewer]: { read: true, configure: () => adminOnly },
    },
    otherwise: { [Role.viewer]: () => readOnly },
    resources: {
      orders: {
        approve: (context, row?: Order) =>
          row === undefined ||
          context.roles.includes(Role.admin) ||
          row.total <= approvalLimit || {
            allowed: false,
            reason: msg("permissions.overLimit", { limit: approvalLimit }),
          },
      },
    },
  },
})

declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof permissions
  }
}
```

- `uses` maps each `ResourceAction`, and each action id you use (`"orders.markPaid"`), to an operation. A use nothing maps is refused. An action can name its operation instead: `defineAction({ requires: Op.approve })`.
- A rule is `true`, `false` or `(context, row?) => true | Refusal`:
  - without a row it answers for the resource as a whole (the New button, a column, a route);
  - with one, it answers for that record.
- `rules.resources` narrow per resource: an operation a resource rule names needs both the role's grant and that rule.
- `rules.otherwise` answers, by role, every operation that role's entry doesn't name: the viewer above refuses `write`, `approve` and any operation added later with the same "read-only" reason. A role without one refuses those with the generic `notAllowed`, so give every role that refuses for one reason an `otherwise`.
- Columns and fields take `requires: Op.x`. Without the operation they aren't there, in tables, forms, the record page and exports.
- Registering `Register` types every `requires` with your operations.

### Ownership: "only the author can edit"

A rule that names the record's owner needs the signed-in person's id in the claims. With a backend that owns the session, the user it reads usually is the claims: `roles: (user: User) => user.role`, then `permissions.session({ user, claims: user, locale })`, in `nextSession` on the server and `usePermissionSession` in the browser. Don't build `createSession({ can })` with a hand-written `canDo(user, action)`: the rule below is the same check, typed, and every block, route and agent asks it.

```ts
// admin/booking-permissions.ts
import { definePermissions, msg, ResourceAction } from "@eskais/app-sdk"

export const Role = { admin: "admin", member: "member" } as const
export type Role = (typeof Role)[keyof typeof Role]

export type User = { id: number; name: string; role: Role }
export type Booking = { id: number; title: string; userId: number }

export const Op = { read: "read", book: "book", cancel: "cancel" } as const

const notYours = { allowed: false, reason: msg("bookings.notYours") } as const

export const permissions = definePermissions({
  operations: Op,
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.get]: Op.read,
    [ResourceAction.create]: Op.book,
    "bookings.cancel": Op.cancel,
  },
  roles: (user: User) => user.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, book: true, cancel: true },
      [Role.member]: { read: true, book: true, cancel: true },
    },
    resources: {
      bookings: {
        cancel: (context, row?: Booking) =>
          row === undefined || context.roles.includes(Role.admin) || row.userId === context.claims.id || notYours,
      },
    },
  },
})
```

The Cancel action then needs no check of its own: the row menu, the record page's button and an agent's call are off for someone else's booking, with "only its owner or an admin can cancel it" as the reason. For a rule that lives with one action rather than the role table, an action's `can` gets the session too: `can: (row, session) => (isRecord(session?.user) && session.user.id === row?.userId) || notYours`.

Build the session in the browser with `permissions.session({ user, claims, locale })`. Next.js builds it on the server with `nextPermissionSession` and rebuilds it in the browser with `usePermissionSession` (see `references/nextjs.md`).

```tsx
// admin/spa-providers.tsx
"use client"

import { DataLayer } from "@eskais/app-sdk/react"
import { useMemo, type ReactNode } from "react"

import { locale } from "./locale"
import { permissions, type User } from "./permissions"

export function SpaProviders({ user, children }: { user: User; children: ReactNode }) {
  const session = useMemo(() => permissions.session({ user, claims: { role: user.role }, locale }), [user])
  return (
    <DataLayer session={session} locale={locale}>
      {children}
    </DataLayer>
  )
}
```

Ask from your own code with `usePermission(op, { resource, row })`. It answers `true` or a refusal with its reason:

```tsx
// admin/approve-button.tsx
"use client"

import { isRefusal } from "@eskais/app-sdk"
import { usePermission } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"

import { Op } from "./permissions"
import { orders } from "./resources"
import type { Order } from "./schemas"

export function ApproveButton({
  order,
  onApprove,
  children,
}: {
  order: Order
  onApprove: () => void
  children: ReactNode
}) {
  const allowed = usePermission(Op.approve, { resource: orders, row: order })
  return (
    <Button disabled={allowed !== true} tooltip={isRefusal(allowed) ? allowed.reason : undefined} onClick={onApprove}>
      {children}
    </Button>
  )
}
```

Outside React: `permissions.check(op, { claims, resource, row })` and `allows(session, op, { resource, row })`. A definition answers for itself too, and the context always goes last, in one object:

- a check takes `{ session, notAllowed }` and answers `true` or a refusal: `resource.check(ResourceAction.update, row, { session })`, `action.check(target, { session })`, `nav.checkPath(path, { session })`;
- `action.execute(target, input, { session })` checks first and rejects with `AppActionRefusedError` when refused; a service call takes `{ session, signal }`;
- a page effect is `attach({ router, session })`, and a hook takes `(definition, target?, options?)`, with booleans as `{ enabled }`.

## Auth libraries

Sessions stay generic. App SDK reads who is signed in, and signing in, signing out and tokens stay with your auth library.

| Library                                | Adapter                                                                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Anything (Firebase Auth, your own JWT) | `createSession({ user, tenant, token, can })`, or `permissions.session(...)`; the contract is in `references/session-and-app-state.md` |
| Better Auth (React)                    | `useBetterAuthSession(authClient.useSession(), { roles, denied })`                                                                     |
| Better Auth (store)                    | `betterAuthStoreSession(store, options)`, which follows sign-in and organization switches                                              |
| Better Auth (server)                   | `betterAuthServerSession(auth, headers)`                                                                                               |
| CASL                                   | `fromCasl(ability, options)`: a rule's `because(...)` becomes the reason                                                               |

```tsx
// admin/better-auth-providers.tsx
"use client"

import { msg, resolveText } from "@eskais/app-sdk"
import { DataLayer, useBetterAuthSession } from "@eskais/app-sdk/react"
import { createAccessControl } from "better-auth/plugins/access"
import { createAuthClient } from "better-auth/react"
import type { ReactNode } from "react"

import { locale } from "./locale"

const access = createAccessControl({ customers: ["list", "create", "update", "block"], orders: ["list", "update"] })
const admin = access.newRole({ customers: ["list", "create", "update", "block"], orders: ["list", "update"] })
const clerk = access.newRole({ customers: ["list"], orders: ["list", "update"] })

export const authClient = createAuthClient()

const options = {
  roles: { admin, clerk },
  signedOut: resolveText(msg("permissions.signedOut"), locale),
  denied: resolveText(msg("permissions.denied"), locale),
}

export function BetterAuthProviders({ children }: { children: ReactNode }) {
  const session = useBetterAuthSession(authClient.useSession(), options)
  return (
    <DataLayer session={session} locale={locale}>
      {children}
    </DataLayer>
  )
}
```

`customers.block` asks Better Auth's access control for `{ customers: ["block"] }`, and `create` on customers for `{ customers: ["create"] }`. Keep `options` stable (module scope or `useMemo`): a new object makes a new session. With a language switch, build them in a `useMemo` over the current locale.

Check on the server too. `resourceHandler` asks the resource's `can` with the request's session, and `navPage` doesn't read the data of a screen the session may not open.

## `defineNav`: one manifest for the shell

One manifest feeds the sidebar, mobile navigation, breadcrumb, ⌘K palette, keyboard shortcuts and document title.

```ts
// admin/nav.ts
import { count, defineNav, defineShortcuts, msg, navItem } from "@eskais/app-sdk"
import { LayoutDashboardIcon, SettingsIcon } from "lucide-react"

import { CustomersList, OrdersList } from "./list-screens"
import { OrderPage } from "./order-page"
import { countries, customers, orders } from "./resources"
import { OrderStatus } from "./schemas"

export const nav = defineNav({
  items: [
    {
      group: "operations",
      label: msg("nav.operations"),
      items: [
        navItem(customers, { shortcut: "g c", mobile: true, screens: { list: CustomersList } }),
        navItem(orders, {
          shortcut: "g o",
          mobile: true,
          badge: count(orders, { status: [OrderStatus.pending] }),
          screens: { list: OrdersList, detail: OrderPage },
        }),
        { id: "dashboard", label: msg("nav.dashboard"), icon: LayoutDashboardIcon, to: "/dashboard", shortcut: "g d" },
      ],
    },
    { group: "reference", label: msg("nav.reference"), collapsible: true, items: [navItem(countries)] },
    {
      group: "system",
      label: msg("nav.system"),
      items: [
        { id: "settings", label: msg("nav.settings"), icon: SettingsIcon, to: "/settings", can: "settings.read" },
      ],
    },
  ],
  shortcuts: defineShortcuts([
    {
      id: "orders.new",
      keys: "n",
      label: msg("shortcuts.newOrder"),
      group: msg("shortcuts.orders"),
      run: ({ router }) => router?.navigate(orders.paths.create()),
    },
  ]),
})
```

- `screens` are components of your own in place of a resource's pages ("Screens of your own" below); leave them out for the blocks' screens. `CustomersList` and `OrdersList` are in `nextjs.md`.
- `navItem(resource)` takes its id, label, icon, path, `list` permission and shortcut from the resource.
- `count(resource, filter)` is a live badge through the cache.
- `shortLabel` is a shorter name for the bottom bar and its More (`msg("nav.ordersShort")` for "Purchase orders"); the sidebar, breadcrumb and palette keep `label`, and the palette matches both. Keep it inside the label so the link's name is the label.
- An item whose `can` refuses doesn't show. A string asks the session's `can`, as `"settings.read"` does above.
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

import { OrderStatus, type Order } from "./schemas"

export function OrderPage({ resource, id, row }: RecordScreenProps<Order, number>) {
  return (
    <PageLayout>
      {row.status === OrderStatus.pending ? (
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
import { defineCommand, defineSearch, msg } from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"
import { customers, orders } from "./resources"

export const clearCache = defineCommand({
  id: "cache.clear",
  label: msg("commands.clearCache"),
  can: (session) => session?.can("cache.clear") ?? false,
  confirm: { title: msg("commands.clearCacheTitle"), tone: "destructive" },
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

- `can(session)` answers `true`, `false` or a refusal with its reason: a command or a global action the session can't run shows off, with why. `visible(session)` leaves it out of the palette altogether.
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

## One app definition and its check

`defineApp` gathers the definitions in one object, beside them (`admin/app.ts`). It changes nothing about how each works: `app-sdk check` checks it, `app-sdk openapi` writes the backend's contract from it (`references/backend-contract.md`), and the Next.js helpers read it (`navPage(app, …)`, `resourceHandler(resource, { app })`).

```ts
// admin/app.ts
import { defineApp } from "@eskais/app-sdk"

import { backend } from "./backend"
import { appLocales } from "./locale"
import { nav } from "./nav"
import { permissions } from "./permissions"
import { countries, customers, orders } from "./resources"

export const app = defineApp({
  resources: [customers, orders, countries],
  nav,
  permissions,
  i18n: appLocales,
  services: backend,
})
```

`actions` adds actions of no resource (each resource's own join them). With workspaces (`references/multi-tenancy.md`), `tenant: tenants` makes every resource the tenant's, and `shared: [countries]` lists those every tenant reads alike, whose requests carry none. `endpoints` and `threads` name what else the backend serves, for the contract. `services` are a Next.js server's, by resource key.

Run `npx app-sdk check` (`pnpm exec`, `bunx`) after a step that adds a resource, an action, a nav item or a language, and in CI. It imports `app.ts`, `src/app.ts`, `lib/app.ts`, `src/lib/app.ts`, `admin/app.ts` or `src/admin/app.ts` (`--app <module>` for another), with its JSX and path aliases, then runs `i18n check` and reads the sources. Errors fail it; `--strict` fails on warnings too. It needs nothing installed in a Vite 8 or Next.js project. In another one, when a module it imports has JSX or an `enum`, it stops with the file and the command that adds Rolldown: run that command once, then the check again.

| Code                           | Fix                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `resource-without-permissions` | give `definePermissions` role rules (`rules.roles`), a `rules.resources.<key>` entry, or the resource a `can`               |
| `action-label`                 | add `resources.<resource>.actions.<id>` (or the `msg` key the label names) to every catalog; a global action needs `label`  |
| `action-without-permission`    | add the action's id to `definePermissions`' `uses`, or give the action a `requires`: without either, everyone is refused it |
| `literal-label`                | replace the text with a catalog key                                                                                         |
| `refusal-without-reason`       | return `refuse(reason)` or `{ allowed: false, reason: msg("…") }` instead of a bare `false`                                 |
| `nav-missing-resource`         | add the resource to `defineApp`, or give the item its own `can`                                                             |
| `destructive-without-confirm`  | `confirm: { tone: "destructive", … }` (its button carries `data-agent-confirm`), or an `undo`                               |
| `field-label`                  | add `resources.<key>.fields.<field>` (or a shared `fields.<field>`) to the languages it names                               |
| `action-request`               | use a `{name}` of the record or the input in the action's `path`, or a service with `request` (`restService`)               |
| `tenant-transport`             | `restService(base, { tenant })`, or list the resource in `shared`                                                           |
| `raw-fetch`                    | read the records through a resource; a call that isn't records keeps its escape-hatch comment                               |

A finding the check can't see through (a `can` that calls a helper returning a refusal) is a warning: read the code before you change it. In a test, `expect(checkApp(app)).toEqual([])` checks the definitions with no I/O.
