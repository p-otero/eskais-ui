# @eskais/app-sdk

A declarative application layer over [Eskais UI](https://ui.eskais.com/). Describe your data and what can be done with it (resources, actions, views, navigation and permissions), and the package handles loading, filtering, saving, retries, permissions, languages and navigation; the Eskais UI `resource-*` and `nav-*` blocks draw the screens. The package itself is headless.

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

| Entry                            | What it has                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`                | The core, with no React and no dependencies: every `define…`, contracts, services, sessions. |
| `@eskais/app-sdk/react`          | `DataLayer` and the hooks, on TanStack Query.                                                |
| `@eskais/app-sdk/next`           | Next.js App Router in the browser: `useNextRouter`, `ScreenHydration`.                       |
| `@eskais/app-sdk/next/server`    | Server components and route handlers: `navPage`, `resourcePage`, `resourceHandler`.          |
| `@eskais/app-sdk/locales/*.json` | The English and Spanish message catalogs.                                                    |
| `app-sdk` (bin)                  | `app-sdk routes`: TanStack Router file routes for each resource.                             |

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

The [demo app](https://ui.eskais.com/docs/app-sdk-demo/) is a whole back office built this way, and the [guides](https://ui.eskais.com/docs/app-sdk/) cover each define with examples, Next.js included.

## License

MIT
