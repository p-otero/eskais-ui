# Tenants in the Next.js starter

`@eskais/app-next-backend` writes an app without tenants, which is what most apps need: one backend, one set of data, and what each person may do decided by permissions. Add tenants only when the same person works in several workspaces, shops or organizations whose data must stay apart, and the backend already separates them. A team, a department or a role isn't a tenant: those are filters and permissions (`references/permissions-and-nav.md`).

Don't add them "just in case". The steps below change six files, and they can be taken later without touching a resource, a form or a page of yours.

The backend must answer `GET /api/tenants` with the person's memberships (`[{ id, name, role? }]`) and read the tenant from `X-Tenant-Id` in every other call, checking that the person belongs to it. `references/multi-tenancy.md` has the other places a tenant can live (a subdomain, the session), per-tenant roles, invitations and what a switch guarantees.

Start from the files the starter wrote, then:

**1. The tenants**, a new file. Change `list` to what your backend answers: the workspaces, shops or organizations the person belongs to.

```ts
// admin/tenant.ts
import { createBackendClient, defineTenant, TenantLocation, TenantTransport, type Backend } from "@eskais/app-sdk"
import { z } from "zod"

const memberships = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    role: z.string().optional(),
  }),
)

/** The person's tenants, from `GET /api/tenants`; pages live under `/t/<id>/` and requests carry `X-Tenant-Id`. */
export function tenantModel(backend: Backend) {
  return defineTenant({
    location: { kind: TenantLocation.path },
    send: { transport: TenantTransport.header },
    list: async ({ signal }) => memberships.parse(await backend.get("/api/tenants", { signal })),
  })
}

export const tenants = tenantModel(createBackendClient())
```

**2. The services send the tenant.** In `admin/resources.ts`, import the model and add it to the contract every service shares:

```diff
+import { tenants } from "./tenant"

   const contract = {
     errorFormat: ErrorFormat.rest,
     query: defineQueryCodec({ preset: QueryPreset.rest }),
+    tenant: tenants,
```

Then pass `tenant: tenants` to `defineApp` in `admin/app.ts`, so `npx app-sdk check` reports a resource whose service sends none.

**3. The same tenants on the server**, read as the person, so a page checks membership before anything loads:

```ts
// admin/server-backend.ts
import { createBackend } from "@eskais/app-sdk/next/server"

import { tenantModel } from "./tenant"

export const backendUrl = process.env.BACKEND_URL ?? "http://localhost:4010"

export const serverBackend = createBackend({ baseUrl: backendUrl })

/** The same tenants read on the server as the person, so pages check membership before anything loads. */
export const serverTenants = tenantModel(serverBackend)
```

**4. The providers**: the session in the URL's tenant, a router that keeps `/t/<tenant>` in every link, and the switcher in the topbar:

```tsx
// admin/providers.tsx
"use client"

import type { SessionPayload } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, usePermissionSession, useRoutedNav } from "@eskais/app-sdk/react"
import { usePathname } from "next/navigation"
import { useMemo, useState, type ReactNode } from "react"

import { NavShell } from "@/components/ui/nav-shell"
import { NavSignOut } from "@/components/ui/nav-sign-in"
import { NavTenantSwitcher } from "@/components/ui/nav-tenant-switcher"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { account, type Account } from "./account"
import { errors } from "./backend-errors"
import { appName, locale } from "./messages"
import { nav } from "./nav"
import { permissions } from "./permissions"
import { tenants } from "./tenant"

function AppShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell
      nav={routed}
      brand={<span className="text-title-sm">{appName}</span>}
      actions={
        <>
          <NavTenantSwitcher tenant={tenants} />
          <NavSignOut session={account} size="sm" />
        </>
      }
      documentTitle={false}
    >
      <div className="flex flex-col gap-group p-inset-surface">{children}</div>
    </NavShell>
  )
}

type AppProvidersProps = { payload: SessionPayload<Account, Account>; children: ReactNode }

export function AppProviders({ payload, children }: AppProvidersProps) {
  const router = useNextRouter({ tenant: tenants })
  const [client] = useState(() => createDataClient())
  const tenant = tenants.fromUrl(usePathname())
  const inTenant = useMemo(() => ({ ...payload, tenant }), [payload, tenant])
  const session = usePermissionSession(permissions, inTenant, locale)
  return (
    <DataLayer client={client} session={session} router={router} locale={locale} errors={errors}>
      <AppShell>{children}</AppShell>
      <ToastStack />
    </DataLayer>
  )
}
```

**5. The pages move under `/t/<tenant>/`**, a new file. A tenant the person isn't a member of answers 404:

```tsx
// app/(app)/t/[tenant]/[[...path]]/page.tsx
import { navPage } from "@eskais/app-sdk/next/server"

import { locale } from "../../../../../admin/messages"
import { nav } from "../../../../../admin/nav"
import { AppScreen } from "../../../../../admin/screen"
import { serverTenants } from "../../../../../admin/server-backend"
import { serverServices } from "../../../../../admin/server-services"
import { getSession, signInPath } from "../../../../../admin/session"

const page = navPage(nav, {
  tenant: serverTenants,
  render: () => <AppScreen />,
  session: getSession,
  signIn: signInPath,
  services: serverServices,
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

**6. A path outside a tenant opens in the person's first one**, like `/projects`, where signing in lands:

```tsx
// app/(app)/[...path]/page.tsx
import { notFound, redirect } from "next/navigation"

import { serverTenants } from "../../../admin/server-backend"
import { sessionGuard } from "../../../admin/session"

/** A page outside any tenant, like the home sign-in lands on, opens in the person's first tenant. */
export default async function IntoTenant({ params }: { params: Promise<{ path: string[] }> }) {
  const path = `/${(await params).path.map((segment) => encodeURIComponent(segment)).join("/")}`
  const session = await sessionGuard.requireSession(path)
  const [first] = await serverTenants.options.list({ signal: new AbortController().signal, session })
  if (first === undefined) notFound()
  redirect(serverTenants.safeNextPath(serverTenants.href(path, first.id), { active: first.id }))
}
```

The switcher is one more block: `npx shadcn@latest add @eskais/nav-tenant-switcher`.

Check it as a person in two tenants: signing in opens the first one, the switcher changes the URL and the rows, and the URL of a tenant they don't belong to answers 404.
