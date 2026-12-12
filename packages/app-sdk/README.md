# @eskais/app-sdk

A declarative application layer over [Eskais UI](https://ui.eskais.com/). Describe your data and what can be done with it (resources, actions, views, navigation and permissions), and the package handles loading, filtering, saving, retries, permissions, languages and navigation; the Eskais UI `resource-*` and `nav-*` blocks draw the screens. It's a frontend library: React in the browser, over any backend that answers HTTP, and `npx app-sdk openapi` writes the contract that backend implements. The core has no framework in it, and Next.js is an optional adapter. The package itself is headless.

- The API reference, with every export's signature: [`docs/api.md`](docs/api.md), also in `node_modules/@eskais/app-sdk/docs/api.md`.
- The guide: [ui.eskais.com/docs/app-sdk](https://ui.eskais.com/docs/app-sdk/).
- The agent skill, so a coding agent reaches for this package whenever a task is screens over data: [`skills/eskais-app-sdk`](skills/eskais-app-sdk/SKILL.md), also in `node_modules/@eskais/app-sdk/skills/eskais-app-sdk`. Every App SDK block installs it into `.agents/skills/` with `shadcn add`, or copy the version you installed with `cp -r node_modules/@eskais/app-sdk/skills/eskais-app-sdk .agents/skills/`. Claude Code reads `.claude/skills`: link it with `ln -s ../../.agents/skills/eskais-app-sdk .claude/skills/eskais-app-sdk`.

## Install

```bash
echo "save-exact=true" >> .npmrc
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
npm install zod
```

The blocks pin the versions of this package and of `@tanstack/react-query` they were built with, and `shadcn add` installs them; nothing to install first. The `.npmrc` line keeps those pins exact: without it npm saves them as `^` ranges (pnpm: `saveExact: true` in `pnpm-workspace.yaml`; bun: `exact = true` under `[install]` in `bunfig.toml`). React 19, `@tanstack/react-query` 5, Zod 4, `@tanstack/react-router` 1 and Next.js 15 or 16 are optional peers: the core needs none of them.

## Entries

| Entry                            | What it has                                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`                | The core, with no React and no dependencies: every `define…`, contracts, services, sessions.                                                                                                            |
| `@eskais/app-sdk/react`          | `DataLayer` and the hooks, on TanStack Query.                                                                                                                                                           |
| `@eskais/app-sdk/openapi`        | `openApiDocument`: the backend's contract from the app's definitions, a pure function.                                                                                                                  |
| `@eskais/app-sdk/testing`        | Test helpers: what an agent may and may not do in your app.                                                                                                                                             |
| `@eskais/app-sdk/locales/*.json` | The English, Spanish, French, German and Portuguese message catalogs. French, German and Portuguese are beta: not reviewed by a native speaker yet, so their wording may change; their keys are stable. |
| `app-sdk` (bin)                  | `openapi` writes the backend's contract, `check` checks the app in CI, `i18n` checks and fills its catalogs, `routes` writes TanStack Router file routes.                                               |
| `@eskais/app-sdk/next`           | The Next.js adapter, in the browser: `useNextRouter`, `ScreenHydration`.                                                                                                                                |
| `@eskais/app-sdk/next/server`    | The Next.js adapter, on the server: `navPage`, `resourcePage`, `resourceHandler`.                                                                                                                       |

## Every define at a glance

| Define              | What it declares                                                    | Hook                             |
| ------------------- | ------------------------------------------------------------------- | -------------------------------- |
| `defineResource`    | Data: its schema, service, columns, fields, filters and relations   | `useResourceList`, `useResource` |
| `defineAction`      | Something to do with rows or a record, with permissions and confirm | `useAction`, `useActionDialog`   |
| `defineBulkAction`  | An action over many rows that reports each row that failed          | `useBulkAction`                  |
| `defineView`        | A list's filters, sort, columns and saved views                     | `useView`                        |
| `defineNav`         | The navigation manifest: groups, items, counts, routes              | `useNav`, `useRoutedNav`         |
| `defineErrors`      | How failures classify, read, show and retry                         | `useErrorText`                   |
| `definePermissions` | Operations, roles and rules over your own vocabulary                | `usePermission`                  |
| `defineTenant`      | Workspaces: where the active one lives, how services send it        | `useTenant`                      |
| `defineLocale`      | A message catalog over the shipped one                              | `useLabels`, `useFormat`         |
| `defineDraft`       | Unsaved changes kept and flushed                                    | `useDraft`                       |
| `defineFlow`        | A multi-step form with guards                                       | `useFlow`                        |
| `defineCapability`  | A feature gated by state, not by role                               | `useCapability`                  |
| `defineConsent`     | A versioned legal acceptance                                        |                                  |
| `defineImport`      | CSV and Excel import with mapping and checks                        |                                  |
| `defineUpload`      | Files sent as they're chosen, with progress and retry               | `useUpload`                      |
| `defineJob`         | A long server job, followed across reloads                          | `useJob`, `useJobs`              |
| `defineLive`        | A push source that writes changes into the cache                    | `useLive`                        |
| `defineSettings`    | Typed preferences in a store of your choice                         | `useSettings`                    |
| `defineShortcuts`   | The app's keyboard shortcuts                                        |                                  |
| `defineUrlState`    | Typed state in the URL's search params                              | `useUrlState`                    |

## Example

```tsx
import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, defineResource, hashRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { z } from "zod"

import { ResourcePage } from "@/components/ui/resource-page"
import { createDataClient } from "@/components/ui/server-data"

const customer = z.object({ id: z.number(), name: z.string() })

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

That is a whole screen on generated rows, in any React app (Vite, or your own bundler). With a backend, the service is the only change:

```ts
service: restService("/api/customers"), // GET ?page=1&size=25&sort=name,asc, GET /7, POST, PATCH /7, DELETE /7
```

`hashRouter()` and `historyRouter()` need no router library, `tanstackRouter(router)` follows TanStack Router, and any other router is an object of four functions (`RouterAdapter`).

## The backend

App SDK puts nothing on the server. Gather the definitions in `defineApp({ resources, nav, permissions, i18n })` and write what the backend has to answer, as OpenAPI 3.1:

```bash
npx app-sdk openapi --out openapi.json
```

The document has every request the client makes: lists with their filters, sort, pages and export, records with their versions, errors, actions, the tenant, and the endpoints of the stores the app uses (saved views, approvals, the audit log, notifications, the session).

## Next.js

`npx shadcn@latest add @eskais/app-next-backend` writes a Next.js App Router app over a backend you don't write: sign-in, the shell, and pages rendered on the server as the person. It uses the same definitions; `@eskais/app-sdk/next` and `/next/server` hold the adapter.

The [demo app](https://ui.eskais.com/docs/app-sdk-demo/) is a whole back office built this way, and the [guides](https://ui.eskais.com/docs/app-sdk/) cover each define with examples.

## License

MIT
