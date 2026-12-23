---
name: eskais-app-sdk
description: Builds screens over data with @eskais/app-sdk and the Eskais UI resource-* and nav-* blocks. You declare resources, actions, navigation and permissions once, and the blocks render the lists, forms, record pages, imports and the app shell. Use when the task is screens over data, even when nobody names App SDK. Examples are an admin panel, a back-office or internal tool, CRUD, list and edit, or a table with filters, search and pagination against an API. It also covers role permissions, CSV/Excel import or export, file uploads, a wizard or multi-step form, a settings page, background jobs, live data, a session idle timeout, sign-in against a backend that owns the session, and the OpenAPI contract the backend implements. Works in any React app (Vite, TanStack Router) and in Next.js. Load it at the first step that touches data, even a small one such as a shell with sign-in. Not for a marketing page or a single widget.
---

# Eskais App SDK

`@eskais/app-sdk` is the application layer over Eskais UI. You declare **what data there is and what can be done with it**, once, and it loads, filters, saves, confirms, undoes, retries, checks permissions and words everything. It's a frontend library: React in the browser, over **any backend** that answers HTTP, with nothing to install on it. Next.js is an optional adapter over the same definitions, which also renders them on the server.

The npm package is headless. The screens are blocks you copy with `shadcn add`: `resource-*` (lists, forms, record pages) and `nav-*` (the shell). Load the `eskais-ui` skill too, for components, tokens and the registry setup.

This file decides the shape of the app. Open one reference for the task in hand ("Where to look"), and **check each signature in `node_modules/@eskais/app-sdk/docs/api.md` before you call it**. That file is over 20,000 lines: list its sections with `rg -n '^#+ '` and read only the one you need. For a first list: "8.1 `defineResource`", "3.1 `restService`" (or "3.2 `springService`"), "15.2 Lists, records and counts", "9.1 `defineAction`", "9.3 Running actions from React" and "17.1 Resource blocks"; in Next.js, "16.2 Pages" too. A block's props are in the file you installed.

## When to use it

Is there a set of records with an id that people list, search, open, create, edit or act on? Then it's a resource: an admin area, a back office, an internal tool, a dashboard over an API. Not for a marketing page, static content or one widget with no data behind it. One lone table or combobox with no app around it can use `server-data` from the `eskais-ui` skill instead; never use both for the same records.

**Decide it in the first step that touches data, even a small one** (a shell with sign-in, one list). If earlier code loads with `fetch` + `useState`, don't extend that pattern: define the resource of the screen you're on and move that screen. It takes one `defineResource`, one `DataLayer` around the page's content and a block; the existing shell, session and routes stay (`references/data-and-services.md`, "Moving fetch + useState onto a resource"). For a whole app, `npx app-sdk adopt` lists what to move and what each step costs (`references/adopting.md`).

## The model

| You declare                                          | It owns                                                                                                    | Drawn by                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `defineResource`                                     | one kind of record: its service and its fields, which say the list, the form, the filters and the types    | `ResourcePage` (a whole screen), or `ResourceTable`, `ResourceForm`, `ResourceDetail`          |
| `defineAction`, `defineBulkAction`, `defineWorkflow` | what people do beyond create, update and delete, and a status with rules                                   | row menu, bulk bar, record page, ⌘K, the confirmation, toasts and the agent's tool             |
| `defineNav`                                          | pages, own screens, shortcuts, counts                                                                      | `NavShell` (sidebar, ⌘K, mobile bar), `NavBreadcrumb`, `NavScreen` (the current path's screen) |
| `can` on each piece, `permissions`, `me`             | who may: the names `GET /me` sends (`has`), the backend's answer on the row (`row.can`), or `Hidden`       | every block, route and agent asks it, and gets a `Decision` with its reason                    |
| `defineLocale`                                       | one language and its words                                                                                 | every block                                                                                    |
| `DataLayer` (`@eskais/app-sdk/react`)                | the provider above every screen: the app, the signed-in user, client, router, errors                       |                                                                                                |
| `defineApp`                                          | all of the above in one object (`admin/app.ts`): `permissions`, `me`, languages (the default first), audit | the `DataLayer`, `app-sdk check` and `app-sdk openapi` read it                                 |

```ts
// admin/shape.ts
import {
  data,
  defineAction,
  defineApp,
  defineNav,
  defineResource,
  defineValues,
  ErrorFormat,
  MoneyUnits,
  navItem,
  restService,
  type Row,
} from "@eskais/app-sdk"
import { z } from "zod/mini"

import { choice, date, money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const claimStatus = defineValues({
  open: { label: "Open", tone: Tone.info },
  approved: { label: "Approved", tone: Tone.success },
})

// Spec: the backend's answer on each row, `{ allowed, reason }` per action, as `GET /api/claims` sends it.
const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

export const claims = defineResource("claims", {
  one: "Claim",
  other: "Claims",
  service: restService("/api/claims", { errorFormat: ErrorFormat.rest }),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true }),
    amount: money({ label: "Amount", required: true, min: 1 }),
    happenedOn: date({ label: "Date", required: true }),
    status: choice(claimStatus, { label: "Status", readOnly: true, filter: true }),
    can: data(z.optional(z.object({ approve: capability }))),
  },
})
export type Claim = Row<typeof claims>

export const approveClaim = defineAction(claims, {
  id: "claims.approve",
  label: "Approve",
  request: { path: "{id}/approve" },
  can: ({ row }) => row?.can?.approve,
  success: "Claim approved.",
})

export const nav = defineNav({ items: [navItem(claims)] })

export const app = defineApp({
  resources: [claims],
  actions: [approveClaim],
  money: { currency: "EUR", units: MoneyUnits.minor }, // the backend sends cents
})
```

`<ResourcePage resource={claims} rowActions={[approveClaim]} />` is then the list, the record's page and its form. There is no schema, no list of columns and no catalog beside it: a field says its type, its label and where it shows. A screen shows what you declared and nothing more, so an export, a columns menu, saved views and actions in the row menus each wait for their prop (`references/data-and-services.md`, "Screens"). Every level is an exit: `ResourcePage`, a single block, only the hooks (`useResourceList`, `useResource`, `useResourceMutations`) under your own markup, or the `ResourceService` contract.

Import each name from the entry that exports it. `@eskais/app-sdk` and `@eskais/app-sdk/react` hold resources, actions, views, navigation, the app, sessions and languages. Each feature area has its own entry, with a `/react` for its hooks: `/files` (upload, import, export), `/live` (jobs, live data, notifications, polling), `/history` (history, audit), `/features` (workflows, boards, dashboards, flows, drafts, consent, threads, the palette), `/settings` (settings, preference stores, tenants, with the appearance hooks in `/settings/react`) and `/auth` (the backend client, query codecs, Better Auth, the idle timeout). `/appearance` holds `defineAppearance` and its choices, `/i18n` the next-intl, i18next and FormatJS adapters, and `/spring` the Spring Data service. So `defineWorkflow` comes from `@eskais/app-sdk/features` and `useWorkflow` from `@eskais/app-sdk/features/react`. Never import from `@eskais/app-sdk/blocks`: it's the plumbing the registry blocks share, with no stability guarantee across minors.

## Order of work

1. **Install** what this step renders, after making the package manager save exact versions (`references/install.md` has both). Sign-in is `nav-sign-in`, the shell `nav-shell`, the first list `resource-page`. In Next.js over a backend you don't write, `npx shadcn@4.23.0 add @eskais/app-next-backend` writes the whole wiring, and the first list is one edit in `admin/resources.ts`. An install can take 10 minutes and adds hundreds of files: wait for it, keep them, never kill it, and never replace a failed one with hand-written code.
2. **Declare the backend's contract once**, as options of the service ("A real backend" below).
3. **Define the resource** of the first screen from its fields (`references/fields.md`), say in `defineApp` how the backend sends money, and render it. Sign-in alone isn't the data layer.
4. **Type-check** after each definition: a misspelt field, a filter that isn't one or a missing label stops there (`references/mistakes.md` has each message and its fix).
5. **Permissions, actions, nav** next.
6. **Choose what the list, the form and the page show** with `references/page-design.md` open.
7. **Another language**, if the app has one: `translate` (`references/i18n-and-formatting.md`).
8. **Check** it all:

| Command (`pnpm exec`, `bunx` the same)   | Finds                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx app-sdk check`                      | destructive actions with no confirmation, actions whose request can't be built, resources that send no tenant, hand `fetch("/api…")`, missing labels |
| `npx app-sdk i18n check`                 | keys a language lacks or no catalog has, ICU mistakes, keys that repeat a shipped word (`check` runs it too)                                         |
| `npx app-sdk openapi --out openapi.json` | writes what the backend must answer, as OpenAPI 3.1                                                                                                  |

## Done means

A step over data isn't done, or reported as done, until:

1. **The screen reads and writes through a resource.** A `fetch` + `useState` load or a `<table>` with your own sort and pager is unfinished work, even if it works. A checkbox filter, "12% · Low" in a cell or "Page 2 of 5" are options of the block (`references/data-and-services.md`, "A list as its spec draws it").
2. **Nothing is left for later**: no "migrate in a follow-up", no installed block that nothing renders.
3. **`app-sdk check` and `i18n check` exit with 0**, their warnings read, and lint passes. With the `lint-rules` item, `eskais/data-through-resource` is an error on a hand data layer: fix the code. Only a call that isn't records keeps its `fetch`, with a disable comment saying why. A fetch function that an action runs or a `defineQuery` reads (stages 0 and 1 of `references/adopting.md`) isn't reported by `app-sdk check`; the lint rule reads one file at a time, so there it takes the comment naming the action (`-- runs as tickets.close`). A list the app still reads on its own until its screen moves takes the comment, `-- stage 1: moves with the tickets screen`. With the mockup CLI, `npx eskais-mockup inspect` prints a `warning` line for each gap.
4. **You looked at each screen** at 1280px and 390px, through "Look at it before you finish" in `references/page-design.md`.

## Rules

1. **Data goes through resources.** They bring the cache, the session's scope, retries, refresh and optimistic changes. No `useEffect` + `fetch`, no `QueryClient` beside the `DataLayer`'s, no server component that fetches rows for a hand table (`resourcePage` and `navPage` do it as the person).
2. **Don't rebuild a block.** Change it through the definition (`fields`, `detail`, `screens`), its props, its words, or the file you copied. Search first: `npx shadcn@4.23.0 search @eskais -q "resource"`.
3. **The backend decides; `can` reads it.** `GET /me` sends the person's permission names and `can: ({ has }) => has(Permission.x)` asks them; a decision about one record comes on the row, `can: ({ row }) => row?.can?.refund`. Declare the names as an `as const` object in `defineApp({ permissions })` and register them, so a misspelt name doesn't compile. Never `user.role === "admin"` around a button. The client's checks word refusals; **the backend protects the data**, so it checks again, and a 403 or a 202 (an approval pending) comes back as the run's result.
4. **Refuse with a reason.** Where you know why, `can` returns `{ allowed: false, reason: "Already paid." }`; a bare `false` gets the catalog's "not allowed" sentence. The block turns the control off with the reason as its tooltip, and an agent's step fails with it. Don't hide what can't run now; `Hidden` is for what the person shouldn't see at all.
5. **Destructive actions confirm**: `confirm: { tone: Tone.destructive, … }` on the action, or `useDialogs().confirm` with that tone. Both carry `data-agent-confirm`, so an agent waits for a person. `agent: AgentPolicy.ask` makes only the agent ask (no dialog on a press), and `agent: AgentPolicy.never` keeps it from agents.
6. **Tenants are declared, never filtered by hand.** `defineTenant` keys every read, draft and saved view; give each service `tenant`, or name the resource in `defineApp`'s `shared`. The backend checks membership. Leave tenants out unless one person works in several workspaces whose data must stay apart: a team or a role isn't one.
7. **Records that two people edit have a version**: the service's `version` option, or `concurrency` on the resource for a field of the row. A stale save then opens the conflict dialog instead of overwriting.
8. **Writes don't retry unless declared**: `Idempotency.key` for a create that must not run twice, `Idempotency.idempotent` for a safe update.
9. **A word goes where its thing is declared, once.** A resource's names, a field's `label`, an action's `label` and a value's text are strings in the definition. A sentence with values, or one a screen of yours shows, comes from `defineWords`, read with `useText()`. The app's other languages are `translate(claims, "es", { … })`, and a label left out doesn't compile. To change a sentence of a block, set its key in the locale's `messages`. App code never passes a locale.
10. **Constants, not literals**: `ResourceAction.remove`, `ErrorReason.conflict`, and your own values from `defineValues`: `claimStatus.values.open`, never `"open"`.
11. **Dates, money and "now" go through `useFormat`, `plainDate` and `useNow`**, never `Intl`, `Date.now()` or `window` in render, so the server and the browser agree.
12. **The context goes last, in one object**: `resource.check(ResourceAction.update, row, { session })`, `app.as(user).run(action, { on, input })`.
13. **Fields come from the backend, never a guess.** Read its code, its OpenAPI document or the project's API types, or ask. The row's type is `Row<typeof claims>`: don't write it again beside the resource. When the project generates its types, `defineResource<Claim>()("claims", { … })` checks the fields against them. An answer somebody reads is `request: { path, returns }`, which types it and checks it when it runs.

## Common mistakes

| Mistake                                                              | Instead                                                                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A Zod schema, `columns` and a form's `fields` for the same record    | one `fields`, with functions from `@/components/ui/fields`; `Row<typeof claims>` is its type                |
| `text` or `money` imported from `@eskais/app-sdk`                    | from `@/components/ui/fields`: those bring the cell, the control and the filter                             |
| `row.amount / 100` anywhere                                          | `money` on the field and `units` in `defineApp`; the code keeps cents, people see euros                     |
| Looking for the prop that hides Export or the columns menu           | there is none: neither shows until `exporter` or `columnMenu` asks for it                                   |
| `toast.success("Saved")` after a call                                | the action's `success: "…"`; the blocks toast their own writes                                              |
| `claim.status === "open" && <Button>Approve</Button>`                | `defineWorkflow`, whose refusals say why                                                                    |
| `booking.userId === user.id` around a button                         | the resource's `can: { update: ({ row, user }) => … }`, or the row's `can` from the backend                 |
| A dialog of your own because a block words it differently            | the action's `confirm: { title, confirmLabel, cancelLabel }`, or the block's key in the locale's `messages` |
| Error bodies parsed into field errors, or a failure with no message  | `errorFormat`, with codes worded in the action's `error`; `errorText` from `useAction`                      |
| `URLSearchParams` for a list's filter, sort and page                 | `defineView` and `defineQueryCodec`                                                                         |
| A `router` in a `defineNav` the server loads                         | none in the manifest; `useRoutedNav(nav)` in the browser                                                    |
| A server page by hand because App SDK "is client-side"               | `navPage` and `resourcePage` fetch on the server as the person, send the HTML, and the blocks hydrate it    |
| A step that stops at "needs app-wide integration" or "limited scope" | one resource and one `DataLayer` around this screen                                                         |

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

**`fields.md`**: a resource and its fields, from the first one to related records. Every field function with its options, what each needs to show, rules over several fields, a type you already have, a cell or a control of your own. Read it before writing a `defineResource`.

**`mistakes.md`**: a type error over a resource, an action or a translation: each message, what caused it and what to write.

**`install.md`**: adding blocks, exact pins, how long an install takes, when one fails.

**`adopting.md`**: an app that already works on `fetch` + `useState`, TanStack Query or a backend that isn't REST: `npx app-sdk adopt` says what to replace and what each step costs, what pays off, and moving its tests to `createAppTest`.

**`react.md`**: a Vite or any React app from nothing: providers, `historyRouter`, TanStack or React Router, sign-in, the development proxy. Also a part of a screen that loads beside the first one (`lazy-part`).

**`nextjs.md`**: an App Router app: `navPage`, `resourcePage`, `resourceHandler`, server sessions, and the recipe over a backend with a cookie session. Guards live in the pages, never only in a layout or `proxy.ts`.

**`data-and-services.md`**: records.

- A list with search, filters, saved views: `defineResource`, `defineView` → `ResourcePage`, `ResourceTable`, `ResourceList`
- What a screen shows only when asked: export, columns menu, saved views, row and bulk actions ("Screens")
- Figures or a sentence the endpoint answers beside the rows: the resource's `summary`
- A record's page, tabs and related lists, or a page that is its form: `related`, `detail` → `ResourceDetail`
- Any backend, a read-only one, or none yet: `restService`, `springService`, `readOnlyService`, `memoryService`
- Pick a related record: `relation` → `ResourceCombobox`
- Your own list or widget: `useResourceList`, `useResource`, `useResourceCount`, `useResourceMutations`
- An enum's labels and tones: `defineValues` → `ValueBadge`
- Assigned to a person, "Me", "Unassigned": `defineAssignee`
- A backend's own parameter names, sort syntax or page base; a link to a filtered list: `defineQueryCodec`, `view.url(state)`
- A day of bookings by time slot and room → `ResourceSchedule`
- Records with a start and an end across days and weeks (meetings, shifts) → `ResourceCalendar`
- Replies and internal notes: `defineThread` → `ResourceThread`

**`page-design.md`**: which columns, the one main button, figures, phones, and what to check in a capture.

**`forms-flows-drafts.md`**: `ResourceForm` and everything typed.

- An order with its lines: the `lines` field → `ResourceLines`
- An action's form, its options, a password → `ActionForm`
- A record that repeats weekly: the `recurrence` field
- A wizard: `defineFlow` → `ResourceFlow`
- Unsaved changes: `defineDraft`. A feature a record's state gates: the action's `can`. Versioned terms: `defineConsent` → `ConsentField`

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

- Who may: permission names from `GET /me` (`defineApp`'s `permissions` and `me`, `has`), a row's `can` from the backend, `Hidden`, a 202 as `pending`, Better Auth: each piece's `can`, `app.as(user).check`, `usePermission`
- Sidebar, breadcrumb, ⌘K over records and commands: `defineNav`, `defineCommand`, `defineSearch` → `NavShell`, `NavCommand`
- **A screen of your own**, for a resource or for none: the manifest's `screens` and `screen`, never a route beside it, which loses the permission check, the title and the prefetch
- A shell of your own; filters or tabs in the URL: `useNav`, `defineUrlState`
- `defineApp`, and how to fix each code `app-sdk check` reports

**`session-and-app-state.md`**: who is signed in, Clerk, Auth0 or a JWT, signing out in every tab, idle timeout (`NavIdleTimeout`), settings (`defineSettings` → `NavSettings`), dark mode, theme and density (`defineAppearance`, its pre-paint `script()`, the light `@eskais/app-sdk/appearance` entry, the `nav-appearance-menu` block), confirm and prompt from code (`useDialogs`).

**`i18n-and-formatting.md`**: the app's sentences (`defineWords`), other languages (`translate`), `NavLocale`, words on signed-out pages (`LocaleProvider`), next-intl, i18next, a block's sentence that isn't yours, dates, time zones and money.

**`history.md`**: who changed a record, and what was done to it (approved, rejected, with its step and comment), from the backend's audit: `audit.history` → `ResourceHistory`.

**`async-and-live.md`**: polling a list, a count or **one record** (`useResource(…, { refresh: { interval } })`), or until something is done (`usePollUntil`), never a loop of your own; pushed changes (`defineLive`); long jobs (`defineJob` → `NavJobs`); a server lock (`useLease`); countdowns (`TimeLeft`).

**`files.md`**: CSV and Excel in (`defineImport` → `ResourceImport`) and out (`defineExport`), uploads with progress (`defineUpload` → `ResourceUpload`). Also a dry run on the server, and an image sent as raw bytes.

**`notifications.md`**: an inbox, the bell and its unread badge: `defineNotifications` → `NavNotifications`.

**`multi-tenancy.md`**: workspaces or organizations: `defineTenant` → `NavTenantSwitcher`, `InvitationPanel`. In the Next.js starter, `starter-tenants.md` has the files to change.

**`agent-governance.md`**: an agent acting for a person with fewer permissions (`app.as(user, { agent })`), a call the backend holds for approval (a 202 → `pending`), the audit log (`defineAudit` → `ResourceAuditLog`).

**`testing.md`**: proving what an agent may and may not do, in Vitest, and the browser runner (`createE2E`, `visualMatrix`).

**`backend-contract.md`**: what the backend implements, endpoint by endpoint, and a test that holds it.

**`migrating-0.3.md`**: an app still on 0.2.

**`migrating-0.5.md`**: an app on 0.3 or 0.4 (App SDK before 0.12).

**`migrating-0.13.md`**: an app on App SDK 0.12: `npx app-sdk migrate`, resources to their fields, and every rename it makes.
