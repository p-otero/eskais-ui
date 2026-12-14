---
name: eskais-app-sdk
description: Builds screens over data with @eskais/app-sdk and the Eskais UI resource-* and nav-* blocks. You declare resources, actions, navigation and permissions once, and the blocks render the lists, forms, record pages, imports and the app shell. Use when the task is screens over data, even when nobody names App SDK. Examples are an admin panel, a back-office or internal tool, CRUD, list and edit, or a table with filters, search and pagination against an API. It also covers role permissions, CSV/Excel import or export, file uploads, a wizard or multi-step form, a settings page, background jobs, live data, a session idle timeout, sign-in against a backend that owns the session, and the OpenAPI contract the backend implements. Works in any React app (Vite, TanStack Router) and in Next.js. Load it at the first step that touches data, even a small one such as a shell with sign-in. Not for a marketing page or a single widget.
---

# Eskais App SDK

`@eskais/app-sdk` is the application layer over Eskais UI. You describe **what data there is and what can be done with it**, and the package handles the rest:

- loading, filtering, paging and saving;
- confirming, undoing and retrying;
- permissions, languages and navigation.

It's a frontend library: React in the browser, over **any backend** that answers HTTP. `npx app-sdk openapi` writes what that backend has to implement, so nothing of App SDK runs on it. Next.js is an optional adapter over the same definitions.

The npm package is headless. Copy the screens into the project with `shadcn add`: the `resource-*` blocks (`ResourcePage`, `ResourceTable`, `ResourceForm`…) and the `nav-*` blocks (`NavShell`, `NavScreen`…). Load the `eskais-ui` skill too, for components, tokens and the registry setup.

**In a Next.js App Router app it also renders on the server.** There, `resourcePage` and `navPage` read the session from the request's cookie, fetch the list's first page on the server as the person and send it as HTML; the blocks then hydrate and keep it live. You write no server `fetch`, no cookie forwarding and no `useEffect`. The blocks are client components only so they can hydrate. Against a backend you don't write, one command writes the whole wiring: `npx shadcn@latest add @eskais/app-next-backend`, then edit `admin/resources.ts` (see "Install").

**Check each signature in `node_modules/@eskais/app-sdk/docs/api.md` before you call it, one section at a time.** The file is about 14,000 lines, so never read it whole: `rg -n '^#+ ' node_modules/@eskais/app-sdk/docs/api.md` lists its sections. The ones a first list needs are "8.1 `defineResource`", "3.1 `restService`" (or "3.2 `springService`"), "15.2 Lists, records and counts" for the hooks and "17.1 Resource blocks" ("16.2 Pages: `navPage` and `resourcePage`" too in a Next.js app). This skill says what to reach for; the reference says exactly how to call it.

## When to use it

| Use it                                                                        | Don't                                                |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| Records people list, search, create, edit and delete (customers, orders…)     | A marketing or landing page                          |
| An admin area, back office, internal tool or dashboard over an API            | One widget with no data behind it (a pricing toggle) |
| Per-role or per-record permissions, with reasons                              | A page that only shows static content                |
| Imports, exports, uploads, wizards, settings, jobs, live updates, idle logout | A one-off fetch whose data no screen lists or edits  |

When in doubt, check whether there is a set of records with an id that people act on. If there is, it's a resource.

## Which data layer

Eskais UI has two, one on top of the other. Pick one per app:

| Layer                                 | For                                                                                                                          | Declares a record with                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| App SDK (this skill)                  | screens over data in an app: resources, lists, records, forms, permissions, session, navigation                              | `defineResource<T>()({ key, schema, service })` from `@eskais/app-sdk`         |
| `server-data` (the `eskais-ui` skill) | one table, list or combobox over a custom source, with no app around it: a widget in a page that otherwise doesn't list data | `defineServerResource({ key, fetch })` from `@/components/ui/use-server-query` |

- App SDK sits on `server-data`: `ResourceTable` is a `ServerDataTable`, `ResourceList` a `ServerList`, `ResourceCombobox` a `ServerCombobox`, and `DataLayer client={createDataClient()}` is the same query cache. An existing `PageSource` becomes a service with `fromPageSource`.
- **Don't mix them for the same resource.** A `useServerQuery`, `useSourceMutation` or `ServerDataTable` over records that are also a resource skips its session scope, permissions, error policy and refreshes. Drop to a single block or a hook of App SDK instead (see "Every level is an exit" below).
- `server-data`'s `defineServerResource` declares one cached query. App SDK's `defineResource` declares a kind of record. Import the one of the layer you chose.
- **Decide the data layer in the first step that touches data, even a small one** (a shell with sign-in, one list). Later steps build on that decision. If the app will have screens over data, install App SDK in that first step; "not a dependency yet" isn't a decision to keep.
- **If the app has no resources yet, define them now, even if earlier code uses `fetch` + `useState`.** Move that code onto resources as you touch it. Don't extend a hand-written fetch pattern because it's "the established architecture": each screen added on it is one more to move later, without the cache, session scope, permissions, error policy or refreshes. `references/data-and-services.md`, "Moving fetch + useState onto a resource", has the recipe.

### Done means a resource

These are checks, not advice. A step that touches a screen over data isn't done, and isn't reported as done, until they pass:

1. **An earlier step built screens with `fetch`: the smallest move is one resource, not the whole app.** Define the resource of the screen you're building and render it with `ResourceTable` (or `useResourceList` under your own markup) inside the existing page; keep the existing shell, session and routes. That is one `defineResource`, one `DataLayer` around the page's content, and the block: `references/data-and-services.md` opens with the recipe, "Moving fetch + useState onto a resource". It answers the reasons a step gives for stopping early:
   - "it needs **app-wide integration**" or "providers": it needs one `DataLayer` around the screens that use resources, in the layout you already have. No `NavShell`, no new routes, no other screen changes.
   - "**limited scope**" or "a **bounded shell**": the scope is the screen you're building, and so is the move. A brief that names a screen asks for that screen to work, and a resource is how it works here.
   - "a **follow-up**", "a migration gap", "not integrated in this attempt": the step that writes the screen writes it on a resource. Nobody comes back to move it.
2. **The screen reads its records through a resource.** A list, record or form that loads with `fetch` + `useState`, or a `fetch("/api…")` in a component, is unfinished work, even when the screen works. Finish it in this step.
   **A table is a `ResourceTable`, also when the spec words it differently.** A checkbox filter, "12% · Low" in a cell, a link column, "Page 2 of 5", a search placeholder and the empty sentence are options of the resource and the block: `references/data-and-services.md`, "A list as its spec draws it", has them in one example. A `<table>` with your own sort buttons and pager is unfinished work.
3. **Never defer the move to a follow-up.** "Migrate to resources later", "in a follow-up" or "departs from the skill's guidance" in a report means the step stopped early. The step that touches a screen moves it onto a resource.
4. **Sign-in is not the data layer.** After `NavSignIn` and the session, define the first resource and render it in the same step; using App SDK only for the session leaves every screen hand-written.
5. **Blocks you install are used.** Add a block when the step renders it, and render it in that step. An installed `resource-page` or `nav-shell` that nothing imports is unfinished work, never "installed for later".
6. **Lint passes.** With the `lint-rules` item, `eskais/data-through-resource` is an error in any project that depends on `@eskais/app-sdk` or has this skill: a `fetch` to `/api` or to `${backend}/api` (in a component, a server component or a page), a server component that calls a service's `list()` and draws the rows, a `QueryClient` of your own, or a `useEffect` + `fetch` + `useState` load. Fix the code, don't silence it; only a call that isn't records (sign-in with a provider, an upload, a third-party API) keeps its `fetch`, with `// oxlint-disable-next-line eskais/data-through-resource -- <why>` on the line before.
7. **Run the check.** With the mockup CLI in the project, `npx eskais-mockup inspect` (`pnpm exec`, `bunx`) prints `app-sdk <version>  resources <count>  data-layer <files>`. Any `warning` line under it (App SDK installed with no resource, no `DataLayer`, a raw `fetch` to `/api` or `${backend}/api` outside a resource, a `QueryClient` of your own) is work to do before you report. Without the CLI, search the sources for `defineResource`, `fetch(` and `new QueryClient` yourself.
8. **Check the words.** After a step that adds or changes texts, `npx app-sdk i18n check` (`pnpm exec`, `bunx`) exits with 0. It reports keys one language lacks, keys the code uses that no catalog has, ICU and placeholder mistakes, and keys that repeat a word the package ships. Fix its errors and its warnings before you report (`references/i18n-and-formatting.md`, "Check the catalogs before you report").
9. **Check the app.** Gather the definitions in one `defineApp({ resources, actions, nav, permissions, tenant, i18n, services })` (`admin/app.ts`; `app-next-backend` writes it), and `npx app-sdk check` exits with 0: it reports resources nothing permits, actions no permission covers (a new action goes in `uses`, or everyone is refused it), action and field labels a language lacks, refusals without a reason, nav items for missing resources, destructive actions without a confirmation, tenant resources whose service sends no tenant, hand `fetch("/api…")`, and everything `i18n check` finds. `references/permissions-and-nav.md`, "One app definition and its check", has the table.
10. **Look at the screens.** Open each one at 1280px and 390px, or capture it, and go through "Look at it before you finish" in `references/page-design.md`: one highlighted button, nothing said twice, no row of controls that could go. Read that file before choosing columns, fields and actions, too.

## The mental model

1. **Resources** (`defineResource`): one kind of record. It holds a schema, a service that reads and writes it, and its columns, fields, filters and relations. Everything not declared comes from the schema.
2. **Actions** (`defineAction`, `defineBulkAction`): what people do beyond create, update and delete ("mark paid", "block"). One definition gives you:
   - the row menu entry and the bulk button;
   - the palette command and the record page button;
   - the confirmation and the toasts;
   - the agent tool.
3. **Navigation** (`defineNav`): one manifest feeds the sidebar, breadcrumb, ⌘K palette, shortcuts and document title.
4. **Permissions** (`definePermissions`, or `createSession({ can })`): one `can` that every table, button, route and agent asks. It answers `true` or a refusal with the reason.
5. **`DataLayer`** (`@eskais/app-sdk/react`): the provider above every screen, with the session, router, locale, error policy and preferences.
6. **Blocks** render it all: `ResourcePage resource={customers}` is a whole screen, and `NavShell nav={nav}` is the whole shell.

Every level is an exit. You can use `ResourcePage`, single blocks (`ResourceTable`, `ResourceForm`), only the hooks (`useResourceList`, `useResourceMutations`), or the `ResourceService` contract directly.

## Install

Commands are written for npm; use the package manager the project's lockfile names. Translate `npx <package>@<version>` to `pnpm dlx` or `bunx --bun`, `npx <command>` of an installed package to `pnpm exec` or `bunx`, and `npm install` to `pnpm add` or `bun add`.

### First: keep the pins exact

Before the first `shadcn add`, tell the package manager to save exact versions. `shadcn add` installs each item's npm dependencies at the exact version it was built with, and without this npm saves them as `^` ranges, also over an exact pin the project already had (`"@ui-sdk/core": "0.1.0-beta.25"` becomes `"^0.1.0-beta.25"`); pnpm and bun save a versionless dependency (`lucide-react`) as a range.

| Package manager | File and line                                  |
| --------------- | ---------------------------------------------- |
| npm             | `.npmrc`: `save-exact=true`                    |
| pnpm            | `pnpm-workspace.yaml`: `saveExact: true`       |
| bun             | `bunfig.toml`: `[install]` then `exact = true` |
| yarn            | `.yarnrc.yml`: `defaultSemverRangePrefix: ""`  |

Checked with shadcn 4.23, npm 11, pnpm 12 and bun 1.4 (not yarn): with these, every dependency `add` writes is exact. pnpm 12 ignores `save-exact` in `.npmrc`; bun reads either file. A pin already turned into a range goes back to exact by hand.

### Then add the blocks

Each command is safe at any point, including in an app that already has screens built without App SDK. It adds packages to `package.json` and the blocks' files under your `ui` alias, and changes nothing else. The `@eskais` registry must be in `components.json` (the `eskais-ui` skill's "Install" says how). Add what the step needs:

| Step                                                                         | Command (npm; `pnpm dlx`, `bunx --bun`, `yarn dlx` the same) | Files it adds |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------- |
| Sign-in against a backend that owns the session                              | `npx shadcn@latest add @eskais/nav-sign-in`                  | 45            |
| The app shell (sidebar, ⌘K, dialogs)                                         | `npx shadcn@latest add @eskais/nav-shell`                    | 211           |
| The first list with its forms and record page                                | `npx shadcn@latest add @eskais/resource-page`                | 265           |
| A form on its own                                                            | `npx shadcn@latest add @eskais/resource-form`                | 163           |
| Next.js: sign-in, shell and the first list against a backend you don't write | `npx shadcn@latest add @eskais/app-next-backend`             | 303           |

In a React app, `nav-sign-in`, `nav-shell`, `nav-screen`, `nav-breadcrumb` and `resource-page` are the whole back office, and `references/react.md` has every file around them.

`app-next-backend` is the first one to add in a Next.js App Router app: it writes the whole wiring of "Recipe: an external backend with a cookie session" (`references/nextjs.md`) as files you own, so the first list is one edit. After it, set `BACKEND_URL` and edit `admin/resources.ts`: rename `projects`, give it the backend's record schema and path, and its words in `admin/messages/en.json`. Everyone signed in may read and write until you give `admin/permissions.ts` your roles. Every other file (session, sign-in page, shell, catch-all page, `/api` proxy) already works.

Then add `zod` (`npm install zod`, `pnpm add zod` or `bun add zod`), or any Standard Schema library (`app-next-backend` adds it). `nav-sign-in`, `nav-shell` and `resource-page` together add 296 files, since they share most of them.

**That size is expected; keep the files.** Every count includes the 21 files of this skill (`.agents/skills/eskais-app-sdk/`), and the rest is component source you own: the form controls a field kind can need (date, number, file, color, lines), the table, filters and their agent tools. Nothing is generated, and a file no screen imports adds nothing to the bundle. Don't revert the install to hand-write a session, a table or a form instead.

**A `shadcn add` can take up to 10 minutes; wait for it.** It installs the npm dependencies first and writes files only after, and on a busy machine or a cold cache that step alone takes minutes with no output. Run it with a timeout of at least 10 minutes, or in the background and wait for it to exit. Never kill an install you started (the `shadcn` process or the `npm install`, `pnpm add` or `bun add` under it): a killed install writes nothing and leaves `package.json` half done. If it is still running after 10 minutes, report that it is still running, with the command, and wait; don't replace it with hand-written code.

**A `shadcn add` that fails is retried, not replaced.** When it exits with an error:

1. Check the registry answers: `npx shadcn@latest view @eskais/<name>` prints the item's JSON.
2. Install the item's npm dependencies yourself, at the versions that JSON lists (`npm install -E @eskais/app-sdk@<version> @tanstack/react-query@<version>`), to see the package manager's own error. A release-age refusal (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`, a `minimumReleaseAge` or `min-release-age` hold) is the user's policy: stop and ask before changing it. A network error is retried.
3. Run the same `shadcn add` once more. It skips what is already installed.

Only if it fails again, report the command and its error and stop. Never hand-write the block, the session or the data layer instead.

What it brings:

- `@eskais/app-sdk`: headless, with no runtime dependencies of its own, pinned by the blocks to the version they were built with;
- `@tanstack/react-query`: the query cache, pinned by the blocks too (`server-data` uses it already);
- `zod`, for the schemas (any Standard Schema library works);
- the blocks' source files, and this skill.

Add more as needed: `resource-actions`, `resource-approvals`, `resource-audit-log`, `resource-board`, `resource-dashboard`, `resource-import`, `resource-flow`, `resource-upload`, `nav-breadcrumb`, `nav-screen`, `nav-jobs`, `nav-notifications`, `nav-idle-timeout`, `nav-settings`, `nav-appearance` and `resource-routes` (TanStack Router). A shell with sign-in is `nav-shell` and `nav-sign-in` against a backend that owns the session (`references/react.md`; in Next.js, `references/nextjs.md`, "Recipe: an external backend with a cookie session"); add `resource-page` with the first list.

### A React app (Vite)

```tsx
// app.tsx
import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, hashRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"

import { ResourcePage } from "@/components/ui/resource-page"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { customers } from "@/admin/resources"

const locale = defineLocale("en", {
  base: en,
  messages: {
    resources: { customers: { one: "Customer", other: "Customers" } },
  },
})
const client = createDataClient()
const router = hashRouter()

export function App() {
  return (
    <DataLayer client={client} router={router} locale={locale}>
      <ResourcePage resource={customers} />
      <ToastStack />
    </DataLayer>
  )
}
```

`hashRouter()` needs no server setup. Use `historyRouter()` for clean URLs, but then the server must answer every path with `index.html`.

`references/react.md` has the whole app: sign-in, the shell, every screen from one `NavScreen`, the router table and the development proxy.

### TanStack Router

With the route builder from `resource-routes`:

- `defineNav({ routes: tanstackRoutes({ parent: () => rootRoute }), items })`;
- then `rootRoute.addChildren([...nav.routes()])`, and `DataLayer router={tanstackRouter(router)}`.

For file routes, `npx app-sdk routes --from @/admin/resources --resource customers --resource orders` writes them.

### Next.js App Router, as an adapter

The definitions above stay as they are; the adapter renders them on the server first.

Against a backend you don't write, `npx shadcn@latest add @eskais/app-next-backend` writes all of this; the list below says what it wrote. With route handlers of your own, you need:

- one shared `admin/` folder of definitions (resources, nav, permissions), loaded by the server and the browser;
- one route handler per resource, or none when an external backend serves the data;
- one catch-all page;
- a client `providers.tsx` with `useNextRouter`.

`references/nextjs.md` has every file, and a recipe for a backend you don't write. Guards live in the pages (`navPage`'s `signIn`, `requireSession`), never only in a layout or in Next 16's `proxy.ts` (formerly `middleware.ts`), which sees only that a cookie exists.

## Decide

| Need                                                                      | Define or hook                                                          | Block that renders it                                  | Read                                          |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------- |
| A list with search, filters, sort, paging, saved views                    | `defineResource`, `defineView`                                          | `ResourcePage`, `ResourceTable`, `ResourceList`        | `references/data-and-services.md`             |
| Create or edit a record                                                   | `defineResource` fields                                                 | `ResourceForm` (inline, dialog, drawer, page)          | `references/data-and-services.md`             |
| An order with its lines, nested create bodies                             | `embeds`, a field's `total`, `restService<T, Id, F, Input>`             | `ResourceLines` (inside `ResourceForm`)                | `references/forms-flows-drafts.md`            |
| A record's page with tabs and related lists                               | `relations`, `detail`                                                   | `ResourceDetail`                                       | `references/data-and-services.md`             |
| A record's page that is its edit form                                     | `detail: { editable: true }`                                            | `ResourceDetail` (`editable`)                          | `references/data-and-services.md`             |
| A page that looks right: columns, the main button, figures, phones        | `detail.primary`, `mobile` slots                                        | `ResourcePage`, `StatGroup`                            | `references/page-design.md`                   |
| Bookings or appointments by day, time slot and room                       | start and end fields, a column field, `useResourceOptions`              | `ResourceSchedule` (a `DaySchedule`)                   | `references/data-and-services.md`             |
| Pick a related record                                                     | `belongsTo`, `manyToMany`                                               | `ResourceCombobox`                                     | `references/data-and-services.md`             |
| A REST, Spring or custom backend                                          | `restService`, `springService`, `readOnlyService`, `ResourceService`    |                                                        | "A real backend" below                        |
| What the backend has to implement, as OpenAPI 3.1                         | `npx app-sdk openapi`, `openApiDocument`, `defineApp`'s `endpoints`     |                                                        | `references/backend-contract.md`              |
| The React app around it: `DataLayer`, router, sign-in, proxy              | `DataLayer`, `historyRouter`, `tanstackRouter`, `RouterAdapter`         | `NavShell`, `NavScreen`, `NavSignIn`                   | `references/react.md`                         |
| A URL or backend query with its own names, sort syntax or page base       | `defineQueryCodec`, `flagParam`, `QueryPreset`                          |                                                        | `references/data-and-services.md`             |
| Your own list or widget over a resource                                   | `useResourceList`, `useResource`, `useResourceMutations`                |                                                        | `references/data-and-services.md`             |
| A button that does something to records                                   | `defineAction`, `useAction`                                             | `ResourceActionButton`, `rowActions`, `bulkActions`    | `references/actions-and-errors.md`            |
| A status with rules: approve, ship, cancel with a reason                  | `defineWorkflow`, `useWorkflow`                                         | `ResourceStatus`, every action place                   | `references/actions-and-errors.md`            |
| An enum's labels, tones and options (statuses, kinds)                     | `defineValues`                                                          | columns, filters, fields, `ValueBadge`                 | `references/data-and-services.md`             |
| Assigned to a user: Me / Unassigned filters, "Assign to me"               | `assignee`                                                              | a column, a filter and an action                       | `references/data-and-services.md`             |
| Many rows at once, with per-row failures                                  | `defineBulkAction`, `useBulkAction`                                     | `ResourceTable` selection bar                          | `references/actions-and-errors.md`            |
| How errors read, show and retry                                           | `defineErrors`, `useErrorText`                                          | toasts, inline errors                                  | `references/actions-and-errors.md`            |
| Edit conflicts                                                            | `concurrency`, `isEditConflict`                                         | `ResourceConflictDialog` (inside `ResourceForm`)       | `references/actions-and-errors.md`            |
| Replies and internal notes on a record (a ticket's conversation)          | `defineThread`, `restThread`, `useThread`                               | `ResourceThread`, `ResourceThreadComposer`             | `references/data-and-services.md`             |
| A record that repeats: daily or weekly, taken dates, this and following   | `FieldKind.recurrence`, `seriesConflictsOf`, `seriesScopeField`         | `ResourceForm` (`RecurrenceField`), action forms       | `references/forms-flows-drafts.md`            |
| Cards in columns that save a move: a kanban, a pipeline                   | `defineBoard`, `useBoard`                                               | `ResourceBoard`                                        | `references/boards-and-dashboards.md`         |
| Figures and charts: counts, sums, change over the last 30 days            | `defineMetric`, `defineDashboard`, `useDashboard`                       | `ResourceDashboard`                                    | `references/boards-and-dashboards.md`         |
| Who changed a record, and what (the backend's audit)                      | `audit.history`, `restHistory`, `useResourceHistory`                    | `ResourceHistory`, a row action and a detail tab       | `references/history.md`                       |
| Roles and per-record rules                                                | `definePermissions`, `usePermission`, `betterAuthSession`               | every block turns controls off with the reason         | `references/permissions-and-nav.md`           |
| An agent acting for a person, with fewer permissions                      | `session.actAs`, the `DataLayer`'s `agent`, `useAgentSession`           | the agent groups of every block                        | `references/agent-governance.md`              |
| Show what an action would change before it runs                           | `defineAction`'s `preview`, `useActionPreview`                          | `ResourceActionButton`'s confirm step                  | `references/agent-governance.md`              |
| A person approves what an agent (or a big amount) asks                    | `defineApprovals`, `useApprovals`, `useApprovalDecision`                | `ResourceApprovals`                                    | `references/agent-governance.md`              |
| Who did what, and how it ended: an audit log                              | `defineAudit`, `useAuditLog`                                            | `ResourceAuditLog`                                     | `references/agent-governance.md`              |
| Sidebar, breadcrumb, ⌘K, shortcuts                                        | `defineNav`, `navItem`, `count`, `defineShortcuts`                      | `NavShell`, `NavBreadcrumb`, `NavCommand`, `NavScreen` | `references/permissions-and-nav.md`           |
| ⌘K over pages, actions, commands and records                              | `defineCommand`, `defineSearch`, `useSearch`                            | `NavShell`, `NavCommand`                               | `references/permissions-and-nav.md`           |
| Breadcrumb, document title or menu in a shell of your own                 | `useNav`, `useDocumentTitle`, `nav.trail`                               | `NavBreadcrumb`, `NavCommand`                          | `references/permissions-and-nav.md`           |
| A link to a filtered, sorted page of a list (an email, an agent's answer) | `view.url(state)`; agents call the list's `link`                        |                                                        | `references/data-and-services.md`             |
| Typed filters or tabs in the URL                                          | `defineUrlState`, `useUrlState`                                         |                                                        | `references/permissions-and-nav.md`           |
| A multi-step form or wizard                                               | `defineFlow`, `useFlow`                                                 | `ResourceFlow`                                         | `references/forms-flows-drafts.md`            |
| Keep unsaved changes, warn before leaving                                 | `defineDraft`, `useDraft`                                               | `ResourceForm draft`                                   | `references/forms-flows-drafts.md`            |
| A feature gated by a record's state                                       | `defineCapability`, `useCapability`                                     | actions turn off with the reason                       | `references/forms-flows-drafts.md`            |
| Accept terms, versioned                                                   | `defineConsent`, `withConsents`                                         | `ConsentField`                                         | `references/forms-flows-drafts.md`            |
| Import CSV or Excel                                                       | `defineImport`                                                          | `ResourceImport`, `ResourcePage importer`              | `references/files.md`                         |
| Export CSV, Excel or JSON, as a file, a link or a job                     | `defineExport`, `exportCsv`, `exportXlsx`                               | `ResourcePage exporter`, the contract's `?export=`     | `references/files.md`                         |
| Upload files with progress                                                | `defineUpload`, `useUpload`                                             | `ResourceUpload`, a field's `upload`                   | `references/files.md`                         |
| A long server job (export, recompute)                                     | `defineJob`, `useJob`, `useJobs`, `stream`                              | `NavJobs`                                              | `references/async-and-live.md`                |
| Pushed changes (SSE, WebSocket, Firestore)                                | `defineLive`, `useLive`, `eventSourceHub`                               | lists and records follow                               | `references/async-and-live.md`                |
| Poll until done, a server lock, a countdown                               | `usePollUntil`, `useLease`, `useNow`, `useCooldown`                     |                                                        | `references/async-and-live.md`                |
| Who is signed in, sign out, idle timeout                                  | `createSession`, `endSession`, `useIdleTimeout`                         | `NavIdleTimeout`                                       | `references/session-and-app-state.md`         |
| Your own auth provider (Clerk, Auth0, Supabase, a JWT)                    | the `Session` contract, `createSession`, `permissions.session`          |                                                        | `references/session-and-app-state.md`         |
| Sign out in every tab, a session the backend revoked                      | `shareSessionEnd`, `useSharedSessionEnd`, `expireSession`               |                                                        | `references/session-and-app-state.md`         |
| Sign-in when the backend owns the session (a cookie)                      | `backendSession`, and `createBackend`, `nextSessionGuard` in Next.js    | `NavSignIn`, `NavSignOut`                              | `references/react.md`, `references/nextjs.md` |
| User or app settings                                                      | `defineSettings`, `useSettings`                                         | `NavSettings`                                          | `references/session-and-app-state.md`         |
| Dark mode, theme, palette, density, corners: the person's and the org's   | `defineAppearance`, `useAppearance`, `readAppearance`                   | `NavAppearance`, `NavAppearanceProvider`               | `references/session-and-app-state.md`         |
| An in-app notification inbox, unread badge, toasts                        | `defineNotifications`, `useNotifications`, `restNotifications`          | `NavNotifications`, `NotificationsPage`                | `references/notifications.md`                 |
| Confirm, alert or prompt from code                                        | `useDialogs`                                                            | `NavDialogs` (inside `NavShell`)                       | `references/session-and-app-state.md`         |
| Texts, languages, dates and money                                         | `defineLocale`, `msg`, `useFormat`, `plainDate`, `fromNextIntl`         |                                                        | `references/i18n-and-formatting.md`           |
| The app's languages, a switcher, words without a `DataLayer`              | `defineLocales`, `LocaleProvider`, `useText`, `nextLocale`, `NavLocale` |                                                        | `references/i18n-and-formatting.md`           |
| Next.js pages, handlers, server sessions                                  | `navPage`, `resourcePage`, `resourceHandler`, `nextPermissionSession`   |                                                        | `references/nextjs.md`                        |
| The app's definitions in one place, checked in CI                         | `defineApp`, `checkApp`, `npx app-sdk check`                            |                                                        | `references/permissions-and-nav.md`           |
| Workspaces or organizations: switch, isolate, per-tenant roles            | `defineTenant`, `useTenant`, `betterAuthTenants`, `claimTenants`        | `NavTenantSwitcher`, `InvitationPanel`                 | `references/multi-tenancy.md`                 |
| Test what an agent may and may not do (Vitest, Playwright)                | `expectAgentAllowed`, `expectAgentRefused`, `expectAgentNeedsApproval`  | every block's agent actions                            | `references/testing.md`                       |
| `references/migrating-0.3.md`                                             | taking an app from 0.2 to 0.3: every name that changed, old and new     |

## A real backend

If the backend doesn't exist yet, or is yours to specify, define the resources and write its contract with `npx app-sdk openapi --out openapi.json` (`references/backend-contract.md`). If it exists, read its contract first (its error bodies, how it pages and sorts, how it checks versions, where the list lives, how sign-in works), then set each of these once. Never write an `api.ts` that maps any of them by hand.

| Concern       | Plain REST (`{ message, code }`, pages from 1)                                    | Spring Data REST (`Page<T>`, pages from 0)                      | Read                                                                    |
| ------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Service       | `restService(base, options)`                                                      | `springService(base, options)`                                  | `references/data-and-services.md`, "A real backend"                     |
| Errors        | `errorFormat: ErrorFormat.rest`                                                   | `errorFormat: ErrorFormat.spring`                               | same; codes worded in `references/actions-and-errors.md`                |
| Backend query | `query: defineQueryCodec({ preset: QueryPreset.rest, params, sort })`             | `query: defineQueryCodec({ preset: QueryPreset.spring, … })`    | `references/data-and-services.md`, "Matching a backend's URL grammar"   |
| Address bar   | the view's `codec: defineQueryCodec({ sort: { syntax: SortSyntax.signed } })`     | same                                                            | same                                                                    |
| Versions      | `version: bodyVersion()` (409 with `current`) or `ifMatchVersion()` (412)         | `version: ifMatchVersion()`                                     | `references/data-and-services.md`, "A real backend"                     |
| Paths         | `paths` only for an operation away from the base                                  | `paths: { list: "/api/x/search/filter" }` when it filters there | same                                                                    |
| Session       | `backendSession` and `NavSignIn`                                                  | same                                                            | `references/react.md`; `references/nextjs.md`, the recipe, with Next.js |
| Words         | `LocaleProvider` with `nextLocale` where there's no `DataLayer` (sign-in, public) | same                                                            | `references/i18n-and-formatting.md`                                     |

## Rules

1. **No hand-rolled data plumbing when a resource fits.** Don't write `useEffect` + `fetch` + `useState` for loading, error and data. Declare a resource and use a block, `useResourceList`, `useResource` or `useResourceMutations`. They bring the cache, the session scope, retries, refresh and optimistic changes.
2. **Don't rebuild a block that exists.** There are blocks for:
   - tables, forms, record pages and pickers;
   - import, upload, wizards and conflict dialogs;
   - the shell, breadcrumb, palette, jobs, the idle warning and settings.
     Customise them through the definition (`columns`, `fields`, `detail`, `routes`), the block's props, or by editing the copied file. Search first: `npx shadcn@latest search @eskais -q "resource"`.
3. **Every user-visible string goes through the catalog.** Resource names, fields and enum values live under `resources.<key>` in your `defineLocale` messages. Everything else (labels, confirmations, toasts, refusal reasons, nav groups) is `msg("key")`. Never hardcode a sentence in a definition. Reuse the shipped words instead of adding keys: `msg(std.save)`, `t(std.cancel)` for actions and answers (never a key of yours for them), and nothing at all for a field most resources have (`name`, `email`, `status`, `createdAt`, `updatedAt`…), which falls back to the shared `fields.<field>`. The language is the app's: `defineLocales` once, `locales={appLocales}` on the `LocaleProvider` or `DataLayer`, and no method or hook ever takes a locale from app code.
4. **Actions refuse with reasons.** `can` returns `true` or `{ allowed: false, reason: msg("…") }`, never a bare `false`. The reason shows in the disabled button's tooltip and fails an agent's step. Don't hide a control to forbid it; let the block turn it off.
5. **Permissions are deny by default.** With `definePermissions`, a use no rule grants is refused. Map every `ResourceAction` you use in `uses`. A custom action needs `requires: Op.x`, or its id granted. Check on the backend too: the client's checks word a refusal, they don't protect data (with Next.js route handlers, `resourceHandler` asks the resource's `can` with the request's session).
6. **No loose semantic literals.** Compare with the constants (`ResourceAction.remove`, `ErrorReason.conflict`, `ActionTargetKind.row`), and declare your own enums as `as const` objects (`OrderStatus.paid`).
7. **Destructive actions confirm.** Use `confirm: { tone: Tone.destructive, … }` on the action, or `tone: Tone.destructive` on `useDialogs().confirm`. Both carry `data-agent-confirm`.
8. **Writes don't retry unless declared.** Use `idempotency: { create: Idempotency.key }` for a create that must not run twice, and `Idempotency.idempotent` for a safe update.
9. **Context goes last, in one object.** A check takes `{ session, notAllowed }` and answers `Allowed` (`resource.check(ResourceAction.update, row, { session })`, `action.check(target, { session })`, `nav.checkPath(path, { session })`); a run takes `{ session, signal }`, and `action.execute(target, input, { session })` checks first. A refused act rejects with `AppActionRefusedError`. A definition keeps `options` and names itself with `id`; a page effect is `attach({ router, session })`; a hook takes `(definition, target?, options?)`, with booleans as `{ enabled }`.
10. **Check the signature.** UI SDK and App SDK move fast. Before using any export, read its block in `node_modules/@eskais/app-sdk/docs/api.md`, and read the block file you installed (`src/components/ui/resource-page.tsx`) for its props.

## Common mistakes

| Mistake                                                                                                | Instead                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A table component with its own fetch, loading flag and pagination state                                | `ResourceTable resource={x}`, or `useResourceList(x, { view })`                                                                             |
| `if (user.role === "admin")` around buttons                                                            | `definePermissions` + `usePermission(op, { resource })`, or let blocks ask `can`                                                            |
| `toast.success("Saved")` after a call                                                                  | `defineAction({ success: msg("…") })`; `useResourceMutations` and the blocks toast per the error policy                                     |
| `can: () => false`                                                                                     | `can: () => ({ allowed: false, reason: msg("orders.onlyPending") })`                                                                        |
| `status === "paid"`                                                                                    | `const OrderStatus = { paid: "paid", … } as const` and `status === OrderStatus.paid`                                                        |
| `dog.save`, `vehicle.save`, `orders.fields.name: "Name"` in the catalog                                | `msg(std.save)`; nothing for a shared field (`fields.name` words it); `npx app-sdk i18n check` finds them                                   |
| `statusLabels`, `statusTones` and `statusOptions` maps per screen                                      | `defineValues(OrderStatus, { messages, tones })` on the column, the filter and the badge                                                    |
| `order.status === OrderStatus.draft && <Button>Submit</Button>`                                        | `defineWorkflow` transitions and `ResourceStatus`; refusals say why                                                                         |
| `<option value="me">Me</option>` and `assignee?.name ?? "Unassigned"`                                  | `defineAssignee<T>()({ key, resource })`: its `filter`, `column`, `fieldOptions` and `assignToMe`                                           |
| `"Customers"` in a column or nav label                                                                 | `resources.customers.other` in the catalog; `navItem(customers)` names itself                                                               |
| `defineResource({ … })`                                                                                | It's curried: `defineResource<Customer>()({ … })`                                                                                           |
| A `router` in a `defineNav` that Next.js loads on the server                                           | No router in the manifest; `useRoutedNav(nav)` in the browser                                                                               |
| `useNextRouter` under a `<Suspense>` above the page                                                    | Render it in the dynamic layout; a stream that starts early turns `notFound()` into a 200                                                   |
| Reading `window`, `Date.now()` or `localStorage` during render                                         | `useNow`, `useFormat().relative`, preference stores; they agree between server and browser                                                  |
| A hand-made confirm `Dialog` before a delete                                                           | `confirm` on the action, or `useDialogs().confirm({ tone: Tone.destructive })`                                                              |
| A new `QueryClient` beside a `ServerDataTable`, or to cache or abort a list                            | `DataLayer client={createDataClient()}`, so the blocks and hooks share one cache; superseded loads already abort                            |
| A server component that fetches `${BACKEND_URL}/api/…` with the cookie and passes rows to a hand table | `resourcePage(resource, { services })` or `navPage`: fetched on the server as the person, hydrated, with paging, filters and forms          |
| A server-rendered page by hand because App SDK "is client-side"                                        | It renders on the server: `references/nextjs.md`, "Where each piece goes", and `app-next-backend` for the wiring                            |
| "Needs app-wide integration", "limited scope", "follow-up" in a report                                 | One resource and one `DataLayer` around the screen you're building ("Done means a resource", item 1)                                        |
| Dropping the reason when a write fails                                                                 | `useAction(...).errorText`, `useErrorText()`, or `useActionDialog`, which keeps it in the dialog                                            |
| `useServerQuery` or `ServerDataTable` over records that are a resource                                 | One layer per resource: the resource's blocks, or `useResourceList`, `useResource`, `useResourceMutations`                                  |
| Reading and writing `URLSearchParams` for a list's filter, sort, page                                  | `defineView` or `ResourcePage view={{ codec }}` with `defineQueryCodec`; `defineUrlState` for the rest                                      |
| A hand-written cookie forward, `/api/session` fetch, sign-in or guard                                  | `backendSession`, `createBackend`, `nextSessionGuard`, `NavSignIn`, `NavSignOut`                                                            |
| Parsing error bodies into field errors by hand                                                         | `errorFormat: ErrorFormat.rest` or `ErrorFormat.spring`; codes worded under `errors.codes`                                                  |
| Putting off App SDK because the first step is small                                                    | Install it in the first step that touches data; later steps build on that choice                                                            |
| Adding a screen on the `fetch` + `useState` pattern an earlier step left                               | Define the resource now and move the old code onto it as you touch it                                                                       |
| A `use-text.ts` of your own over `resolveText(msg(…))`                                                 | `useText()` from `@eskais/app-sdk/react`: `t("orders.title")`, `t("orders.count", { count })`                                               |
| A labelled `<select>` written by hand                                                                  | `NativeSelect options placeholder` from the registry inside a `FormField` or `Field`; agents can set it                                     |
| An SLA or countdown text computed with `Math.floor(ms / 60000)`                                        | `TimeLeft deadline labels smallestUnit="minute"` (`largestUnit="hour"` for "49h 30m"), or `useNow` with `fmt.duration`                      |
| `Intl.DateTimeFormat(…, { timeZone: "UTC" })` over a `YYYY-MM-DD` date                                 | `useFormat().day("2026-12-06")` (or `fmt.date`): a calendar day, the same in every zone; `plainDate` for today, compare, add                |
| A screen by hand because a block's sentence differs from the spec                                      | The same catalog key under `resources.<key>`: `notFound`, `confirmRemove`, `editConflict.changed` (see `references/i18n-and-formatting.md`) |
| A `ConfirmDialog` by hand to rename Cancel ("Keep order")                                              | The action's `confirm: { title, confirmLabel, cancelLabel }`                                                                                |
| A poll loop reading `Retry-After` by hand                                                              | `useResourceCount(…, { refresh: { interval } })`, a list's `refresh`, or `politeRead` and `politeInterval`                                  |
| Language tables and `lang === "es" ? … : …` in components                                              | `defineLocale` catalogs in `defineLocales`, `LocaleProvider` and `nextLocale`; `useText` and `useFormat`                                    |
| Order lines written with `useFieldArray` because the labels didn't fit                                 | `ResourceLines layout={LinesLayout.groups}` ("Line 1", "Add line"), its `labels`, and `control` for a cell                                  |
| An image `fetch(url, { method: "PUT", body: file })`                                                   | `defineUpload({ transport: { kind: UploadTransportKind.raw, url }, issues })` and `useUpload` or `ResourceUpload labels alt`                |
| A dry run posted by hand because the browser check dropped update rows                                 | `defineImport(resource, { server, localCheck: false })`; the server's per-row `actions` reach each row                                      |
| A hand dialog because a bulk endpoint answers one count                                                | `defineAction({ scope: [ActionScope.bulk], run })` posting the ids once; `confirm.title: msg(…)` gets `{ count }`                           |
| A ticket's messages in a `List` with a hand `RadioGroup` Reply/Note                                    | `defineThread` and `ResourceThread`; the post's `{ message, ticket }` updates the ticket                                                    |
| A repeat select, the 409 dates and a "book free dates" retry by hand                                   | `{ key: "repeat", as: FieldKind.recurrence, series: { start: "date" } }`; `ResourceForm` shows the dates and retries                        |
| `booking.userId === user.id` around a Cancel button                                                    | `definePermissions` rule `(context, row) => row?.userId === context.claims.id`, or the action's `can(row, session)`                         |
| `createSession({ can })` with a hand `canDo(user, action)`                                             | `definePermissions({ roles: (user: User) => user.role })` and `permissions.session({ user, claims: user })`                                 |

## References

| File                                  | Area                                                                                                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `references/react.md`                 | the React app, end to end: definitions, `DataLayer`, the router table, sign-in, the development proxy                                                       |
| `references/backend-contract.md`      | what any backend implements: `app-sdk openapi`, the endpoints, `openApiDocument` in a test                                                                  |
| `references/data-and-services.md`     | resources, services, relations, views, the blocks and the data hooks                                                                                        |
| `references/page-design.md`           | how a list, a record, a form and a dashboard should look, and what to check in a capture before finishing                                                   |
| `references/actions-and-errors.md`    | actions, bulk actions, the error policy, retries, idempotency, edit conflicts                                                                               |
| `references/permissions-and-nav.md`   | sessions, `definePermissions`, Better Auth, routes, `defineNav`, URL state                                                                                  |
| `references/forms-flows-drafts.md`    | forms, wizards, drafts, capabilities and consents                                                                                                           |
| `references/files.md`                 | import, export and upload                                                                                                                                   |
| `references/boards-and-dashboards.md` | a board of cards that saves a move, metrics computed on the server or in the browser, a dashboard of tiles and charts                                       |
| `references/agent-governance.md`      | an agent acting for a person: grants, previews, approvals and the audit log                                                                                 |
| `references/history.md`               | a record's history from the backend's audit: the revision shape, mapping a revision log, a change-log table or a JSON API, the blocks                       |
| `references/async-and-live.md`        | jobs, live data, polling, leases and the shared clock                                                                                                       |
| `references/session-and-app-state.md` | backend-owned sessions, signing out, the idle timeout, settings, appearance, stores, dialogs                                                                |
| `references/i18n-and-formatting.md`   | catalogs, `defineLocales` and the app's language, `msg`, next-intl and i18next, `LocaleProvider`, time zones, `useFormat`                                   |
| `references/nextjs.md`                | the Next.js adapter, App Router: the shared definitions, handlers, the catch-all page, providers, and an external backend with a cookie session, end to end |
| `references/multi-tenancy.md`         | tenants: `defineTenant`, where the tenant lives and how services send it, the switcher, invitations, Next, isolation, agents                                |
| `references/starter-tenants.md`       | adding tenants to `app-next-backend`, which has none: the files to add and change                                                                           |
| `references/testing.md`               | agent permission tests in Vitest and Playwright: `expectAgentAllowed`, `expectAgentRefused`, `expectAgentNeedsApproval`                                     |
