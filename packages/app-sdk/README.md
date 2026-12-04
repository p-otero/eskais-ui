# @eskais/app-sdk

A declarative application layer over [Eskais UI](https://ui.eskais.com/). Describe your data and what can be done with it (resources, actions, views, navigation and permissions) and the Eskais UI resource and nav blocks give you the screens. The full guide is [ui.eskais.com/docs/app-sdk](https://ui.eskais.com/docs/app-sdk/).

## Install

```bash
npm install @eskais/app-sdk @tanstack/react-query zod
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
```

The blocks pin the version of this package they were built with, and `shadcn add` installs it.

## Entries

| Entry                         | What it has                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`             | No React and no dependencies: `defineResource`, `defineAction`, `defineBulkAction`, `defineErrors` (error reasons, feedback, retries, re-authentication and idempotency keys), `definePermissions`, `defineView`, `defineNav`, `defineDraft`, `defineImport`, `defineJob` and `defineLive` (server jobs and push sources), `pollUntil` and `createLease`, `defineSettings`, `defineShortcuts`, `defineUrlState`, `createIdleTimeout` and `onSessionEnd`, `format`, relations (`belongsTo`, `hasMany`, `manyToMany`, `embeds`, `resolveRelations`), the `ResourceService` contract with `memoryService`, `restService`, `springService` and `fromPageSource`, sessions (`createSession`, `fromCasl`, `betterAuthSession`), routers, shortcuts, errors and labels |
| `@eskais/app-sdk/react`       | `DataLayer` and the hooks (`useResourceList`, `useResource`, `useResourceMutations`, `useAction`, `useActionDialog`, `useBulkAction`, `useReauthenticate`, `useView`, `useNav`, `useDraft`, `usePermission`, `usePermissionSession`, `useDialogs`, `useBetterAuthSession`, `usePollUntil`, `useLease`, `useNow`, `useCooldown`, `useLive`, `useJob`, `useIdleTimeout`, `useSettings`, `useUrlState`, `useFormat`…) on TanStack Query                                                                                                                                                                                                                                                                                                                            |
| `@eskais/app-sdk/next`        | The Next.js App Router in the browser: `useNextRouter`, `ScreenHydration` and the path helpers (`navScreen`, `pathOfParams`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `@eskais/app-sdk/next/server` | Server components and route handlers: `navPage` and `resourcePage` (a catch-all page with its query prefetched and hydrated, `generateMetadata` and `notFound()`), `nextSession`, `nextPermissionSession`, `readSettings` and `resourceHandler`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `app-sdk` (bin)               | `app-sdk routes`: TanStack Router file routes for each resource                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

React 19, `@tanstack/react-query` 5, Zod 4, `@tanstack/react-router` 1 and Next.js 15 or 16 are optional peers: the core needs none of them.

On Next.js, one optional catch-all serves every resource of the manifest, rendered on the server with its data:

```tsx
// app/(admin)/[[...path]]/page.tsx
import { navPage } from "@eskais/app-sdk/next/server"

const page = navPage(nav, { render: () => <AdminScreen />, session: getSession, services: backend })

export default page.Page
export const generateMetadata = page.generateMetadata
```

The guide's [Next.js section](https://ui.eskais.com/docs/guides/app-sdk/#nextjs) has the layout, the session and the route handlers.

```tsx
import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, defineResource, hashRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { z } from "zod"

import { ResourcePage } from "@/components/ui/resource-page"
import { createDataClient } from "@/components/ui/server-data"

const customer = z.object({ id: z.number(), name: z.string() })

// The shipped catalog, with your resources by their key: { resources: { customers: { one, other, fields } } }
const locale = defineLocale("en", {
  base: en,
  messages: { resources: { customers: { one: "Customer", other: "Customers", fields: { name: "Name" } } } },
})

const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers",
  schema: customer,
  service: memoryService(customer, { seed: 7, count: 40 }),
  title: (c) => c.name,
})

export function App() {
  return (
    <DataLayer client={createDataClient()} router={hashRouter()} locale={locale}>
      <ResourcePage resource={customers} />
    </DataLayer>
  )
}
```

## License

MIT
