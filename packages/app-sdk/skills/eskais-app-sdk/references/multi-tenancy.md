# Multi-tenancy

A tenant is the workspace, organization or account a person acts in. Declare it once with `defineTenant`; the session's `tenant` then keys every cached read, draft, local saved view, live subscription and job run, so a switch never shows another tenant's rows, not even for one frame.

Most apps have none: leave it out unless the same person works in several of them and their data must stay apart. Everything in App SDK works without a tenant.

## Declare the tenant

```ts
// admin/tenants.ts
import { defineTenant, TenantLocation, TenantTransport, type TenantRecord } from "@eskais/app-sdk/settings"

type Workspace = TenantRecord & { suspended?: boolean }

async function workspaceApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/workspaces${path}`, {
    ...init,
    headers: { "content-type": "application/json" },
  })
  if (!response.ok) throw new Error(`The workspaces answered ${String(response.status)}`)
  return (await response.json()) as T
}

export const tenants = defineTenant({
  location: { kind: TenantLocation.path },
  send: { transport: TenantTransport.header },
  list: ({ signal }) => workspaceApi<Workspace[]>("", { signal }),
  switch: async (id, { signal }) => {
    await workspaceApi<unknown>(`/${encodeURIComponent(id)}/last`, {
      method: "PUT",
      signal,
    })
  },
  create: (input, { signal }) =>
    workspaceApi<Workspace>("", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    }),
  canSwitch: (tenant) =>
    tenant.suspended === true ? { allowed: false, reason: "This workspace is suspended." } : true,
  canCreate: (session) => session !== undefined,
  field: "tenantId",
})
```

With a path location the pages live under `/t/acme/…` (`/t/:tenant`) and every request carries `X-Tenant-Id: acme`.

| Option                   | What it says                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `location`               | Where the active tenant lives: `TenantLocation.path` (`prefix`, `t` by default), `TenantLocation.subdomain` (`root`, `reserved`) or `TenantLocation.session` (`cookie`, `header`): only the session knows it, the URL never names it |
| `send`                   | How services tell the backend: `TenantTransport.header` (`name`, `X-Tenant-Id` by default), `TenantTransport.path` (a `{tenant}` placeholder in the service's base or paths) or `TenantTransport.query` (`name`)                     |
| `list`                   | The person's tenants (`{ id, name, role?, logo? }`)                                                                                                                                                                                  |
| `switch`                 | Makes one active where the backend keeps it. Required with `TenantLocation.session`; with a path or subdomain the URL switches it and this runs first                                                                                |
| `create`                 | Creates one. Without it the app creates none, and `create` refuses with why                                                                                                                                                          |
| `member`                 | On the server: whether the session belongs to a tenant, before anything reads it. Default: `list` holds it                                                                                                                           |
| `canSwitch`, `canCreate` | `true`, `false` or `{ allowed: false, reason }`; the reason reaches people and agents                                                                                                                                                |
| `field`                  | The rows' tenant field: `resourceHandler` filters reads by it, writes it into creates and refuses to move it                                                                                                                         |
| `landing`, `home`        | Where a switch lands: `TenantLanding.home` (the tenant's `home`, `/` by default) or `TenantLanding.samePage`                                                                                                                         |
| `invitations`            | `list`, `create` and `revoke` for the active tenant, for `useTenantInvitations` and `InvitationPanel`                                                                                                                                |

### From your auth

- **Better Auth's organization plugin**: spread `betterAuthTenants(authClient.organization)` into `defineTenant` with `location: { kind: TenantLocation.session }`. `betterAuthSession` sets the session's `tenant` to the active organization.
- **A JWT or your own claims**: spread `claimTenants((claims: Claims) => claims.tenants)`; it fills `list` and `member`, so a server checks membership without a request. What a person may do in each tenant is the backend's: `GET /me` answers the `permissions` of the active tenant (it reads the tenant from the request like any other call), and `can: ({ has }) => …` asks them.
- **Your own `Session`**: set `tenant`.

With a path or a subdomain the URL names the tenant, so give the `DataLayer` it as `tenant={tenants.fromUrl(location.href)}`: it acts as `app.as(user, { tenant })`. On Next, the pages do it for you (below).

## Services

```ts
// admin/tenant-orders.ts
import { data, defineResource, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { text } from "@/components/ui/fields"

import { tenants } from "./tenants"

export const tenantOrders = defineResource("tenant-orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders", { tenant: tenants }),
  title: (row) => row.title,
  fields: {
    id: text(),
    tenantId: data(z.string()),
    title: text({ label: "Title", required: true }),
  },
})
```

`restService` and `springService` take the model as `tenant` and send the active tenant on every call; without one they fail as forbidden before anything leaves. For a path transport, write the placeholder: `restService("/api/t/{tenant}/orders", { tenant: tenants })`. A header you set yourself wins. Your own `fetch` code reads the tenant from `session.tenant`.

## Switching and creating

`useTenant(tenants)` gives `tenants`, `active`, `activeId`, `isLoading`, `error`, `checkSwitch(id)`, `switchTo(id)`, `checkCreate()` and `create({ name }, { switch: true })`. `switchTo` takes an id or a name, cancels every read of the old tenant, runs `switch`, and navigates (`router.navigate`, the router's `switchTenant` when it keeps a path tenant's segment, or a full load for a subdomain). `create` throws with why when the app doesn't create or `canCreate` refuses.

The UI is `NavTenantSwitcher`:

```tsx
// admin/tenant-switcher.tsx
"use client"

import { useDialogs } from "@eskais/app-sdk/react"
import { useTenant } from "@eskais/app-sdk/settings/react"

import { NavTenantSwitcher, TenantSwitcherPlacement } from "@/components/ui/nav-tenant-switcher"

import { tenants } from "./tenants"

export function TopbarTenants() {
  const dialogs = useDialogs()
  const { create } = useTenant(tenants)
  const createWorkspace = async () => {
    const name = await dialogs.prompt({
      title: "New workspace",
      required: true,
    })
    if (name !== null) await create({ name }, { switch: true })
  }
  return <NavTenantSwitcher tenant={tenants} onCreate={createWorkspace} />
}

export function SidebarTenants() {
  return <NavTenantSwitcher tenant={tenants} placement={TenantSwitcherPlacement.sidebar} />
}
```

Put `TopbarTenants` in `NavShell`'s `actions`, or `SidebarTenants` in a Sidebar's header, where the icon rail shows only the tenant's mark. `onCreate` adds a "New workspace" item, shown only while `checkCreate` allows it; open your form there (a prompt here) and call `create({ name }, { switch: true })`. The words come from the catalog's `tenant` group: "Workspace" by default, so rename it to "Team" or "Organization" in your catalog.

## Invitations

```tsx
// admin/tenant-invitations.tsx
"use client"

import { useTenantInvitations } from "@eskais/app-sdk/settings/react"

import { InvitationPanel, type InvitationPanelText } from "@/components/ui/invitation-panel"

import { tenants } from "./tenants"

export function TenantInvitations({ text }: { text: InvitationPanelText }) {
  const invitations = useTenantInvitations(tenants)
  return (
    <InvitationPanel
      aria-label="Invitations"
      roles={[
        { value: "member", label: "Member" },
        { value: "admin", label: "Admin" },
      ]}
      text={text}
      {...invitations}
    />
  )
}
```

`useTenantInvitations` reads the active tenant's invitations through `invitations.list` and gives `invitations`, `status`, `error`, `onRetry`, `onCreate` and `onRevoke`, each in the active tenant.

## Next.js App Router

Put the tenant in the folder: `app/t/[tenant]/[[...path]]/page.tsx`, and a route per resource under `app/t/[tenant]/api/`.

```tsx
// app/t/[tenant]/[[...path]]/page.tsx
import { navPage } from "@eskais/app-sdk/next/server"

import { backend } from "@/admin/backend"
import { locale } from "@/admin/locale"
import { nav } from "@/admin/nav"
import { AdminScreen } from "@/admin/screen"
import { getSession } from "@/admin/session"
import { tenants } from "@/admin/tenants"

const page = navPage(nav, {
  tenant: tenants,
  render: () => <AdminScreen />,
  session: getSession,
  signIn: "/sign-in",
  services: backend,
  locale,
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

```ts
// app/t/[tenant]/api/orders/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

import { getSession } from "@/admin/session"
import { tenantOrders } from "@/admin/tenant-orders"
import { tenants } from "@/admin/tenants"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(tenantOrders, {
  tenant: tenants,
  session: getSession,
})
```

Give the browser's router the tenant model, so its paths are inside the tenant:

```tsx
// admin/tenant-router.ts
"use client"

import { useNextRouter } from "@eskais/app-sdk/next"

import { tenants } from "./tenants"

export function useAdminRouter() {
  return useNextRouter({ base: "/", tenant: tenants })
}
```

Pass it to the `DataLayer` in `admin/providers.tsx` in place of `useNextRouter()`. It reads the tenant from the pathname (`/t/acme/orders`): nav links, breadcrumbs, `view.url` and every navigation keep `/t/acme`, the nav finds the screen from the path inside it (`/orders`), and a switch changes only the segment, landing on the tenant's `home` or the same page as `landing` says. With the app under a folder (`app/admin/t/[tenant]/[[...path]]`), give both the router and `navPage` `base: "/admin"`: the URLs are `/admin/t/acme/…`. Without `tenant`, the router's paths would carry the segment and the nav's links would leave the tenant.

`resourceHandler`'s `session` may also take the tenant, `session: ({ tenant }) => …`, for a session whose permissions are the tenant's: build it with `app.as(user, { tenant })` from the user your backend answers for that tenant.

- `navPage`, `resourcePage` and `resourceHandler` read the tenant from the `tenant` param (`tenantParam` renames it), the subdomain or the session, and check membership first: another tenant's page is `notFound()`, its route a 404, and a route without a tenant a 403. Redirects (`home`, `signIn`) stay in the tenant, and the prefetched rows are only the tenant's.
- In your own server code, `requestTenant(tenants, { params, request })` reads the request's tenant and `tenantSession(tenants, session, id)` returns the session in it, or `null` when the person doesn't belong to it.
- After sign-in, `tenants.safeNextPath(searchParams.next, { active })` keeps `next` inside a tenant the person belongs to; a link into another tenant's page lands on the active tenant's home.

`@eskais/app-next-backend` writes an app without tenants. `references/starter-tenants.md` adds this wiring to it: the memberships from `GET /api/tenants`, the pages under `app/(app)/t/[tenant]/[[...path]]`, `X-Tenant-Id` on every call through the `/api` proxy, and `NavTenantSwitcher` in the topbar.

## A tenant's own words

When tenants word the app differently, give `defineTenant` a `messages` loader: `(tenantId, localeCode) => partialCatalog | undefined`, using the catalog's existing keys (nested or flat; never invent or rename keys). The overrides merge over the app's catalog, are cached per tenant and locale, and each must keep the base message's ICU placeholders: an override that drops or adds one, names an unknown key or doesn't parse is left out with an issue (`locale.issues`, `onReject`, a console warning in development) and the base text shows. Call `tenant.messages?.invalidate(id)` after a tenant edits its words.

- `useTenantLocale(tenant, id, locale)` loads them in the browser; pass the result to `DataLayer` as `locale`.
- On Next, `nextTenantLocale({ locales, locale, messages: tenant, tenant: id })` in the tenant layout words the server's render with them; pass its `overrides` as `useTenantLocale`'s `initial`, so the first paint matches.
- Test an override with `await tenant.locale(id, base)` and assert `issues` is empty.

## What a switch guarantees

- Every App SDK read is keyed by `[tenant, user]`: the old tenant's rows are dropped before the next paint, its reads in flight are cancelled, and an answer that comes back anyway is thrown away. A list's placeholder while it reads is never another tenant's page.
- A save, a live event or a job that answers after the switch never writes into the new tenant's cache.
- Drafts (`useDraft`), local saved views (`localViews`) and job runs (`useJobs`) are stored per tenant; a job of another tenant can't be cancelled from this one. Shared views (`restViews`) carry the tenant too, and the contract has the backend keep them per tenant: a view in another tenant answers 404.
- Your own `useQuery` outside App SDK hooks must put `sessionScope(session)` in its key, and anything you keep in `localStorage` goes under `tenantKey(key, session)`.

## Agents

The agent sees the active tenant in the switcher's group and lists only the person's tenants. `switch("Globex")` (an id or a name) and `create("New team")` run through `checkSwitch` and `checkCreate`, so a tenant the person doesn't belong to, or one `canSwitch` refuses, fails the step with why (`switch isn't available: This workspace is suspended.`). Every other action runs in the active tenant, through the same services, and the server checks membership, so an agent can't act on another tenant's data.
