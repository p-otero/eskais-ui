# @eskais/app-sdk

A declarative application layer over [Eskais UI](https://ui.eskais.com/). You declare each kind of record once, with its fields, and what can be done with it. The list, the form, the record's page, the filters, the types and the bodies sent all come from those fields. The package handles loading, filtering, saving, retries, permissions, languages and navigation; the Eskais UI `resource-*` and `nav-*` blocks draw the screens. It's a frontend library: React in the browser, over any backend that answers HTTP, and `npx app-sdk openapi` writes the contract that backend implements. The core has no framework in it, and Next.js is an optional adapter. The package itself is headless.

- The API reference, with every export's signature: [`docs/api.md`](docs/api.md), also in `node_modules/@eskais/app-sdk/docs/api.md`.
- The guide: [ui.eskais.com/docs/app-sdk](https://ui.eskais.com/docs/app-sdk/).
- The agent skill, so a coding agent reaches for this package whenever a task is screens over data: [`skills/eskais-app-sdk`](skills/eskais-app-sdk/SKILL.md), also in `node_modules/@eskais/app-sdk/skills/eskais-app-sdk`. Every App SDK block installs it into `.agents/skills/` with `shadcn add`, or copy the version you installed with `cp -r node_modules/@eskais/app-sdk/skills/eskais-app-sdk .agents/skills/`. Claude Code reads `.claude/skills`: link it with `ln -s ../../.agents/skills/eskais-app-sdk .claude/skills/eskais-app-sdk`.

## Install

```bash
echo "save-exact=true" >> .npmrc
npx shadcn@4.23.0 add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
npm install zod
```

The blocks pin the versions of this package and of `@tanstack/react-query` they were built with, and `shadcn add` installs them; nothing to install first. The `.npmrc` line keeps those pins exact: without it npm saves them as `^` ranges (pnpm: `saveExact: true` in `pnpm-workspace.yaml`; bun: `exact = true` under `[install]` in `bunfig.toml`). React 19, `@tanstack/react-query` 5, Zod 4, `@tanstack/react-router` 1 and Next.js 15 or 16 are optional peers: the core needs none of them.

## Entries

| Entry                                                                           | What it has                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`                                                               | The core, with no React and no dependencies: resources, actions, views, navigation, the app, contracts, services, sessions.                                                                                                                                                                                                             |
| `@eskais/app-sdk/react`                                                         | `DataLayer` and the hooks, on TanStack Query.                                                                                                                                                                                                                                                                                           |
| `@eskais/app-sdk/files`, `/live`, `/history`, `/features`, `/settings`, `/auth` | One entry per feature area: files (upload, import, export); jobs, live data and notifications; history and audit; boards, dashboards, flows, drafts and the other features; appearance, settings and tenants; the backend client, query codecs and the idle timeout. Each has a `/react` with its hooks (`@eskais/app-sdk/live/react`). |
| `@eskais/app-sdk/blocks`                                                        | For Eskais UI's registry blocks: the plumbing they share, with `/blocks/react`. No stability guarantee across minors; an app never imports from it.                                                                                                                                                                                     |
| `@eskais/app-sdk/openapi`                                                       | `openApiDocument`: the backend's contract from the app's definitions, a pure function.                                                                                                                                                                                                                                                  |
| `@eskais/app-sdk/testing`                                                       | Test helpers: what an agent may and may not do in your app.                                                                                                                                                                                                                                                                             |
| `@eskais/app-sdk/vite`                                                          | `firstScreenChunk`: a Vite plugin that ships what every page load downloads in one chunk.                                                                                                                                                                                                                                               |
| `@eskais/app-sdk/appearance`                                                    | `defineAppearance` and the preference stores without the catalog in the first bytes: the catalog and the error policy load on the first text.                                                                                                                                                                                           |
| `@eskais/app-sdk/locales/*.json`                                                | The English, Spanish, French, German and Portuguese message catalogs. French, German and Portuguese are beta: not reviewed by a native speaker yet, so their wording may change; their keys are stable.                                                                                                                                 |
| `app-sdk` (bin)                                                                 | `openapi` writes the backend's contract, `check` checks the app in CI, `i18n` checks and fills its catalogs, `routes` writes TanStack Router file routes.                                                                                                                                                                               |
| `@eskais/app-sdk/next`                                                          | The Next.js adapter, in the browser: `useNextRouter`, `ScreenHydration`.                                                                                                                                                                                                                                                                |
| `@eskais/app-sdk/next/server`                                                   | The Next.js adapter, on the server: `navPage`, `resourcePage`, `resourceHandler`.                                                                                                                                                                                                                                                       |

## Every define at a glance

| Define             | What it declares                                                  | Hook                             |
| ------------------ | ----------------------------------------------------------------- | -------------------------------- |
| `defineResource`   | One kind of record: its service, its fields and its rules         | `useResourceList`, `useResource` |
| `defineValues`     | A field's values, each with its text and tone                     |                                  |
| `defineAction`     | Something to do with rows or a record, with its `can` and confirm | `useAction`, `useActionDialog`   |
| `defineBulkAction` | An action over many rows that reports each row that failed        | `useBulkAction`                  |
| `defineView`       | A list's filters, sort, columns and saved views                   | `useView`                        |
| `defineNav`        | The navigation manifest: groups, items, counts, routes            | `useNav`, `useRoutedNav`         |
| `defineErrors`     | How failures classify, read, show and retry                       | `useErrorText`                   |
| `defineApp`        | The app: its `permissions`, `me`, languages, audit                | `usePermission`, `app.as(user)`  |
| `defineTenant`     | Workspaces: where the active one lives, how services send it      | `useTenant`                      |
| `defineWords`      | A screen's sentences, with typed placeholders                     | `useText`                        |
| `translate`        | A resource, action or sentence in another language                |                                  |
| `defineLocale`     | One language of the app, over the shipped words                   | `useLabels`, `useFormat`         |
| `defineDraft`      | Unsaved changes kept and flushed                                  | `useDraft`                       |
| `defineFlow`       | A multi-step form with guards                                     | `useFlow`                        |
| `defineConsent`    | A versioned legal acceptance                                      |                                  |
| `defineImport`     | CSV and Excel import with mapping and checks                      |                                  |
| `defineUpload`     | Files sent as they're chosen, with progress and retry             | `useUpload`                      |
| `defineJob`        | A long server job, followed across reloads                        | `useJob`, `useJobs`              |
| `defineLive`       | A push source that writes changes into the cache                  | `useLive`                        |
| `defineSettings`   | Typed preferences in a store of your choice                       | `useSettings`                    |
| `defineShortcuts`  | The app's keyboard shortcuts                                      |                                  |
| `defineUrlState`   | Typed state in the URL's search params                            | `useUrlState`                    |

A feature's define comes from its entry and its hook from that entry's `/react`: `defineTenant` and `defineSettings` from `/settings`; `defineDraft`, `defineFlow` and `defineConsent` from `/features`; `defineImport` and `defineUpload` from `/files`; `defineJob` and `defineLive` from `/live`. The rest are in the core and `/react`.

## Example

```tsx
import en from "@eskais/app-sdk/locales/en.json"
import {
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  hashRouter,
  MoneyUnits,
  restService,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"

import { choice, date, money, number, text } from "@/components/ui/fields"
import { ResourcePage } from "@/components/ui/resource-page"
import { Tone } from "@/lib/tone"

const status = defineValues({
  draft: "Draft",
  sent: { label: "Sent", tone: Tone.info },
  paid: { label: "Paid", tone: Tone.success },
})

const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: restService("/api/invoices"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true }),
    status: choice(status, { label: "Status", filter: true }),
    dueOn: date({ label: "Due", required: true }),
    total: money({ label: "Total", required: true, min: 1 }),
  },
})

const app = defineApp({
  resources: [invoices],
  locales: [defineLocale("en", { base: en })],
  money: { currency: "EUR", units: MoneyUnits.minor }, // the backend sends cents
})

export function App() {
  return (
    <DataLayer app={app} router={hashRouter()}>
      <ResourcePage resource={invoices} />
    </DataLayer>
  )
}
```

That is a whole screen: the list with its search, a status filter and sorting by number, the create and edit forms, and each invoice's page. It works in any React app (Vite, or your own bundler). The service calls `GET /api/invoices?page=1&size=25&sort=number,asc`, `GET /7`, `POST`, `PATCH /7` and `DELETE /7`. With no backend yet, `service: memoryService({ count: 40 })` runs the same screen on generated rows.

**A screen shows what you declared and nothing else.** Export, import, the columns menu, saved views, and actions in the row menus or over a selection each wait for their prop. Nothing has to be turned off.

**Mistakes stop at the type-check.** A misspelt field, a filter by a field that isn't one, a status that doesn't exist or a translation with a label missing doesn't compile. The skill lists each message with its fix, in [`references/mistakes.md`](skills/eskais-app-sdk/references/mistakes.md).

`hashRouter()` and `historyRouter()` need no router library, `tanstackRouter(router)` follows TanStack Router, and any other router is an object of four functions (`RouterAdapter`).

## The backend

App SDK puts nothing on the server. Gather the definitions in `defineApp({ resources, actions, permissions, me, locales })` and write what the backend has to answer, as OpenAPI 3.1:

```bash
npx app-sdk openapi --out openapi.json
```

The document has every request the client makes: lists with their filters, sort, pages and export, records with their versions, errors, actions (with `202` when a person must approve first), the tenant, and the endpoints of the stores the app uses (saved views, the audit log, notifications, the session).

Who may is one plain contract any backend serves: `GET /me` answers `{ permissions: string[] }`, and a row may carry `can: { refund: { allowed: false, reason: "…" } }`. Each action reads it in its `can`: `can: ({ has }) => has(Permission.ordersRefund)`, or `can: ({ row }) => row?.can?.refund`.

## Next.js

`npx shadcn@4.23.0 add @eskais/app-next-backend` writes a Next.js App Router app over a backend you don't write: sign-in, the shell, and pages rendered on the server as the person. It uses the same definitions; `@eskais/app-sdk/next` and `/next/server` hold the adapter.

The [demo app](https://ui.eskais.com/docs/app-sdk-demo/) is a whole back office built this way, and the [guides](https://ui.eskais.com/docs/app-sdk/) cover each define with examples.

## License

MIT
