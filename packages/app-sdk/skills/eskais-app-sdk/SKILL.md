---
name: eskais-app-sdk
description: Builds screens over data with @eskais/app-sdk and the Eskais UI resource-* and nav-* blocks. You declare resources, actions, navigation and permissions once, and the blocks render the lists, forms, record pages, imports and the app shell. Use when the task is screens over data, even when nobody names App SDK. Examples are an admin panel, a back-office or internal tool, CRUD, list and edit, or a table with filters, search and pagination against an API. It also covers role permissions, CSV/Excel import or export, file uploads, a wizard or multi-step form, a settings page, background jobs, live data, a session idle timeout, sign-in against a backend that owns the session, and a Next.js App Router dashboard. Not for a marketing page or a single widget.
---

# Eskais App SDK

`@eskais/app-sdk` is the application layer over Eskais UI. You describe **what data there is and what can be done with it**, and the package handles the rest:

- loading, filtering, paging and saving;
- confirming, undoing and retrying;
- permissions, languages and navigation.

The npm package is headless. Copy the screens into the project with `shadcn add`: the `resource-*` blocks (`ResourcePage`, `ResourceTable`, `ResourceForm`…) and the `nav-*` blocks (`NavShell`, `NavScreen`…). Load the `eskais-ui` skill too, for components, tokens and the registry setup.

**Before writing code, read `node_modules/@eskais/app-sdk/docs/api.md` for the areas you touch.** Every export is there with its real signature. This skill says what to reach for; the reference says exactly how to call it.

## When to use it

| Use it                                                                        | Don't                                                |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| Records people list, search, create, edit and delete (customers, orders…)     | A marketing or landing page                          |
| An admin area, back office, internal tool or dashboard over an API            | One widget with no data behind it (a pricing toggle) |
| Per-role or per-record permissions, with reasons                              | A page that only shows static content                |
| Imports, exports, uploads, wizards, settings, jobs, live updates, idle logout | A one-off fetch whose data no screen lists or edits  |

When in doubt, check whether there is a set of records with an id that people act on. If there is, it's a resource.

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

The `@eskais` registry must be in `components.json`. The `eskais-ui` skill's "Install" section says how.

```bash
npm install @eskais/app-sdk @tanstack/react-query zod
npx shadcn@latest add @eskais/theme @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb @eskais/nav-screen
```

The blocks pin the `@eskais/app-sdk` version they were built with, and adding any of them also installs this skill. Add more blocks as needed: `resource-actions`, `resource-import`, `resource-flow`, `resource-upload`, `nav-jobs`, `nav-idle-timeout`, `nav-settings` and `resource-routes` (TanStack Router).

### Next.js App Router

You need:

- one shared `admin/` folder of definitions (resources, nav, permissions), loaded by the server and the browser;
- one route handler per resource;
- one catch-all page;
- a client `providers.tsx` with `useNextRouter`.

`references/nextjs.md` has every file.

### TanStack Router

Give the manifest the router and the route builder from `resource-routes`:

- `defineNav({ router: tanstackRouter(() => router), routes: tanstackRoutes({ parent: () => rootRoute }), items })`;
- then `rootRoute.addChildren([...nav.routes()])`.

For file routes, `npx app-sdk routes --from @/admin/resources --resource customers --resource orders` writes them.

### A plain SPA (Vite)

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
  messages: { resources: { customers: { one: "Customer", other: "Customers" } } },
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

## Decide

| Need                                                                | Define or hook                                                        | Block that renders it                                  | Read                                  |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------- |
| A list with search, filters, sort, paging, saved views              | `defineResource`, `defineView`                                        | `ResourcePage`, `ResourceTable`, `ResourceList`        | `references/data-and-services.md`     |
| Create or edit a record                                             | `defineResource` fields                                               | `ResourceForm` (inline, dialog, drawer, page)          | `references/data-and-services.md`     |
| An order with its lines, nested create bodies                       | `embeds`, a field's `total`, `restService<T, Id, F, Input>`           | `ResourceLines` (inside `ResourceForm`)                | `references/forms-flows-drafts.md`    |
| A record's page with tabs and related lists                         | `relations`, `detail`                                                 | `ResourceDetail`                                       | `references/data-and-services.md`     |
| Pick a related record                                               | `belongsTo`, `manyToMany`                                             | `ResourceCombobox`                                     | `references/data-and-services.md`     |
| A REST, Spring or custom backend                                    | `restService`, `springService`, `readOnlyService`, `ResourceService`  |                                                        | `references/data-and-services.md`     |
| A URL or backend query with its own names, sort syntax or page base | `defineQueryCodec`, `flagParam`, `QueryPreset`                        |                                                        | `references/data-and-services.md`     |
| Your own list or widget over a resource                             | `useResourceList`, `useResource`, `useResourceMutations`              |                                                        | `references/data-and-services.md`     |
| A button that does something to records                             | `defineAction`, `useAction`                                           | `ResourceActionButton`, `rowActions`, `bulkActions`    | `references/actions-and-errors.md`    |
| Many rows at once, with per-row failures                            | `defineBulkAction`, `useBulkAction`                                   | `ResourceTable` selection bar                          | `references/actions-and-errors.md`    |
| How errors read, show and retry                                     | `defineErrors`, `useErrorText`                                        | toasts, inline errors                                  | `references/actions-and-errors.md`    |
| Edit conflicts                                                      | `concurrency`, `isEditConflict`                                       | `ResourceConflictDialog` (inside `ResourceForm`)       | `references/actions-and-errors.md`    |
| Roles and per-record rules                                          | `definePermissions`, `usePermission`, `betterAuthSession`             | every block turns controls off with the reason         | `references/permissions-and-nav.md`   |
| Sidebar, breadcrumb, ⌘K, shortcuts                                  | `defineNav`, `navItem`, `count`, `defineShortcuts`                    | `NavShell`, `NavBreadcrumb`, `NavCommand`, `NavScreen` | `references/permissions-and-nav.md`   |
| Typed filters or tabs in the URL                                    | `defineUrlState`, `useUrlState`                                       |                                                        | `references/permissions-and-nav.md`   |
| A multi-step form or wizard                                         | `defineFlow`, `useFlow`                                               | `ResourceFlow`                                         | `references/forms-flows-drafts.md`    |
| Keep unsaved changes, warn before leaving                           | `defineDraft`, `useDraft`                                             | `ResourceForm draft`                                   | `references/forms-flows-drafts.md`    |
| A feature gated by a record's state                                 | `defineCapability`, `useCapability`                                   | actions turn off with the reason                       | `references/forms-flows-drafts.md`    |
| Accept terms, versioned                                             | `defineConsent`, `withConsents`                                       | `ConsentField`                                         | `references/forms-flows-drafts.md`    |
| Import CSV or Excel                                                 | `defineImport`                                                        | `ResourceImport`, `ResourcePage importer`              | `references/files.md`                 |
| Export CSV or Excel                                                 | `exportCsv`, `exportXlsx`                                             | `ResourcePage exporter`                                | `references/files.md`                 |
| Upload files with progress                                          | `defineUpload`, `useUpload`                                           | `ResourceUpload`, a field's `upload`                   | `references/files.md`                 |
| A long server job (export, recompute)                               | `defineJob`, `useJob`, `useJobs`                                      | `NavJobs`                                              | `references/async-and-live.md`        |
| Pushed changes (SSE, WebSocket, Firestore)                          | `defineLive`, `useLive`                                               | lists and records follow                               | `references/async-and-live.md`        |
| Poll until done, a server lock, a countdown                         | `usePollUntil`, `useLease`, `useNow`, `useCooldown`                   |                                                        | `references/async-and-live.md`        |
| Who is signed in, sign out, idle timeout                            | `createSession`, `endSession`, `useIdleTimeout`                       | `NavIdleTimeout`                                       | `references/session-and-app-state.md` |
| Sign-in when the backend owns the session (a cookie)                | `backendSession`, `createBackend`, `nextSessionGuard`                 | `NavSignIn`, `NavSignOut`                              | `references/nextjs.md`                |
| User or app settings                                                | `defineSettings`, `useSettings`                                       | `NavSettings`                                          | `references/session-and-app-state.md` |
| Confirm, alert or prompt from code                                  | `useDialogs`                                                          | `NavDialogs` (inside `NavShell`)                       | `references/session-and-app-state.md` |
| Texts, languages, dates and money                                   | `defineLocale`, `msg`, `useFormat`, `fromNextIntl`                    |                                                        | `references/i18n-and-formatting.md`   |
| Words and formats without a `DataLayer`                             | `LocaleProvider`, `useText`, `nextLocale`                             |                                                        | `references/i18n-and-formatting.md`   |
| Next.js pages, handlers, server sessions                            | `navPage`, `resourcePage`, `resourceHandler`, `nextPermissionSession` |                                                        | `references/nextjs.md`                |

## Rules

1. **No hand-rolled data plumbing when a resource fits.** Don't write `useEffect` + `fetch` + `useState` for loading, error and data. Declare a resource and use a block, `useResourceList`, `useResource` or `useResourceMutations`. They bring the cache, the session scope, retries, refresh and optimistic changes.
2. **Don't rebuild a block that exists.** There are blocks for:
   - tables, forms, record pages and pickers;
   - import, upload, wizards and conflict dialogs;
   - the shell, breadcrumb, palette, jobs, the idle warning and settings.
     Customise them through the definition (`columns`, `fields`, `detail`, `routes`), the block's props, or by editing the copied file. Search first: `npx shadcn@latest search @eskais -q "resource"`.
3. **Every user-visible string goes through the catalog.** Resource names, fields and enum values live under `resources.<key>` in your `defineLocale` messages. Everything else (labels, confirmations, toasts, refusal reasons, nav groups) is `msg("key")`. Never hardcode a sentence in a definition. `DataLayer` throws without a `locale` (or a `LocaleProvider` above it).
4. **Actions refuse with reasons.** `can` returns `true` or `{ allowed: false, reason: msg("…") }`, never a bare `false`. The reason shows in the disabled button's tooltip and fails an agent's step. Don't hide a control to forbid it; let the block turn it off.
5. **Permissions are deny by default.** With `definePermissions`, a use no rule grants is refused. Map every `ResourceAction` you use in `uses`. A custom action needs `requires: Op.x`, or its id granted. Check on the server too: `resourceHandler` asks the resource's `can` with the request's session.
6. **No loose semantic literals.** Compare with the constants (`ResourceAction.remove`, `ErrorReason.conflict`, `ActionTargetKind.row`), and declare your own enums as `as const` objects (`OrderStatus.paid`).
7. **Destructive actions confirm.** Use `confirm: { tone: Tone.destructive, … }` on the action, or `destructive: true` on `useDialogs().confirm`. Both carry `data-agent-confirm`.
8. **Writes don't retry unless declared.** Use `idempotency: { create: Idempotency.key }` for a create that must not run twice, and `Idempotency.idempotent` for a safe update.
9. **Check the signature.** UI SDK and App SDK move fast. Before using any export, read its block in `node_modules/@eskais/app-sdk/docs/api.md`, and read the block file you installed (`src/components/ui/resource-page.tsx`) for its props.

## Common mistakes

| Mistake                                                                 | Instead                                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A table component with its own fetch, loading flag and pagination state | `ResourceTable resource={x}`, or `useResourceList(x, { view })`                                         |
| `if (user.role === "admin")` around buttons                             | `definePermissions` + `usePermission(op, { resource })`, or let blocks ask `can`                        |
| `toast.success("Saved")` after a call                                   | `defineAction({ success: msg("…") })`; `useResourceMutations` and the blocks toast per the error policy |
| `can: () => false`                                                      | `can: () => ({ allowed: false, reason: msg("orders.onlyPending") })`                                    |
| `status === "paid"`                                                     | `const OrderStatus = { paid: "paid", … } as const` and `status === OrderStatus.paid`                    |
| `"Customers"` in a column or nav label                                  | `resources.customers.other` in the catalog; `navItem(customers)` names itself                           |
| `defineResource({ … })`                                                 | It's curried: `defineResource<Customer>()({ … })`                                                       |
| A `router` in a `defineNav` that Next.js loads on the server            | No router in the manifest; `useRoutedNav(nav)` in the browser                                           |
| `useNextRouter` under a `<Suspense>` above the page                     | Render it in the dynamic layout; a stream that starts early turns `notFound()` into a 200               |
| Reading `window`, `Date.now()` or `localStorage` during render          | `useNow`, `useFormat().relative`, preference stores; they agree between server and browser              |
| A hand-made confirm `Dialog` before a delete                            | `confirm` on the action, or `useDialogs().confirm({ destructive: true })`                               |
| A new `QueryClient` beside a `ServerDataTable`                          | `DataLayer client={createDataClient()}`, so the blocks and hooks share one cache                        |
| Dropping the reason when a write fails                                  | `useAction(...).errorText`, `useErrorText()`, or `useActionDialog`, which keeps it in the dialog        |

## References

| File                                  | Area                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| `references/data-and-services.md`     | resources, services, relations, views, the blocks and the data hooks             |
| `references/actions-and-errors.md`    | actions, bulk actions, the error policy, retries, idempotency, edit conflicts    |
| `references/permissions-and-nav.md`   | sessions, `definePermissions`, Better Auth, routes, `defineNav`, URL state       |
| `references/forms-flows-drafts.md`    | forms, wizards, drafts, capabilities and consents                                |
| `references/files.md`                 | import, export and upload                                                        |
| `references/async-and-live.md`        | jobs, live data, polling, leases and the shared clock                            |
| `references/session-and-app-state.md` | backend-owned sessions, signing out, the idle timeout, settings, stores, dialogs |
| `references/i18n-and-formatting.md`   | catalogs, `msg`, next-intl and i18next, time zones and `useFormat`               |
| `references/nextjs.md`                | App Router: the shared definitions, handlers, the catch-all page, providers      |
