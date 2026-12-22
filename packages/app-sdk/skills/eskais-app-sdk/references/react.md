# A React app

App SDK is a frontend library: React in the browser, over any backend that answers HTTP. This is the whole wiring of a Vite app; any bundler and any router work the same. A Next.js app adds an adapter on top of these same definitions (`references/nextjs.md`).

## The files

| File                                     | Holds                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/admin/resources.ts`, `nav.ts`       | the definitions: no React, no router                                                                   |
| `src/admin/account.ts`                   | who is signed in: `backendSession`, or your auth provider's session                                    |
| `src/admin/locales.ts`, `permissions.ts` | the languages (`defineLocale`), and the permission names the backend sends in `GET /me`                |
| `src/admin/app.ts`                       | `defineApp(…)`: what the `DataLayer` acts with, `app-sdk check` checks and `app-sdk openapi` describes |
| `src/app.tsx`                            | `DataLayer`, the shell and the screen                                                                  |
| `src/main.tsx`                           | reads the session and renders                                                                          |
| `vite.config.ts`                         | a proxy for `/api` in development, so the backend's cookie is first-party                              |

## Resources over the backend

```ts
// src/admin/resources.ts
import { defineResource, ErrorFormat, restService, TextFormat, type Row } from "@eskais/app-sdk"

import { number, text } from "@/components/ui/fields"

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService("/api/customers", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({ label: "Email", format: TextFormat.email, required: true }),
  },
})
export type Customer = Row<typeof customers>

export const resources = [customers] as const
```

No backend yet? `service: memoryService({ seed: 7, count: 40 })`, runs the same screens on generated rows, and `npx app-sdk openapi` writes what the backend will have to answer (`references/backend-contract.md`). Swap the service later; nothing else changes.

## The navigation and the session

```ts
// src/admin/nav.ts
import { defineNav, navItem } from "@eskais/app-sdk"

import { resources } from "./resources"

export const nav = defineNav({ items: resources.map((resource) => navItem(resource)) })
```

```ts
// src/admin/account.ts
import { backendSession } from "@eskais/app-sdk/auth"

export type User = { id: string; name: string; permissions: readonly string[] }

export const account = backendSession<User>()
```

`backendSession` reads `GET /api/session`, signs in with `POST` and out with `DELETE`. With Clerk, Auth0, Supabase or a token of your own, pass the provider's user with its `permissions` to the `DataLayer`, and its token in the services' `headers` (`references/session-and-app-state.md`).

## The words and the permissions

```ts
// src/admin/locales.ts
import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"

export const locales = [defineLocale("en", { base: en }), defineLocale("es", { base: es })]
```

```ts
// src/admin/permissions.ts
export const Permission = { customersWrite: "customers.write" } as const
```

Register them once, so `has` takes only those names and `can` gets the user typed (`permissions-and-nav.md`):

```text
declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof Permission
    user: User
  }
}
```

The resource asks them in its `can`: `can: { create: ({ has }) => has(Permission.customersWrite), update: … }`. With `Register`, `has` takes only those names (`has("customers.wirte")` doesn't compile) and `user` is typed.

`src/admin/app.ts` puts them together: `export const app = defineApp({ resources, locales, permissions: Permission })`, the first language the default (`references/backend-contract.md` adds the endpoints the backend serves). The user's `permissions` are what `GET /me` (or `GET /api/session`) answers; a `can` that answers `false` refuses with "You don't have permission" (`references/permissions-and-nav.md`).

## The app

```tsx
// src/app.tsx
import { defineErrors, historyRouter } from "@eskais/app-sdk"
import { safeNextPath } from "@eskais/app-sdk/auth"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavScreen } from "@/components/ui/nav-screen"
import { NavShell } from "@/components/ui/nav-shell"
import { NavSignIn, NavSignOut } from "@/components/ui/nav-sign-in"
import { ToastStack } from "@/components/ui/toast"

import { account, type User } from "./admin/account"
import { app } from "./admin/app"
import { nav } from "./admin/nav"

const router = historyRouter()
const errors = defineErrors({ reauthenticate: account.reauthenticate })

function Admin() {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} actions={<NavSignOut session={account} size="sm" />}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        <NavScreen nav={routed} />
      </div>
    </NavShell>
  )
}

function SignIn() {
  const next = new URLSearchParams(window.location.search).get("next")
  return <NavSignIn session={account} next={safeNextPath(next, "/customers")} password />
}

export function App({ user }: { user: User | null }) {
  return (
    <DataLayer app={app} user={user} router={router} errors={errors}>
      {user === null ? <SignIn /> : <Admin />}
      <ToastStack />
    </DataLayer>
  )
}
```

```tsx
// src/main.tsx
import { createRoot } from "react-dom/client"

import { account } from "./admin/account"
import { App } from "./app"

import "./index.css"

const user = await account.read()
const root = document.querySelector("#root")
if (root) createRoot(root).render(<App user={user} />)
```

- `NavScreen` finds the resource and the screen the path names: `/customers`, `/customers/new`, `/customers/7` and `/customers/7/edit` all work from this one file.
- Signing in loads the page again, so `main.tsx` reads the new session; an expired one goes to `/sign-in?next=…`, which the same app answers. Pass `onSignedIn` to stay on the page.
- An app without permissions skips `permissions.ts`: with no `can`, every person sees every control, and the backend decides.

## The router

| The app has                    | Give `DataLayer`                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| No router                      | `historyRouter()` for `/customers` (the host answers every path with `index.html`), or `hashRouter()` |
| TanStack Router                | `tanstackRouter(router)`, with the routes from the manifest (below)                                   |
| React Router, or any other one | an object of `RouterAdapter`'s four functions over it: `location`, `subscribe`, `navigate` and `href` |
| Next.js                        | `useNextRouter()` from `@eskais/app-sdk/next` (`references/nextjs.md`)                                |

React Router in data mode, with a catch-all route that renders `NavScreen`:

```ts
// src/admin/react-router.ts
import { joinPath, RouterKind, splitPath, type RouterAdapter } from "@eskais/app-sdk"
import type { createBrowserRouter } from "react-router"

export function reactRouter(router: ReturnType<typeof createBrowserRouter>): RouterAdapter {
  let last = splitPath("/")
  return {
    kind: RouterKind.history,
    location() {
      const { pathname, search } = router.state.location
      if (joinPath(last) !== `${pathname}${search}`) last = splitPath(`${pathname}${search}`)
      return last
    },
    subscribe: (listener) => router.subscribe(listener),
    navigate: (to, options) => void router.navigate(to, { replace: options?.replace === true }),
    href: (to) => router.createHref(new URL(to, window.location.origin)),
  }
}
```

TanStack Router, with code routes:

```tsx
// src/router.tsx
import { defineNav, navItem, tanstackRouter } from "@eskais/app-sdk"
import { createRootRoute, createRouter, Outlet } from "@tanstack/react-router"

import { tanstackRoutes } from "@/components/ui/resource-routes"

import { customers } from "./admin/resources"

const rootRoute = createRootRoute({ component: Outlet })

export const nav = defineNav({ routes: tanstackRoutes({ parent: () => rootRoute }), items: [navItem(customers)] })

export const router = createRouter({ routeTree: rootRoute.addChildren([...nav.routes()]) })

export const dataRouter = tanstackRouter(router)
```

`<DataLayer router={dataRouter}>` goes around the `<RouterProvider router={router} />`, and the root route renders `NavShell` around its `Outlet`.

For file routes, `npx app-sdk routes --from @/admin/resources --resource customers --resource orders` writes them.

## A part that loads beside the first screen

The blocks load their forms beside the first screen, so a list shows sooner and its form opens as fast. Do the same on a screen of your own with the `lazy-part` item, for what the first screen doesn't show and people are likely to open (a dialog, a form):

```tsx
// src/admin/new-customer.tsx
import { ResourceFormMode } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"

import { LazyPart } from "@/components/ui/lazy-part"
import { lazyModule } from "@/components/ui/use-lazy-module"

import { customers } from "./resources"

const form = lazyModule(() => import("@/components/ui/resource-form"))

export function NewCustomer() {
  const t = useText()
  return (
    <LazyPart module={form} trigger={t("customers.new")}>
      {({ ResourceForm }, dialog) => (
        <ResourceForm resource={customers} mode={ResourceFormMode.dialog} trigger={t("customers.new")} {...dialog} />
      )}
    </LazyPart>
  )
}
```

- `lazyModule` goes at the top of the module: it asks for the code as the app starts, not when someone presses.
- Pressed before the code is here, the trigger opens the dialog as soon as it is. A failed load is tried again.
- Without `trigger` or `open` the part is drawn in place, and the server's HTML has it. `useLazyModule(form)` gives the module itself, or `undefined` while it loads.
- A test waits for the form (`findByRole`), also for the one `ResourcePage` opens.

## The backend in development

```ts
// vite.config.ts
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8080" } },
})
```

In production, serve `/api` from the app's own origin too (the host's rewrite, or a reverse proxy), or give each service an absolute base and let the backend allow the origin with credentials. The browser is the only client: check permissions, tenants and versions on the backend as well, as the contract says.
