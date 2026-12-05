# Next.js App Router

App Router support has two entries, with `next` 15 or 16 as an optional peer:

- `@eskais/app-sdk/next` for client components;
- `@eskais/app-sdk/next/server` for server components and route handlers.

The definitions (`defineResource`, `defineNav`, `definePermissions`) hold no React state, so one module loads on the server and in the browser. Every `Resource…` and `Nav…` block is a client component.

The shape:

| File                                                 | Runs on | Does                                                                    |
| ---------------------------------------------------- | ------- | ----------------------------------------------------------------------- |
| `src/admin/resources.ts`, `nav.ts`, `permissions.ts` | both    | the definitions, no router in the manifest                              |
| `src/admin/backend.ts`                               | server  | the services that answer on the server (your database), by resource key |
| `src/admin/session.ts`                               | server  | `nextPermissionSession`: reads the request's user once                  |
| `src/app/sign-in/page.tsx`                           | server  | `signInPage` and `NavSignIn`, for a backend that owns the session       |
| `src/app/api/<key>/[[...id]]/route.ts`               | server  | `resourceHandler`: what `restService` calls from the browser            |
| `src/app/(admin)/[[...path]]/page.tsx`               | server  | `navPage`: every resource screen, prefetched and hydrated               |
| `src/app/(admin)/layout.tsx`                         | server  | the session payload and settings, then the client providers             |
| `src/admin/providers.tsx`                            | browser | `DataLayer` with `useNextRouter`, `NavShell`                            |
| `src/admin/screen.tsx`                               | browser | `NavScreen`                                                             |

The definitions are the ones in `references/data-and-services.md` (`@/admin/resources`), `references/permissions-and-nav.md` (`@/admin/nav`, `@/admin/permissions`) and `references/i18n-and-formatting.md` (`@/admin/locale`).

## Server: backend and session

```ts
// admin/backend.ts
import { memoryService } from "@eskais/app-sdk"

import { country, customer, order, orderLine } from "./schemas"

export const backend = {
  countries: memoryService(country, { seed: 1, count: 20 }),
  customers: memoryService(customer, { seed: 2, count: 120, versioned: true }),
  orders: memoryService(order, { seed: 3, count: 400, versioned: true }),
  "order-lines": memoryService(orderLine, { seed: 4, count: 900 }),
}
```

Replace each `memoryService` with a `ResourceService` that calls your database or internal API directly. The browser reaches it only through the route handlers. Add `import "server-only"` to the real one.

```ts
// admin/auth.ts
import { z } from "zod"

import { Role, type User } from "./permissions"

const sessionUser = z.object({ id: z.string(), name: z.string(), role: z.enum(Role) })

export async function userOfToken(token: string | undefined): Promise<User | undefined> {
  if (token === undefined) return undefined
  const response = await fetch(`${process.env.AUTH_URL ?? ""}/session`, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  })
  return response.ok ? sessionUser.parse(await response.json()) : undefined
}
```

`userOfToken` stands for your auth library's server call: Better Auth's `auth.api.getSession({ headers })` (or `betterAuthServerSession`), or Firebase Admin's `verifySessionCookie`.

```ts
// admin/session.ts
import { nextPermissionSession } from "@eskais/app-sdk/next/server"

import { userOfToken } from "./auth"
import { locale } from "./locale"
import { permissions } from "./permissions"

export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const user = await userOfToken(cookies.get("session")?.value)
  return user === undefined ? undefined : { user, claims: { role: user.role }, locale }
})
```

`getSession()` runs once per request and serves pages and handlers. `payload()` is JSON a server component passes to the browser, where `usePermissionSession` rebuilds the same session so both answer alike. Without `definePermissions`, use `nextSession(async ({ cookies }) => createSession({ user, can }))`.

## Server: route handlers

```ts
// app/api/customers/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "@/admin/backend"
import { customers } from "@/admin/resources"
import { getSession } from "@/admin/session"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(customers, {
  service: backend.customers,
  session: getSession,
})
```

One file per resource. It serves the routes the way `restService("/api/customers", { batch: true })` calls them:

- every request asks the resource's `can` with the request's session first;
- `?ids=` answers with `getMany`;
- with `concurrency`, a stale `If-Match` gets a 412 carrying the record;
- every error goes back as an RFC 9457 problem that `restService` reads into the same `ServiceError`, and an unexpected one never leaks its message.

Validating the body stays the backend service's job.

## Server: the catch-all page and the layout

```tsx
// app/(admin)/[[...path]]/page.tsx
import { navPage } from "@eskais/app-sdk/next/server"

import { backend } from "@/admin/backend"
import { locale } from "@/admin/locale"
import { nav } from "@/admin/nav"
import { AdminScreen } from "@/admin/screen"
import { getSession } from "@/admin/session"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: backend,
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

| Path                  | Screen                                 |
| --------------------- | -------------------------------------- |
| `/customers`          | the list, its first page prefetched    |
| `/customers/new`      | create                                 |
| `/customers/7`        | the record, with its relations         |
| `/customers/7/edit`   | edit                                   |
| `/customers/7/orders` | a `hasMany` tab                        |
| `/`                   | redirects to the manifest's first page |

An unknown path or record is `notFound()`. A screen the session may not open fetches nothing. A route of your own (`app/(admin)/dashboard/page.tsx`) wins over the catch-all. Use `resourcePage(resource, { screen })` to serve one resource from a folder per screen instead.

```tsx
// app/(admin)/layout.tsx
import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/react"
import { redirect } from "next/navigation"
import type { ReactNode } from "react"

import { preferences } from "@/admin/preferences"
import { AdminProviders } from "@/admin/providers"
import { payload } from "@/admin/session"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await payload()
  if (session?.user == null) redirect("/sign-in")
  return (
    <SettingsHydration values={await readSettings(preferences)}>
      <AdminProviders payload={session}>{children}</AdminProviders>
    </SettingsHydration>
  )
}
```

The layout reads cookies, so it's dynamic. That matters: `useNextRouter` below must render in a dynamic layout, never under a `<Suspense>` above the page. A stream that starts before the page's `notFound()` answers 200 instead of 404.

## Browser: providers and the screen

```tsx
// admin/providers.tsx
"use client"

import { localPreferences, type SessionPayload } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, usePermissionSession, useRoutedNav } from "@eskais/app-sdk/react"
import { useState, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavShell } from "@/components/ui/nav-shell"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { errors } from "./errors"
import { locale } from "./locale"
import { nav } from "./nav"
import { permissions, type Claims, type User } from "./permissions"
import { signOut } from "./sign-out"

function AdminShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={<span className="text-title-sm">Backoffice</span>} documentTitle={false}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children}
      </div>
      <NavIdleTimeout after={15 * 60_000} warnFor={60_000} onIdle={signOut} />
    </NavShell>
  )
}

export function AdminProviders({ payload, children }: { payload: SessionPayload<User, Claims>; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [preferences] = useState(() => localPreferences("backoffice"))
  const session = usePermissionSession(permissions, payload, locale)
  return (
    <DataLayer
      client={client}
      session={session}
      router={router}
      locale={locale}
      preferences={preferences}
      errors={errors}
    >
      <AdminShell>{children}</AdminShell>
      <ToastStack />
    </DataLayer>
  )
}
```

```tsx
// admin/screen.tsx
"use client"

import { FileFormat, ResourceFormMode } from "@eskais/app-sdk"

import { NavScreen } from "@/components/ui/nav-screen"
import { ResourcePage } from "@/components/ui/resource-page"

import { cancelOrders, markOrderPaid } from "./actions"
import { customerImport } from "./imports"
import { nav } from "./nav"
import { customers, orders } from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

export function AdminScreen() {
  return (
    <NavScreen
      nav={nav}
      lists={{
        customers: (
          <ResourcePage
            resource={customers}
            form={ResourceFormMode.page}
            importer={customerImport}
            exporter={spreadsheets}
          />
        ),
        orders: (
          <ResourcePage resource={orders} rowActions={[markOrderPaid]} bulkActions={[markOrderPaid, cancelOrders]} />
        ),
      }}
    />
  )
}
```

- `useNextRouter()` is a hook, never a module-level adapter, since a module-level one would mix people's requests on the server. A query-only change (a filter, the page) goes through the History API without a server round trip.
- `documentTitle={false}`: Next.js titles pages through `generateMetadata`.
- `NavScreen lists` replaces a resource's list screen with yours. The create, record and edit screens stay the blocks'.
- A Next `<Link>` doesn't go through the router adapter, so a draft's `guard` doesn't see it. Navigate with `router.navigate` (or `NavShell`'s links) inside forms that guard.

## A page of your own

```tsx
// app/(admin)/dashboard/page.tsx
import { DashboardScreen } from "@/admin/dashboard-screen"
import { dashboardState } from "@/admin/dashboard-filter"

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const filter = dashboardState.parse(await searchParams)
  return <DashboardScreen period={filter.period} />
}
```

```tsx
// admin/dashboard-screen.tsx
"use client"

import { NavGuard } from "@/components/ui/nav-screen"

import { nav } from "./nav"
import { PendingOrders } from "./pending-orders"
import { PeriodSwitch } from "./dashboard-filter"
import { useText } from "./use-text"

export function DashboardScreen({ period }: { period: string }) {
  const t = useText()
  return (
    <NavGuard nav={nav}>
      <div className="flex flex-col gap-section" data-period={period}>
        <PeriodSwitch label={t("dashboard.period")} />
        <PendingOrders />
      </div>
    </NavGuard>
  )
}
```

`NavGuard` asks the same `nav.checkPath` as `NavScreen`, so a page outside the catch-all is refused with the reason too.

## Recipe: a backend that owns the session

Your backend (Spring, Rails, Express, someone else's API) keeps the session behind an httpOnly cookie: `POST /api/session { email }` signs in, `GET /api/session` answers `{ user }` or 401, `DELETE /api/session` signs out. This recipe is all the session code the app needs (`admin/backend-session.ts` takes the place of `admin/session.ts` above); it replaces a hand-written cookie-forwarding fetch, session read, sign-in form, guard and sign-out.

**1. Proxy `/api/*` on the app's origin**, so the browser calls its own origin and the cookie stays first-party:

```ts
// next.config.ts
import { backendRewrites } from "@eskais/app-sdk"
import type { NextConfig } from "next"

const config: NextConfig = {
  rewrites: async () => backendRewrites(process.env.BACKEND_URL ?? "http://localhost:4010"),
}

export default config
```

Rewrites are fixed at `next build`. For an address known only at run time, serve the path from a route handler instead: `export const { GET, POST, PUT, PATCH, DELETE } = backendProxy({ baseUrl: process.env.BACKEND_URL! })` in `app/api/[...path]/route.ts`; it passes headers, body and `Set-Cookie` both ways. Next 16 renamed `middleware.ts` to `proxy.ts`; neither is needed for this.

**2. The session and the server's backend.** `admin/account.ts` holds `export const account = backendSession<User>({ user })`, which both sides import (see `references/session-and-app-state.md`, with a `user` that checks the body).

```ts
// admin/server-backend.ts
import { createBackend } from "@eskais/app-sdk/next/server"

export const serverBackend = createBackend({ baseUrl: process.env.BACKEND_URL ?? "http://localhost:4010" })
```

`createBackend` forwards the request's `cookie` and `accept-language` (from `next/headers`, so it works in server components, route handlers and server actions), joins the path, reads JSON and rejects with a classified `ServiceFailure`; answers aren't cached. `forwardHeaders` picks other headers. Call it for any server read: `await serverBackend.get<Project[]>("/api/projects")`.

```ts
// admin/backend-session.ts
import { nextPermissionSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

import { account } from "./account"
import { locale } from "./locale"
import { permissions } from "./permissions"
import { serverBackend } from "./server-backend"

export const { getSession, payload } = nextPermissionSession(permissions, async () => {
  const user = await account.read(serverBackend)
  return user === null ? undefined : { user, claims: { role: user.role }, locale }
})

export const { requireSession, signInPage } = nextSessionGuard(getSession, { signIn: "/sign-in", home: "/projects" })
```

Without `definePermissions`: `nextSession(async () => { const user = await account.read(serverBackend); return user === null ? undefined : createSession({ user }) })`.

**3. Guard every page.** `navPage(nav, { session: getSession, signIn: "/sign-in", … })` redirects a signed-out request to `/sign-in?next=<the page and its query>`. A page of your own calls `await requireSession("/projects")` first. A route handler of yours answers 401 with `resourceHandler(…, { session: getSession, requireSignIn: true })`.

**4. The sign-in page:**

```tsx
// app/sign-in/page.tsx
import type { SearchParams } from "@eskais/app-sdk/next/server"

import { signInPage } from "@/admin/backend-session"
import { SignInScreen } from "@/admin/sign-in-screen"

export default async function SignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <SignInScreen next={await signInPage(searchParams)} />
}
```

```tsx
// admin/sign-in-screen.tsx
"use client"

import { DataLayer } from "@eskais/app-sdk/react"

import { NavSignIn } from "@/components/ui/nav-sign-in"

import { account } from "./account"
import { errors } from "./backend-errors"
import { locale } from "./locale"

export function SignInScreen({ next }: { next: string }) {
  return (
    <DataLayer locale={locale} errors={errors}>
      <NavSignIn session={account} next={next} />
    </DataLayer>
  )
}
```

`signInPage` sends a signed-in person on to `next` (or `home`), and keeps `next` on the app's origin: `//evil.example`, `/\evil.example` and `https://…` fall back to `home`. `NavSignIn` checks the email, posts it, shows the backend's field errors on the field and a 401 above the form, all in the catalog's words, then loads `next`. `password` adds a password field.

**5. Sign-out and a session that ends anywhere:**

```ts
// admin/backend-errors.ts
import { defineErrors } from "@eskais/app-sdk"

import { account } from "./account"

export const errors = defineErrors({ reauthenticate: account.reauthenticate })
```

Pass `errors` to the `DataLayer`. A 401 from any call (an expired cookie, a sign-out in another tab) then runs `endSession("expired")` and loads `/sign-in?next=<the page>`. Put `<NavSignOut session={account} />` in `NavShell`'s actions: it flushes drafts, deletes the session and opens the sign-in page. For your own client calls, `createBackendClient()` hits the same-origin proxy with the cookie.

## Rules for server rendering

- Never read `window`, `localStorage`, `Date.now()` or the runtime's locale during render. Use `useNow`, `useFormat`, `useUrlState` and the preference stores, which agree between server and browser.
- Give dates a time zone (`defineLocale(code, { timeZone })`). Without one it's `UTC` on both sides.
- Keep `nav` free of a router, and bind it in the browser with `useRoutedNav(nav)`.
- Services the server uses go in `navPage services`, by resource key. The browser keeps calling `/api/…`.
