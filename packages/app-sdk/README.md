# @eskais/app-sdk

A declarative application layer over [Eskais UI](https://ui.eskais.com/). Describe your data and what can be done with it (resources, actions, views, navigation and permissions) and the Eskais UI resource and nav blocks give you the screens. The full guide is [ui.eskais.com/docs/app-sdk](https://ui.eskais.com/docs/app-sdk/).

## Install

```bash
npm install @eskais/app-sdk @tanstack/react-query zod
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
```

The blocks pin the version of this package they were built with, and `shadcn add` installs it.

## Entries

| Entry                   | What it has                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`       | No React and no dependencies: `defineResource`, `defineAction`, `defineView`, `defineNav`, `defineDraft`, `defineImport`, relations (`belongsTo`, `hasMany`, `manyToMany`, `embeds`, `resolveRelations`), the `ResourceService` contract with `memoryService`, `restService`, `springService` and `fromPageSource`, sessions (`createSession`, `fromCasl`, `betterAuthSession`), routers, shortcuts, errors and labels |
| `@eskais/app-sdk/react` | `DataLayer` and the hooks (`useResourceList`, `useResource`, `useResourceMutations`, `useAction`, `useView`, `useNav`, `useDraft`, `useBetterAuthSession`…) on TanStack Query                                                                                                                                                                                                                                          |
| `app-sdk` (bin)         | `app-sdk routes`: TanStack Router file routes for each resource                                                                                                                                                                                                                                                                                                                                                        |

React 19, `@tanstack/react-query` 5, Zod 4 and `@tanstack/react-router` 1 are optional peers: the core needs none of them.

```tsx
import { dataLabelsEn, defineResource, hashRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { z } from "zod"

import { ResourcePage } from "@/components/ui/resource-page"
import { createDataClient } from "@/components/ui/server-data"

const customer = z.object({ id: z.number(), name: z.string().meta({ title: "Name" }) })

const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: memoryService(customer, { seed: 7, count: 40 }),
  title: (c) => c.name,
})

export function App() {
  return (
    <DataLayer client={createDataClient()} router={hashRouter()} labels={dataLabelsEn}>
      <ResourcePage resource={customers} />
    </DataLayer>
  )
}
```

## License

MIT
