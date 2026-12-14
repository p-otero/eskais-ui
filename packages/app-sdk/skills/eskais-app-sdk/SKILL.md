---
name: eskais-app-sdk
description: Builds screens over data with @eskais/app-sdk and the Eskais UI resource-* and nav-* blocks. You declare resources, actions, navigation and permissions once, and the blocks render the lists, forms, record pages, imports and the app shell. Use when the task is screens over data, even when nobody names App SDK. Examples are an admin panel, a back-office or internal tool, CRUD, list and edit, or a table with filters, search and pagination against an API. It also covers role permissions, CSV/Excel import or export, file uploads, a wizard or multi-step form, a settings page, background jobs, live data, a session idle timeout, sign-in against a backend that owns the session, and the OpenAPI contract the backend implements. Works in any React app (Vite, TanStack Router) and in Next.js. Load it at the first step that touches data, even a small one such as a shell with sign-in. Not for a marketing page or a single widget.
---

# Eskais App SDK

`@eskais/app-sdk` is the application layer over Eskais UI. You declare **what data there is and what can be done with it**, once, and it loads, filters, saves, confirms, undoes, retries, checks permissions and words everything. It's a frontend library: React in the browser, over **any backend** that answers HTTP, with nothing to install on it. Next.js is an optional adapter over the same definitions, which also renders them on the server.

The npm package is headless. The screens are blocks you copy with `shadcn add`: `resource-*` (lists, forms, record pages) and `nav-*` (the shell). Load the `eskais-ui` skill too, for components, tokens and the registry setup.

This file decides the shape of the app. Open one reference for the task in hand ("Where to look"), and **check each signature in `node_modules/@eskais/app-sdk/docs/api.md` before you call it**. That file is about 18,000 lines: list its sections with `rg -n '^#+ '` and read only the one you need. For a first list: "8.1 `defineResource`", "3.1 `restService`" (or "3.2 `springService`"), "15.2 Lists, records and counts" and "17.1 Resource blocks"; in Next.js, "16.2 Pages" too. A block's props are in the file you installed.

## When to use it

Is there a set of records with an id that people list, search, open, create, edit or act on? Then it's a resource: an admin area, a back office, an internal tool, a dashboard over an API. Not for a marketing page, static content or one widget with no data behind it. One lone table or combobox with no app around it can use `server-data` from the `eskais-ui` skill instead; never use both for the same records.

**Decide it in the first step that touches data, even a small one** (a shell with sign-in, one list). If earlier code loads with `fetch` + `useState`, don't extend that pattern: define the resource of the screen you're on and move that screen. It takes one `defineResource`, one `DataLayer` around the page's content and a block; the existing shell, session and routes stay (`references/data-and-services.md`, "Moving fetch + useState onto a resource").

## The model

| You declare                                          | It owns                                                                             | Drawn by                                                                                       |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `defineResource`                                     | one kind of record: schema, service, columns, fields, filters, relations, `summary` | `ResourcePage` (a whole screen), or `ResourceTable`, `ResourceForm`, `ResourceDetail`          |
| `defineAction`, `defineBulkAction`, `defineWorkflow` | what people do beyond create, update and delete, and a status with rules            | row menu, bulk bar, record page, ⌘K, the confirmation, toasts and the agent's tool             |
| `defineNav`                                          | pages, own screens, shortcuts, counts                                               | `NavShell` (sidebar, ⌘K, mobile bar), `NavBreadcrumb`, `NavScreen` (the current path's screen) |
| `definePermissions`                                  | the one `can`, answering `true` or a refusal with its reason                        | every block, route and agent asks it                                                           |
| `defineLocales`                                      | the languages and every word                                                        | every block                                                                                    |
| `DataLayer` (`@eskais/app-sdk/react`)                | the provider above every screen: client, session, router, locale, errors            |                                                                                                |
| `defineApp`                                          | all of the above in one object (`admin/app.ts`)                                     | `app-sdk check` and `app-sdk openapi` read it                                                  |

```ts
// admin/shape.ts
import { defineAction, defineNav, defineResource, ErrorFormat, msg, navItem, restService } from "@eskais/app-sdk"
import { z } from "zod"

const ClaimStatus = { open: "open", approved: "approved" } as const
const claim = z.object({ id: z.number(), number: z.string(), status: z.enum(ClaimStatus) })
type Claim = z.infer<typeof claim>

export const claims = defineResource<Claim>()({
  key: "claims",
  schema: claim,
  service: restService<Claim, number>("/api/claims", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.number,
  columns: [{ key: "number", sortable: true }, { key: "status" }],
  filters: [{ key: "status" }],
})

export const approveClaim = defineAction({
  id: "claims.approve",
  resource: claims,
  request: { path: "{id}/approve" },
  can: (row) => row?.status !== ClaimStatus.approved || { allowed: false, reason: msg("claims.alreadyApproved") },
})

export const nav = defineNav({ items: [navItem(claims)] })
```

`<ResourcePage resource={claims} rowActions={[approveClaim]} />` is then the list, the record's page and its form. Every level is an exit: `ResourcePage`, a single block, only the hooks (`useResourceList`, `useResource`, `useResourceMutations`) under your own markup, or the `ResourceService` contract.

## Order of work

1. **Install** what this step renders, after making the package manager save exact versions (`references/install.md` has both). Sign-in is `nav-sign-in`, the shell `nav-shell`, the first list `resource-page`. In Next.js over a backend you don't write, `npx shadcn@latest add @eskais/app-next-backend` writes the whole wiring, and the first list is one edit in `admin/resources.ts`. An install can take 10 minutes and adds hundreds of files: wait for it, keep them, never kill it, and never replace a failed one with hand-written code.
2. **Declare the backend's contract once**, as options of the service ("A real backend" below).
3. **Define the resource** of the first screen and render it. Sign-in alone isn't the data layer.
4. **Permissions, actions, nav and words** next, then `defineApp`.
5. **Choose columns, fields and the main button** with `references/page-design.md` open.
6. **Check** it all:

| Command (`pnpm exec`, `bunx` the same)   | Finds                                                                                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx app-sdk check`                      | resources and actions no permission covers, refusals with no reason, destructive actions with no confirmation, resources that send no tenant, hand `fetch("/api…")`, missing labels |
| `npx app-sdk i18n check`                 | keys a language lacks or no catalog has, ICU mistakes, keys that repeat a shipped word (`check` runs it too)                                                                        |
| `npx app-sdk openapi --out openapi.json` | writes what the backend must answer, as OpenAPI 3.1                                                                                                                                 |

## Done means

A step over data isn't done, or reported as done, until:

1. **The screen reads and writes through a resource.** A `fetch` + `useState` load or a `<table>` with your own sort and pager is unfinished work, even if it works. A checkbox filter, "12% · Low" in a cell or "Page 2 of 5" are options of the block (`references/data-and-services.md`, "A list as its spec draws it").
2. **Nothing is left for later**: no "migrate in a follow-up", no installed block that nothing renders.
3. **`app-sdk check` and `i18n check` exit with 0**, their warnings read, and lint passes. With the `lint-rules` item, `eskais/data-through-resource` is an error on a hand data layer: fix the code. Only a call that isn't records keeps its `fetch`, with a disable comment saying why. With the mockup CLI, `npx eskais-mockup inspect` prints a `warning` line for each gap.
4. **You looked at each screen** at 1280px and 390px, through "Look at it before you finish" in `references/page-design.md`.

## Rules

1. **Data goes through resources.** They bring the cache, the session's scope, retries, refresh and optimistic changes. No `useEffect` + `fetch`, no `QueryClient` beside the `DataLayer`'s, no server component that fetches rows for a hand table (`resourcePage` and `navPage` do it as the person).
2. **Don't rebuild a block.** Change it through the definition (`columns`, `fields`, `detail`, `screens`), its props, its words in the catalog, or the file you copied. Search first: `npx shadcn@latest search @eskais -q "resource"`.
3. **Permissions deny by default.** With `definePermissions`, a use nothing grants is refused: map each `ResourceAction` and each action's id in `uses`, or give the action `requires: Op.x`. Never `user.role === "admin"` around a button. The client's checks word refusals; **the backend protects the data**, so it checks again.
4. **Refuse with a reason.** `can` returns `true` or `{ allowed: false, reason: msg("…") }`, never a bare `false`. The block turns the control off with the reason as its tooltip, and an agent's step fails with it. Don't hide what can't run now; `visible` is for what doesn't apply.
5. **Destructive actions confirm**: `confirm: { tone: Tone.destructive, … }` on the action, or `useDialogs().confirm` with that tone. Both carry `data-agent-confirm`, so an agent waits for a person.
6. **Tenants are declared, never filtered by hand.** `defineTenant` keys every read, draft and saved view; give each service `tenant`, or name the resource in `defineApp`'s `shared`. The backend checks membership. Leave tenants out unless one person works in several workspaces whose data must stay apart: a team or a role isn't one.
7. **Records that two people edit have a version**: the service's `version` option, or `concurrency` on the resource for a field of the row. A stale save then opens the conflict dialog instead of overwriting.
8. **Writes don't retry unless declared**: `Idempotency.key` for a create that must not run twice, `Idempotency.idempotent` for a safe update.
9. **Every visible string is in the catalog.** Names, fields and enum values live under `resources.<key>`; the rest is `msg("key")`, or `useText()` in your components. Reuse the shipped words (`msg(std.save)`; nothing at all for `name`, `email`, `status`, `createdAt`…). To change a block's sentence, set its key, for the app or under `resources.<key>`. The language is the app's (`defineLocales`): app code never passes a locale.
10. **Constants, not literals**: `ResourceAction.remove`, `ErrorReason.conflict`, and your own enums as `as const` objects, with labels and tones from `defineValues`.
11. **Dates, money and "now" go through `useFormat`, `plainDate` and `useNow`**, never `Intl`, `Date.now()` or `window` in render, so the server and the browser agree.
12. **The context goes last, in one object**: `resource.check(ResourceAction.update, row, { session })`, `action.execute(target, input, { session })`.

## Common mistakes

| Mistake                                                              | Instead                                                                                                  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `defineResource({ … })`                                              | It's curried: `defineResource<Claim>()({ … })`                                                           |
| `toast.success("Saved")` after a call                                | the action's `success: msg("…")`; the blocks toast their own writes                                      |
| `claim.status === "open" && <Button>Approve</Button>`                | `defineWorkflow`, whose refusals say why                                                                 |
| `booking.userId === user.id` around a button                         | a `definePermissions` rule over the row                                                                  |
| A dialog of your own because a block words it differently            | the action's `confirm: { title, confirmLabel, cancelLabel }`, or the block's key in the catalog          |
| Error bodies parsed into field errors, or a failure with no message  | `errorFormat`, with codes worded under `errors.codes`; `errorText` from `useAction`                      |
| `URLSearchParams` for a list's filter, sort and page                 | `defineView` and `defineQueryCodec`                                                                      |
| A `router` in a `defineNav` the server loads                         | none in the manifest; `useRoutedNav(nav)` in the browser                                                 |
| A server page by hand because App SDK "is client-side"               | `navPage` and `resourcePage` fetch on the server as the person, send the HTML, and the blocks hydrate it |
| A step that stops at "needs app-wide integration" or "limited scope" | one resource and one `DataLayer` around this screen                                                      |

## A real backend

Read its contract first: how it pages and sorts, its error bodies, how it checks versions, how sign-in works. Each is one option; never write an `api.ts` that maps them. No backend yet? `memoryService` runs the same screens, and `app-sdk openapi` writes the contract.

| Concern               | Plain REST (`{ message, code }`, pages from 1)                           | Spring Data REST (`Page<T>`, pages from 0) |
| --------------------- | ------------------------------------------------------------------------ | ------------------------------------------ |
| Service, errors       | `restService`, `ErrorFormat.rest`                                        | `springService`, `ErrorFormat.spring`      |
| Query it's sent       | `query: defineQueryCodec({ preset: QueryPreset.rest })`                  | `QueryPreset.spring`                       |
| Versions              | `bodyVersion()` (409 with `current`) or `ifMatchVersion()` (412)         | `ifMatchVersion()`                         |
| Paths off the base    | `paths`                                                                  | `paths: { list: "/api/x/search/filter" }`  |
| Address bar           | the view's `codec`                                                       | the same                                   |
| The session, a cookie | `backendSession`, `NavSignIn`, `NavSignOut`; never a hand cookie forward | the same                                   |

## Where to look

Find the task and open that file under `references/`; the long ones have a heading for each topic (`rg -n '^#'`).

**`install.md`**: adding blocks, exact pins, how long an install takes, when one fails.

**`react.md`**: a Vite or any React app from nothing: providers, `historyRouter`, TanStack or React Router, sign-in, the development proxy. Also a part of a screen that loads beside the first one (`lazy-part`).

**`nextjs.md`**: an App Router app: `navPage`, `resourcePage`, `resourceHandler`, server sessions, and the recipe over a backend with a cookie session. Guards live in the pages, never only in a layout or `proxy.ts`.

**`data-and-services.md`**: records.

- A list with search, filters, saved views: `defineResource`, `defineView` → `ResourcePage`, `ResourceTable`, `ResourceList`
- Figures or a sentence the endpoint answers beside the rows: the resource's `summary`
- A record's page, tabs and related lists, or a page that is its form: `relations`, `detail` → `ResourceDetail`
- Any backend, a read-only one, or none yet: `restService`, `springService`, `readOnlyService`, `memoryService`
- Pick a related record: `belongsTo`, `manyToMany` → `ResourceCombobox`
- Your own list or widget: `useResourceList`, `useResource`, `useResourceCount`, `useResourceMutations`
- An enum's labels and tones: `defineValues` → `ValueBadge`
- Assigned to a person, "Me", "Unassigned": `defineAssignee`
- A backend's own parameter names, sort syntax or page base; a link to a filtered list: `defineQueryCodec`, `view.url(state)`
- A day of bookings by time slot and room → `ResourceSchedule`
- Replies and internal notes: `defineThread` → `ResourceThread`

**`page-design.md`**: which columns, the one main button, figures, phones, and what to check in a capture.

**`forms-flows-drafts.md`**: `ResourceForm` and everything typed.

- An order with its lines: `embeds` → `ResourceLines`
- An action's form, its options, a password → `ActionForm`
- A record that repeats weekly: `FieldKind.recurrence`
- A wizard: `defineFlow` → `ResourceFlow`
- Unsaved changes: `defineDraft`. A feature a record's state gates: `defineCapability`. Versioned terms: `defineConsent` → `ConsentField`

**`actions-and-errors.md`**: anything that does something to records.

- A button that calls one endpoint: the action's `request`, never a `fetch` in `run` → `ResourceActionButton`, `rowActions`, `bulkActions`
- Many rows, with a failure for each: `defineBulkAction`
- Approve, ship, cancel with a reason: `defineWorkflow` → `ResourceStatus`
- How errors read and retry, the server's own message, field errors: `defineErrors`, `useErrorText`
- Edit conflicts → `ResourceConflictDialog` (`ResourceForm` has it), `ResourceConflictAlert`

**`boards-and-dashboards.md`**

- A kanban or a pipeline: `defineBoard` → `ResourceBoard`. What a column asks before a card enters it: `move.into`
- Figures and charts, change over 30 days: `defineMetric`, `defineDashboard` → `ResourceDashboard`

**`permissions-and-nav.md`**

- Roles, ownership, per-record rules, Better Auth, CASL: `definePermissions`, `usePermission`
- Sidebar, breadcrumb, ⌘K over records and commands: `defineNav`, `defineCommand`, `defineSearch` → `NavShell`, `NavCommand`
- **A screen of your own**, for a resource or for none: the manifest's `screens` and `screen`, never a route beside it, which loses the permission check, the title and the prefetch
- A shell of your own; filters or tabs in the URL: `useNav`, `defineUrlState`
- `defineApp`, and how to fix each code `app-sdk check` reports

**`session-and-app-state.md`**: who is signed in, Clerk, Auth0 or a JWT, signing out in every tab, idle timeout (`NavIdleTimeout`), settings (`defineSettings` → `NavSettings`), dark mode, theme and density (`defineAppearance`), confirm and prompt from code (`useDialogs`).

**`i18n-and-formatting.md`**: catalogs, languages, `NavLocale`, words on signed-out pages (`LocaleProvider`), next-intl, i18next, a block's sentence that isn't yours, dates, time zones and money.

**`history.md`**: who changed a record, and what was done to it (approved, rejected, with its step and comment), from the backend's audit: `audit.history` → `ResourceHistory`.

**`async-and-live.md`**: polling a list, a count or **one record** (`useResource(…, { refresh: { interval } })`), or until something is done (`usePollUntil`), never a loop of your own; pushed changes (`defineLive`); long jobs (`defineJob` → `NavJobs`); a server lock (`useLease`); countdowns (`TimeLeft`).

**`files.md`**: CSV and Excel in (`defineImport` → `ResourceImport`) and out (`defineExport`), uploads with progress (`defineUpload` → `ResourceUpload`). Also a dry run on the server, and an image sent as raw bytes.

**`notifications.md`**: an inbox, the bell and its unread badge: `defineNotifications` → `NavNotifications`.

**`multi-tenancy.md`**: workspaces or organizations: `defineTenant` → `NavTenantSwitcher`, `InvitationPanel`. In the Next.js starter, `starter-tenants.md` has the files to change.

**`agent-governance.md`**: an agent acting for a person with fewer permissions (`session.actAs`), what an action would change (`preview`), approvals (`defineApprovals` → `ResourceApprovals`), the audit log (`defineAudit` → `ResourceAuditLog`).

**`testing.md`**: proving what an agent may and may not do, in Vitest and Playwright.

**`backend-contract.md`**: what the backend implements, endpoint by endpoint, and a test that holds it.

**`migrating-0.3.md`**: an app still on 0.2.
