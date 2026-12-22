# Next.js App Router

Next.js is an adapter over the same definitions a React app uses (`references/react.md`): it adds server rendering, request sessions and route handlers, and changes nothing about resources, actions, navigation or blocks. The backend stays yours, behind the same contract (`references/backend-contract.md`).

App SDK renders on the server. `resourcePage` and `navPage` read the session from the request's cookie, fetch the first page of the list on the server as the person (through the services you give them, which forward the cookie) and stream it as HTML; the blocks then hydrate and keep it live. You write no `fetch`, no cookie forwarding and no `useEffect`. The blocks are client components only so they can hydrate.

App Router support has two entries, with `next` 15 or 16 as an optional peer:

- `@eskais/app-sdk/next/server` for server components, pages and route handlers;
- `@eskais/app-sdk/next` for the client providers.

The definitions (`defineResource`, `defineNav`, `defineApp`) hold no React state, so one module loads on the server and in the browser.

## Where each piece goes

Against a backend you don't write, one command writes every file below: `npx shadcn@4.23.0 add @eskais/app-next-backend` (pnpm `dlx`, `bunx --bun`). Then set `BACKEND_URL` and edit `admin/resources.ts`: the first list is that one edit. The rest of this page explains what it wrote, and how to write it by hand.

| Piece                                    | Where                          | Runs on | Does                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The resource and its service             | `admin/resources.ts`           | both    | its fields; `services(origin, headers)` builds the browser's and the server's service                                                                                        |
| The services as the person               | `admin/server-services.ts`     | server  | the same services against `BACKEND_URL`, with the request's cookie                                                                                                           |
| The page                                 | `app/(app)/[...path]/page.tsx` | server  | `navPage(nav, { services, session, signIn })`: guards, fetches the screen's first query, hydrates it                                                                         |
| The session                              | `admin/session.ts`             | server  | `nextSession` over `backendSession`'s `read`, as `app.as(user)`, and `nextSessionGuard` for the sign-in page                                                                 |
| The providers: `DataLayer` and the shell | `admin/providers.tsx`          | browser | `DataLayer` (client, app and user, `useNextRouter`, locale, errors) and `NavShell`, rendered by the layout below                                                             |
| Who may do what                          | `admin/app.ts`                 | both    | `defineApp`'s `permissions` and each resource's or action's `can`: everyone signed in reads and writes until you add them                                                    |
| The words                                | `admin/messages.ts`            | both    | the locale: its language and the package's words. The resources' and fields' names are the labels in `admin/resources.ts`; another language translates them with `translate` |
| The app's definitions                    | `admin/app.ts`                 | both    | `defineApp`, what `npx app-sdk check` checks                                                                                                                                 |
| The layout                               | `app/(app)/layout.tsx`         | server  | reads the session and renders the providers around the page; signed out, the bare page, which redirects                                                                      |
| The screen                               | `admin/screen.tsx`             | browser | `NavScreen`: the list, record and form blocks, hydrated from the server's first query                                                                                        |
| Sign-in                                  | `app/sign-in/page.tsx`         | server  | `signInPage` and `NavSignIn`                                                                                                                                                 |
| The `/api` proxy                         | `app/api/[...path]/route.ts`   | server  | `backendProxy`: the browser calls its own origin, so the session cookie stays first-party                                                                                    |

It has no tenants. When a person works in several workspaces whose data must stay apart, `references/starter-tenants.md` has the files to add and change.

A server component that fetches `${BACKEND_URL}/api/projects` with the cookie and maps rows into a table is the hand-written version of the first three rows. Replace it with the resource and `navPage` (or `resourcePage` for a folder of its own); the HTML still arrives rendered, now with paging, filters, forms and refreshes. `DataLayer` goes in the providers that the `(app)` layout renders, once; a page outside it that uses no resource needs none. An app that already has a layout keeps it: put `AppProviders` inside it, around `children`.

The shape:

| File                                         | Runs on | Does                                                                    |
| -------------------------------------------- | ------- | ----------------------------------------------------------------------- |
| `src/admin/resources.ts`, `nav.ts`, `app.ts` | both    | the definitions, no router in the manifest; who may in `defineApp`      |
| `src/admin/backend.ts`                       | server  | the services that answer on the server (your database), by resource key |
| `src/admin/session.ts`                       | server  | `nextSession`: reads the request's user once, as `app.as(user)`         |
| `src/app/sign-in/page.tsx`                   | server  | `signInPage` and `NavSignIn`, for a backend that owns the session       |
| `src/app/api/<key>/[[...id]]/route.ts`       | server  | `resourceHandler`: what `restService` calls from the browser            |
| `src/app/(admin)/[[...path]]/page.tsx`       | server  | `navPage`: every resource screen, prefetched and hydrated               |
| `src/app/(admin)/layout.tsx`                 | server  | the user (JSON) and settings, then the client providers                 |
| `src/admin/providers.tsx`                    | browser | `DataLayer` with `useNextRouter`, `NavShell`                            |
| `src/admin/screen.tsx`                       | browser | `NavScreen`                                                             |

The definitions are the ones in `references/fields.md` (`@/admin/resources`), `references/permissions-and-nav.md` (`@/admin/nav`, `@/admin/app`) and `references/i18n-and-formatting.md` (`@/admin/locale`).

This shape serves your data from route handlers of your own. When the data and the session live in a backend you don't write, keep it and follow "Recipe: an external backend with a cookie session" below.

## Server: backend and session

```ts
// admin/backend.ts
import { memoryService, recordSchema } from "@eskais/app-sdk"

import { countries, customers, orders } from "./resources"

export const backend = {
  countries: memoryService(recordSchema(countries.fields), { seed: 1, count: 20 }),
  customers: memoryService(recordSchema(customers.fields), { seed: 2, count: 120, versioned: true }),
  orders: memoryService(recordSchema(orders.fields), { seed: 3, count: 400, versioned: true }),
}
```

Replace each `memoryService` with a `ResourceService` that calls your database or internal API directly. The browser reaches it only through the route handlers. Add `import "server-only"` to the real one.

```ts
// admin/auth.ts
import { z } from "zod"

import type { User } from "./app"

const sessionUser = z.object({
  id: z.string(),
  name: z.string(),
  permissions: z.array(z.string()),
})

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
import { nextSession } from "@eskais/app-sdk/next/server"

import { app } from "./app"
import { userOfToken } from "./auth"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await userOfToken(cookies.get("session")?.value)
  return user === undefined ? undefined : app.as(user)
})
```

`getSession()` runs once per request and serves pages and handlers: its session is `app.as(user)`, so the server decides with the same `can`s, over the `permissions` of the user it read. The user itself is plain JSON: the layout passes it to the browser, where `<DataLayer app={app} user={user}>` acts as the same `app.as(user)`, so both answer alike. Nothing else crosses: no session to rebuild. In a page or a server action, decide with `(await getSession())?.check(refund, { on: order })`. `admin/app.ts` loads in the browser too, so keep server-only services out of its `services`: give them to `navPage` and `resourceHandler` instead.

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

- every request asks the resource's `can` with the request's session first, then with each row: a list leaves out refused rows (its total still counts them), a create is checked against the new row, an update against the record before and after the body;
- the id is the `[[...id]]` param; any other route param (`[projectId]`) scopes reads and goes into creates, and an update can't change the id or the scope;
- a list filters only on the resource's filters, columns, fields, relation keys and scope (`filterable` adds keys);
- `?ids=` answers with `getMany`;
- a record carries its version as an `ETag`, for `ifMatchVersion()`; with `concurrency`, a stale `If-Match` gets a 412 carrying the record;
- every error goes back as an RFC 9457 problem that `restService` reads into the same `ServiceError`, and an unexpected one never leaks its message;
- with several languages, it answers each request in its own, refusals included: from the app's `locales` (`{ app }`, or `locales: app.locales`) and the request's cookie and `Accept-Language`, or `locale: requestLocale` (the app's `nextLocale`) when the profile decides it (`references/i18n-and-formatting.md`).

Validating the body's values stays the backend service's job.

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
  signIn: "/sign-in",
  services: backend,
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

With the definitions in one `defineApp` (`references/permissions-and-nav.md`), pass the app too: `navPage(nav, { app, render, session: getSession, signIn: "/sign-in", locale })` takes the app's `tenant` and `services` unless the options name their own, and `resourceHandler(orders, { app, session: getSession })` takes its server service, tenant and languages.

| Path                  | Screen                                 |
| --------------------- | -------------------------------------- |
| `/customers`          | the list, its first page prefetched    |
| `/customers/new`      | create                                 |
| `/customers/7`        | the record, with its relations         |
| `/customers/7/edit`   | edit                                   |
| `/customers/7/orders` | a `hasMany` tab                        |
| `/`                   | redirects to the manifest's first page |

With `signIn`, a signed-out request for any path under the catch-all goes to `/sign-in?next=<the path>`, also when no screen has that path; from `/` it goes to `/sign-in` alone. Signed in, an unknown path or record is `notFound()`. A screen the session may not open fetches nothing. A route of your own (`app/(admin)/dashboard/page.tsx`) wins over the catch-all. Use `resourcePage(resource, { screen })` to serve one resource from a folder per screen instead.

```tsx
// app/(admin)/layout.tsx
import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"
import type { ReactNode } from "react"

import { preferences } from "@/admin/preferences"
import { AdminProviders } from "@/admin/providers"
import { getSession } from "@/admin/session"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getSession()
  if (session?.user == null) return children
  return (
    <SettingsHydration values={await readSettings(preferences)}>
      <AdminProviders user={session.user}>{children}</AdminProviders>
    </SettingsHydration>
  )
}
```

Guards live in pages, not in the layout: a layout doesn't render again on a client navigation, and only the page knows the path `next` must bring the person back to. A signed-out request gets the bare children, and the page redirects. The layout reads cookies, so it's dynamic. That matters: `useNextRouter` below must render in a dynamic layout, never under a `<Suspense>` above the page. A stream that starts before the page's `notFound()` answers 200 instead of 404.

## Browser: providers and the screen

```tsx
// admin/providers.tsx
"use client"

import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavShell } from "@/components/ui/nav-shell"
import { ToastStack } from "@/components/ui/toast"

import { app, type User } from "./app"
import { errors } from "./errors"
import { locale } from "./locale"
import { nav } from "./nav"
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

export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  return (
    <DataLayer app={app} user={user} router={router} locale={locale} preferences="backoffice" errors={errors}>
      <AdminShell>{children}</AdminShell>
      <ToastStack />
    </DataLayer>
  )
}
```

```tsx
// admin/screen.tsx
"use client"

import { NavScreen } from "@/components/ui/nav-screen"

import { nav } from "./nav"

export function AdminScreen() {
  return <NavScreen nav={nav} />
}
```

A screen that isn't the block's default is a component the manifest names: `navItem(customers, { screens: { list: CustomersList } })`.

```tsx
// admin/list-screens.tsx
"use client"

import { FileFormat } from "@eskais/app-sdk/files"
import { ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { cancelOrders, markOrderPaid } from "./actions"
import { customerImport } from "./imports"
import { customers, orders } from "./resources"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

export function CustomersList() {
  return (
    <ResourcePage resource={customers} form={ResourceFormMode.page} importer={customerImport} exporter={spreadsheets} />
  )
}

export function OrdersList() {
  return <ResourcePage resource={orders} rowActions={[markOrderPaid]} bulkActions={[markOrderPaid, cancelOrders]} />
}
```

- `useNextRouter()` is a hook, never a module-level adapter, since a module-level one would mix people's requests on the server. A query-only change (a filter, the page) goes through the History API without a server round trip. With a path tenant, pass the model: `useNextRouter({ tenant: tenants })` keeps the `/t/acme` segment in links and navigations (see `multi-tenancy.md`).
- `documentTitle={false}`: Next.js titles pages through `generateMetadata`.
- `screens` takes `list`, `create`, `detail` and `edit`, and an item with no resource takes `screen`. Each keeps the prefetch, the title, the permission and the 404 of `navPage`: `permissions-and-nav.md`, "Screens of your own". Don't write a route under `app/` for them.
- A Next `<Link>` doesn't go through the router adapter, so a draft's `guard` doesn't see it. Navigate with `router.navigate` (or `NavShell`'s links) inside forms that guard.

## A page of your own

A page that only reads in the browser is a nav item with a `screen` (`{ id: "today", label, to: "/today", screen: TodayPage }`): `navPage` serves it, titled and permitted, with no route of its own. Write a route when the page needs the server's `searchParams` or data of its own:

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

import { useText } from "@eskais/app-sdk/react"
import { NavGuard } from "@/components/ui/nav-screen"

import { nav } from "./nav"
import { PendingOrders } from "./pending-orders"
import { PeriodSwitch } from "./dashboard-filter"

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

## Recipe: an external backend with a cookie session

The whole app against a backend you don't write (Spring, Rails, Express, someone else's API) that keeps the session behind an httpOnly cookie: `POST /api/session { email }` signs in, `GET /api/session` answers `{ user }` or 401, `DELETE /api/session` signs out. The person signs in, opens `/projects`, a project's page and its edit form. This is all the code it takes; it replaces a hand-written cookie-forwarding fetch, session read, sign-in form, guard, error parser and URL-state code.

`npx shadcn@4.23.0 add @eskais/app-next-backend` writes steps 1 to 6 as files (with `backendProxy` for step 1, so the address is read at run time); this section explains what it wrote, and step 7 is the edit that's left. It keeps the shape above with three changes: `admin/backend-session.ts` takes the place of `admin/session.ts` (the layout imports `getSession` from it), the resources' services call the backend through the app's origin instead of route handlers of yours, and the server calls the backend as the person.

**1. Proxy `/api/*` on the app's origin**, so the browser calls its own origin and the cookie stays first-party:

```ts
// next.config.ts
import { backendRewrites } from "@eskais/app-sdk/auth"
import type { NextConfig } from "next"

const config: NextConfig = {
  rewrites: async () => backendRewrites(process.env.BACKEND_URL ?? "http://localhost:4010"),
}

export default config
```

Rewrites are fixed at `next build`. For an address known only at run time, serve the path from a route handler instead: `export const { GET, POST, PUT, PATCH, DELETE } = backendProxy({ baseUrl: process.env.BACKEND_URL! })` in `app/api/[...path]/route.ts`; it passes headers, body and `Set-Cookie` both ways.

**2. The session and the server's backend.** `admin/account.ts` holds `export const account = backendSession<User>({ user })`, which both sides import (see `references/session-and-app-state.md`, with a `user` that checks the body).

```ts
// admin/server-backend.ts
import { createBackend } from "@eskais/app-sdk/next/server"

export const serverBackend = createBackend({
  baseUrl: process.env.BACKEND_URL ?? "http://localhost:4010",
})
```

`createBackend` forwards the request's `cookie` and `accept-language` (from `next/headers`, so it works in server components, route handlers and server actions), joins the path, reads JSON and rejects with a classified `ServiceFailure`; answers aren't cached. `forwardHeaders` picks other headers. Call it for any server read: `await serverBackend.get<Project[]>("/api/projects")`.

```ts
// admin/backend-session.ts
import { nextSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

import { account } from "./account"
import { app } from "./app"
import { serverBackend } from "./server-backend"

export const getSession = nextSession(async () => {
  const user = await account.read({ backend: serverBackend })
  return user === null ? undefined : app.as(user)
})

export const { requireSession, signInPage } = nextSessionGuard(getSession, {
  signIn: "/sign-in",
  home: "/projects",
})
```

The layout passes `session.user` to the providers, as above. `app-next-backend` writes `admin/app.ts` with no `permissions`, so everyone signed in reads and writes until you give a resource or an action a `can` (`references/permissions-and-nav.md`).

**3. The resource, with the backend's contract declared once.** The contract says how it pages and sorts, what its errors look like and how it checks versions; each is an option, never code of yours (see "A real backend" in `references/data-and-services.md`). One function builds the service for both sides: the browser calls `/api/projects` on its own origin, the server calls the backend with the person's cookie.

```ts
// admin/projects.ts
import {
  bodyVersion,
  data,
  defineResource,
  defineValues,
  ErrorFormat,
  restService,
  SortDirection,
} from "@eskais/app-sdk"
import { defineQueryCodec, QueryPreset, SortSyntax } from "@eskais/app-sdk/auth"
import { FolderIcon } from "lucide-react"
import { z } from "zod/mini"

import { choice, datetime, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const projectStatus = defineValues({
  active: { label: "Active", tone: Tone.info },
  paused: "Paused",
  done: { label: "Done", tone: Tone.success },
})

export const projectsUrl = defineQueryCodec({ sort: { syntax: SortSyntax.signed } })

type Headers = () => Promise<Record<string, string>>

export function projectService(origin = "", headers?: Headers) {
  return restService(`${origin}/api/projects`, {
    errorFormat: ErrorFormat.rest,
    version: bodyVersion(),
    query: defineQueryCodec({ preset: QueryPreset.rest }),
    ...(headers === undefined ? {} : { headers }),
  })
}

export const projects = defineResource("projects", {
  one: "Project",
  other: "Projects",
  icon: FolderIcon,
  service: projectService(),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, maxLength: 120, sortable: true }),
    status: choice(projectStatus, { label: "Status", filter: true }),
    updatedAt: datetime({ label: "Updated", relative: true, readOnly: true, sortable: true }),
    version: data(z.number()),
  },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
})
```

```ts
// admin/server-services.ts
import { headers } from "next/headers"

import { projectService } from "./projects"

async function asThePerson(): Promise<Record<string, string>> {
  const request = await headers()
  return {
    cookie: request.get("cookie") ?? "",
    "accept-language": request.get("accept-language") ?? "",
  }
}

export const serverServices = {
  projects: projectService(process.env.BACKEND_URL ?? "http://localhost:4010", asThePerson),
}
```

- `/projects?status=active&sort=-updatedAt&page=2` in the address bar asks `/api/projects?status=active&sort=updatedAt,desc&size=25&page=2`.
- A 422's `errors: [{ field, code, message }]` lands on the form's fields, worded from `errors.codes` in the catalog; a 409 `version_conflict` opens the conflict dialog with the server's record.
- A Spring Data REST backend is the same file with `springService`, `ErrorFormat.spring`, `ifMatchVersion()`, `QueryPreset.spring` and, when it filters on a search endpoint, `paths: { list: "/api/projects/search/filter" }`.

**4. The pages: list, record and form.** A folder of its own wins over the catch-all, and `signIn` guards every screen in it:

```tsx
// app/(admin)/projects/[[...path]]/page.tsx
import { resourcePage } from "@eskais/app-sdk/next/server"

import { getSession } from "@/admin/backend-session"
import { locale } from "@/admin/locale"
import { projects, projectsUrl } from "@/admin/projects"
import { ProjectsScreen } from "@/admin/projects-screen"
import { serverServices } from "@/admin/server-services"

const page = resourcePage(projects, {
  render: () => <ProjectsScreen />,
  session: getSession,
  signIn: "/sign-in",
  services: serverServices,
  view: () => ({ codec: projectsUrl }),
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

```tsx
// admin/projects-screen.tsx
"use client"

import { ResourceDetailMode, ResourceFormMode } from "@eskais/app-sdk"

import { ResourcePage } from "@/components/ui/resource-page"

import { projects, projectsUrl } from "./projects"

export function ProjectsScreen() {
  return (
    <ResourcePage
      resource={projects}
      view={{ codec: projectsUrl }}
      detail={ResourceDetailMode.page}
      form={ResourceFormMode.page}
    />
  )
}
```

| Path                 | Screen                                                       |
| -------------------- | ------------------------------------------------------------ |
| `/projects`          | the list, its first page fetched on the server as the person |
| `/projects/7`        | the project's page                                           |
| `/projects/7/edit`   | the form; saving sends `version` and goes back to the page   |
| `/projects/new`      | create                                                       |
| signed out, any path | `/sign-in?next=<the page and its query>`                     |

A page of your own calls `await requireSession("/reports")` first. A route handler of yours answers 401 with `resourceHandler(…, { session: getSession, requireSignIn: true })`.

**5. The sign-in page:**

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

`signInPage` sends a signed-in person on to `next` (or `home`), and keeps `next` on the app's origin: `//evil.example`, `/\evil.example` and `https://…` fall back to `home`. `NavSignIn` checks the email, posts it, shows the backend's field errors on the field and a 401 above the form, all in the catalog's words, then loads `next`. `password` adds a password field. A page with only words and no data (a public page, a signed-out notice) takes `LocaleProvider` instead of a `DataLayer` (`references/i18n-and-formatting.md`).

**6. Sign-out and a session that ends anywhere:**

```ts
// admin/backend-errors.ts
import { defineErrors } from "@eskais/app-sdk"

import { account } from "./account"

export const errors = defineErrors({ reauthenticate: account.reauthenticate })
```

The sign-in screen takes these. In `admin/providers.tsx`, give the `defineErrors` you already pass (`admin/errors.ts`) the same `reauthenticate: account.reauthenticate`. A 401 from any call (an expired cookie, a sign-out in another tab) then runs `endSession("expired")` and loads `/sign-in?next=<the page>`. Put `<NavSignOut session={account} />` in `NavShell`'s actions: it flushes drafts, deletes the session and opens the sign-in page. For your own client calls, `createBackendClient()` hits the same-origin proxy with the cookie.

**7. Now define the first resource.** Sign-in isn't the data layer: in the same step, declare the resource of the first screen people open after signing in (`restService` against the backend, as in "A real backend" in `references/data-and-services.md`) and render it with `ResourcePage` or `ResourceTable`. A session over screens that still `fetch` + `useState` their records isn't done; `eskais-mockup inspect` prints `warning App SDK is installed but no resource is defined` until a resource exists.

### Next 16's `proxy.ts`

Next 16 renamed `middleware.ts` to `proxy.ts`. Neither is part of this recipe: the rewrites (or `backendProxy`) forward `/api/*`, and the guards live in the pages (`resourcePage`'s and `navPage`'s `signIn`, `requireSession`), which ask the backend whether the session is still good. A `proxy.ts` sees only that a cookie exists, so keep it, if you have one, to an optimistic redirect or headers, never as the only guard.

## Rules for server rendering

- Never read `window`, `localStorage`, `Date.now()` or the runtime's locale during render. Use `useNow`, `useFormat`, `useUrlState` and the preference stores, which agree between server and browser.
- Give dates a time zone (`defineLocale(code, { timeZone })`). Without one it's `UTC` on both sides.
- Keep `nav` free of a router, and bind it in the browser with `useRoutedNav(nav)`.
- Services the server uses go in `navPage services`, by resource key. The browser keeps calling `/api/…`.
