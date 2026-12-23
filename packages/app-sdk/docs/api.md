# App SDK API reference

`@eskais/app-sdk` is a declarative application layer over Eskais UI. You describe what data the app has and what can be done with it (resources, actions, views, navigation, permissions), and the package gives you the behaviour every back office ends up writing by hand: loading, filtering, saving, confirming, undoing, retrying, languages and navigation. The screens that draw it are registry blocks (`ResourcePage`, `NavShell` and the rest), copied into the app with `shadcn add`.

It is a frontend library. The core has no framework in it, `/react` binds it to React, and it works over any backend that answers HTTP: [`app-sdk openapi`](#38-the-backend-contract-app-sdk-openapi) writes what that backend implements. Next.js is an optional adapter ([16](#16-nextjs)).

| Entry                            | What it holds                                                                                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`                | The headless core: resources, actions, views, navigation, contracts, services, errors, sessions, permissions, languages and formatting.                         |
| `@eskais/app-sdk/react`          | `DataLayer` and the hooks, on TanStack Query.                                                                                                                   |
| `@eskais/app-sdk/files`          | Uploads, imports, exports and file transports. `/files/react` holds its hooks.                                                                                  |
| `@eskais/app-sdk/live`           | Jobs, leases, live data, notifications and polling. `/live/react` holds its hooks.                                                                              |
| `@eskais/app-sdk/history`        | Record history and audit. `/history/react` holds its hooks.                                                                                                     |
| `@eskais/app-sdk/features`       | Dashboards and metrics, boards, flows, workflows, consent, threads, assignees, drafts, recurrence, the palette and commands. `/features/react` holds its hooks. |
| `@eskais/app-sdk/settings`       | Appearance, settings, preferences and tenants. `/settings/react` holds its hooks.                                                                               |
| `@eskais/app-sdk/auth`           | The backend client, query codecs, Better Auth, the idle timeout and the shared session end. `/auth/react` holds its hooks.                                      |
| `@eskais/app-sdk/openapi`        | `openApiDocument`: the contract the backend implements, from the app's definitions.                                                                             |
| `@eskais/app-sdk/testing`        | Test helpers: what an agent may and may not do in your app, with Vitest or Playwright.                                                                          |
| `@eskais/app-sdk/vite`           | `firstScreenChunk`: a Vite plugin that ships what every page load downloads in one chunk.                                                                       |
| `@eskais/app-sdk/locales/*.json` | The English, Spanish, French, German and Portuguese message catalogs.                                                                                           |
| `@eskais/app-sdk/next`           | Next.js App Router, client side: the router adapter and screen hydration.                                                                                       |
| `@eskais/app-sdk/next/server`    | Next.js App Router, server side: pages, metadata, sessions, prefetching, settings and route handlers.                                                           |
| `@eskais/app-sdk/blocks`         | For Eskais UI's registry blocks: the plumbing they share, with `/blocks/react`. No stability guarantee across minors; an app never imports from it.             |

Each section explains one area with samples, then lists its exports in a reference block. The reference blocks are generated from the type declarations of each entry: every exported function, constant and type appears in one of them with its real signature. `test/api-doc.test.ts` fails when they drift from the code; `node test/api-doc.ts --write` (from `packages/app-sdk`) updates them.

## API conventions

Every `define…` and `create…` result, and every hook, takes its context and refuses the same way:

| Dimension         | Convention                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A check's context | One trailing optional `CheckContext`, `{ session?, notAllowed? }`: `resource.check(ResourceAction.update, row, { session, notAllowed })`, `workflow.steps(row, { session })`, `workflow.checkMove(row, to, { session })`, `nav.checkPath(path, { session })`, `app.as(user).check(action, { on })`, the one way to check an action. `notAllowed` is the reason a `can`'s bare `false` refuses with.                              |
| A run's context   | One trailing optional `RunOptions`, `{ session?, signal?, errors?, idempotencyKey? }`: `app.as(user).run(action, { on, input, signal })`, `view.views.save(label, { shared, session })`, `importer.run(rows, { signal })`, `account.read({ backend })`, `resource.sourceFor({ session, paths })`. Without a `signal` the call makes its own.                                                                                     |
| Checks            | A method named `check` or `check<Thing>` is synchronous and answers a `Decision`: `allowed`, `denied` with its reason, or `needs-approval` when an agent's person must confirm it first.                                                                                                                                                                                                                                         |
| Refusals          | An act that can't run rejects (or throws) the tagged `ActionRefusedError`, whose `decision` says why and whose message ends in `[refused:<action>]` or `[unavailable:<action>]` for `parseActionRefusal`: `useAction().run`, `job.cancel`, the saved views' `update`, `rename` and `setDefault` for an unknown id, and `share`, `remove` for a view `canShare` refuses, a workflow's `move`.                                     |
| Failures          | A transport or service failure rejects with a `ServiceFailure` whose error has its `reason`; misuse and misconfiguration throw `TypeError` or `Error`.                                                                                                                                                                                                                                                                           |
| Definitions       | A definition keeps what its factory was given as `options` (`workflow.options`, `draft.options`, `errors.options`, `assignee.options`, `urlState.options`, `codec.options`) and names itself with `id` (`settings.id`, `consent.id`); `key` is a storage, cache or field key. Factories are `define…` (`defineAssignee`), runtime instances `create…`.                                                                           |
| Acts              | An act runs its own check: `app.as(user).run(action, { on, input })` refuses what `check` refuses before it runs, `view.setPage` refuses a page out of range, `nav.setCollapsed` answers a `Decision`. One with a value throws the refusal: `draft.restore()` beside `draft.checkRestore()`.                                                                                                                                     |
| Predicates        | One `can` on an action, a resource, a column, a field, a nav item, a command, a workflow transition, a board move and an assignee. It gets a `CanContext`, `{ has, user }`, with the `row` where there is one, and answers `true`, `false` (refused with the catalog's `notAllowed`), the backend's `{ allowed, reason }` or `Hidden` (not offered at all). `has(Permission.ordersRefund)` reads the permissions `GET /me` sent. |
| Limits            | The most rows, cards or hits something reads is `limit` (`useResourceOptions`, `defineBoard`, `defineSearch`), and `truncated` says there were more.                                                                                                                                                                                                                                                                             |
| Refusal texts     | A reason about state, permission, identity or data comes from the catalogs, in the app's language. A malformed argument from an agent or code is a developer error, in English.                                                                                                                                                                                                                                                  |
| Agents            | A typed agent tool runs under `useAgentSession()`, so the grant, the confirmation and the audit see the agent. Pressing a visible button is the person's.                                                                                                                                                                                                                                                                        |
| Agents            | A typed agent tool runs in an agent session the blocks open, so the grant, the confirmation and the audit see the agent. Pressing a visible button is the person's.                                                                                                                                                                                                                                                              |
| Page effects      | A side effect on the page is `attach(context)`, one `AttachContext` (`{ router, session, target, ask }`), returning the detach: `nav.attach({ router, session })`, `draft.attach(…)`, `view.attach({ router })`.                                                                                                                                                                                                                 |
| Hooks             | A hook takes `(definition, options?)`, the row it acts on as `on` and booleans as `enabled`: `useActionDialog(action, { on: order, onSuccess })`, `useDocumentTitle(nav, path, { enabled })`, `useIdleHold(name, { enabled })`. Listeners: `onSuccess` for a success, `on<Event>` for an event with a payload (`channel.onMessage`), `subscribe` only for state.                                                                 |

`test/api-conventions.test.ts` reads the built declarations and fails on a member that breaks a convention unless `test/api-conventions.allow.ts` lists it with why, and on an entry there that no longer breaks it.

## 1. Layers and rules

App SDK sits between your application and Eskais UI. UI SDK solves accessible behaviour once (focus, keyboard, ARIA, agent actions) and Eskais UI styles it; App SDK solves application behaviour once (loading, filtering, saving, confirming, permissions, navigation) and Eskais UI draws it.

```
┌──────────────────────────────────────────────────────────────┐
│ Your application                                             │
├──────────────────────────────────────────────────────────────┤
│ App SDK            what data there is and what to do with it │
│   core (npm)       define…, contracts, services, errors      │
│   React (npm)      DataLayer, useResourceList, useAction…    │
│   blocks (shadcn)  Resource…, Nav…                           │
│   contract (npm)   openApiDocument, app-sdk openapi          │
│   adapter (npm)    Next.js: navPage, resourcePage            │
├──────────────────────────────────────────────────────────────┤
│ Eskais UI          how it looks: ServerDataTable, Shell…     │
├──────────────────────────────────────────────────────────────┤
│ UI SDK             how it behaves: focus, keyboard, ARIA,    │
│                    actions for agents                        │
└──────────────────────────────────────────────────────────────┘
```

### 1.1 Rules

1. **Dependencies only point down.** Eskais UI never imports App SDK: `ServerDataTable` or `Shell` work without it, with a `PageSource` and their own props.
2. **One prefix per layer.** `Server…` components (Eskais UI) take a `PageSource` and know nothing about resources. `Resource…` blocks take a resource, `Nav…` blocks take the navigation manifest, and a `define…` declares a behaviour: a headless controller, its agent actions and, in `/react`, a hook.
3. **Every level is an exit.** A screen can use `ResourcePage`, single blocks (`ResourceTable`, `ResourceForm`), only the hooks (`useResourceList`), or the `ResourceService` contract directly. Nothing forces the level above.
4. **No fixed backend.** The contract is generic; REST and Spring Data are adapters ([Services](#3-services)), and the app's definitions give the OpenAPI document a backend implements ([3.8](#38-the-backend-contract-app-sdk-openapi)).
5. **No fixed schema library.** Validation goes through [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType, Effect Schema). Reading a schema's fields (`introspect`) uses Zod 4 by default.
6. **Agent-ready through the blocks.** The core has no agent bridge. A `define…` refuses with why, never with a silent `false`: its checks return a `Decision`, an act returns the refusal and stays put (`Nav.navigate`, `pin`, `View.setFilter`, `setPage`, `setScope`, `Settings.set`), and a run resolves it (`app.as(user).run`: `{ ok: false, reason: ActionFailure.denied, decision }`; `useAction().run` the same). The registry blocks give agents actions through UI SDK primitives, and one that can't run throws why: resources and their views (`resource`, `resource-view`), actions and workflow transitions (`resource-action`, and their menu items), action forms, drafts, flows, imports, uploads, lines, edit conflicts, the navigation, jobs and settings. `defineValues`, `defineConsent`, `defineApp`'s permissions, `defineErrors`, `defineUrlState`, `defineQueryCodec`, `defineLive` and `defineShortcuts` have no agent actions of their own: agents reach them through the UI SDK parts that show them.
7. **No loose semantic literals.** Every set of meaningful values is an `as const` object with a type of the same name (`ErrorReason`, `TextFormat`). Code, samples included, compares with `ErrorReason.conflict`, never `"conflict"`; union members are typed `typeof X.member`. `packages/app-sdk` lints this with `p-otero/no-loose-semantic-literals`.
8. **Every visible string comes from a locale catalog** (`locales/en.json`, `es.json`, `fr.json`, `de.json`, `pt.json`, or your own through `defineLocale`): see [Languages and formatting](#7-languages-and-formatting).
9. **Headless package.** The npm package draws no UI: its only components are providers and `RichText`. Screens, tables, forms and dialogs ship as registry blocks.
10. **One lifecycle.** A definition's runtime instance opens with `open(options?)` (`flow.open`, `live.open`) and ends with `close()`. Every stateful handle has `getSnapshot()` and `subscribe()`, with its lifecycle in `status` and a failure in `error: AppError`. A side effect on the page is `attach(context?)`, with one `AttachContext` (`{ router, session, target, ask }`), called from an effect; it returns the detach. An act on a definition (`job.start(input)`, `app.as(user).run(action)`) is not an instance.

### 1.2 Entries

| Entry                            | What it holds                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`                | The core, in TypeScript with no runtime dependency: resources, actions, views, navigation, the app, the contracts and constants, services, errors, sessions, routers, languages and formats                                                                                                                                                        |
| `@eskais/app-sdk/react`          | `DataLayer` and the hooks, on TanStack Query (a peer dependency)                                                                                                                                                                                                                                                                                   |
| `@eskais/app-sdk/files`          | Uploads, imports, exports and file transports ([Files](#13-files-import-export-and-upload)); `/files/react` holds its hooks                                                                                                                                                                                                                        |
| `@eskais/app-sdk/live`           | Async work, live data, jobs, leases, notifications and polling; `/live/react` holds its hooks                                                                                                                                                                                                                                                      |
| `@eskais/app-sdk/history`        | Record history and the audit trail; `/history/react` holds its hooks                                                                                                                                                                                                                                                                               |
| `@eskais/app-sdk/features`       | Dashboards and metrics, boards, flows, workflows, consent, threads, assignees, drafts, recurring series, search, the palette and commands; `/features/react` holds its hooks                                                                                                                                                                       |
| `@eskais/app-sdk/settings`       | Appearance, settings, preference stores and tenants; `/settings/react` holds its hooks                                                                                                                                                                                                                                                             |
| `@eskais/app-sdk/auth`           | The backend client, query codecs, Better Auth, the idle timeout and the shared session end; `/auth/react` holds its hooks                                                                                                                                                                                                                          |
| `@eskais/app-sdk/openapi`        | `openApiDocument`, the backend's contract as a pure function, and its types                                                                                                                                                                                                                                                                        |
| `@eskais/app-sdk/testing`        | Helpers for your tests: run an agent's steps and assert they're allowed, refused or wait for a person, and read its snapshot, with Vitest and Testing Library or Playwright; `createAppTest` runs the hooks' controllers in Node, `createE2E` flows and visual matrices on reused tabs ([Testing](#20-testing-agents-controllers-and-the-browser)) |
| `@eskais/app-sdk/vite`           | `firstScreenChunk`, a Vite plugin for the app's build: the modules every page load downloads in one chunk ([21](#21-building-the-first-screen-in-one-chunk))                                                                                                                                                                                       |
| `@eskais/app-sdk/locales/*.json` | The English, Spanish, French, German and Portuguese catalogs                                                                                                                                                                                                                                                                                       |
| `@eskais/app-sdk/next`           | Next.js App Router in client components: `useNextRouter`, `ScreenHydration`, `navScreen`, `resourceScreen`                                                                                                                                                                                                                                         |
| `@eskais/app-sdk/next/server`    | Next.js server code: `navPage`, `resourcePage`, `nextSession`, `resourceHandler`, `prefetchScreen`, `readSettings`, and again `navScreen`, `resourceScreen` and `pathOfParams` for server code                                                                                                                                                     |
| `@eskais/app-sdk/blocks`         | For Eskais UI's registry blocks: the plumbing they share, with `/blocks/react`. No stability guarantee across minors; an app never imports from it                                                                                                                                                                                                 |
| Registry blocks                  | `resource-*` and `nav-*` items, copied into the project with `shadcn add`: see [Registry blocks](#17-registry-blocks)                                                                                                                                                                                                                              |

The package also has a bin. `app-sdk routes` writes one-line TanStack Router file routes for each resource (`resourceRoute.list`, `create`, `detail`, `edit`) and keeps existing files unless given `--force`. `app-sdk i18n check` checks the app's catalogs and the keys its code uses ([7.8](#78-checking-the-catalogs-app-sdk-i18n-check)). `app-sdk openapi` writes the backend's contract ([3.8](#38-the-backend-contract-app-sdk-openapi)). `app-sdk adopt` reads an app that doesn't use App SDK yet and says what could replace its code, and at what cost ([18.6](#186-adopting-it-in-an-app-that-works-app-sdk-adopt)).

The core changes rarely per project (contracts, cache keys, queries, errors) and updates with a version; the blocks are UI that every app ends up adjusting, so they're copied like the rest of Eskais UI.

### 1.3 How to read this reference

Each section explains an area and ends with its reference: the declarations of everything that entry exports for the area, generated from the package's own type declarations. The blocks cover every entry an app imports from; `@eskais/app-sdk/blocks` has none on purpose, since it is not for apps. `test/api-doc.test.ts` fails when a block drifts from the code; `node packages/app-sdk/test/api-doc.ts --write` rewrites them. JSDoc in the blocks states only what the types can't: defaults, units, what rejects and why.

## 2. Contracts and core

The types you implement, or an adapter implements for you. Every call is a promise that takes a `CallContext`.

### 2.1 `CallContext`

```ts
type CallContext = { signal: AbortSignal; session?: Session; idempotencyKey?: string }
```

An explicit parameter of every service method, like Go's `context.Context` or `fetch`'s `signal`, never global state:

- **`signal`** aborts a request that went stale: typing on in a filter, a page change before the last one arrived, a closed dialog. TanStack Query's own signal is passed through, so a service that hands it to `fetch` cancels the network request.
- **`session`** gives the user, the tenant and the token without globals, so server rendering never mixes users and a test passes the session it wants. See [Sessions and permissions](#5-sessions-and-permissions).
- **`idempotencyKey`** is set for an `Idempotency.key` write: one per submit, the same on every retry. Send it as `Idempotency-Key` (`restService` does).

```ts
import {
  PagePositionKind,
  problemDetailError,
  type CallContext,
  type Page,
  type Query,
  type ResourceService,
} from "@eskais/app-sdk"

type InvoiceFilter = { status?: string }

export const invoices: ResourceService<Invoice, string, InvoiceFilter> = {
  capabilities: { position: PagePositionKind.page },
  async list(query: Query<InvoiceFilter>, { signal, session }: CallContext): Promise<Page<Invoice>> {
    const response = await fetch(`/api/orgs/${session?.tenant ?? ""}/invoices?${toParams(query)}`, {
      signal,
      headers: { authorization: `Bearer ${(await session?.token?.()) ?? ""}` },
    })
    if (!response.ok) throw await problemDetailError(response)
    return readPage(await response.json())
  },
  // get, create, update, remove…
}
```

### 2.2 Queries and pages

A `Query` is what a list asks for: the resource's typed `filter`, a free-text `search`, `sort`, `size`, and a `position` that is a page number or a cursor (`PagePositionKind`). `include` names the relations the screen shows, so a server that can sends them within; the rest are read in batches. A `Page` is `PageSource`'s page (`items`, `total` or `totalEstimate`, `hasMore`, cursors), so every `ResourceService` also feeds `ServerDataTable`, `ServerList` and `ServerCombobox`, and `PageSourceLike` is the shape an existing `PageSource` already has.

`SourceCapabilities` tell the screens what the backend does: page or cursor positions (`PagePositionKind`), whether totals are exact, estimated or absent (`TotalKind`), the largest page, how many ids one `getMany` takes, and whether it sorts by a related field.

### 2.3 `ResourceService`

```ts
interface ResourceService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>>
```

- `list`, `get`, `create`, `update` and `remove` are required; `count`, `getMany`, `restore`, `export` and `versionOf` are optional, and the screens adapt to what's there.
- `count(filter, context)` counts what `list` shows for the same filter and the context's `search` (`CountContext`), so a search's total and pages match its rows.
- `remove` and `restore` take a `Target`: ids (`TargetKind.ids`) or "everything that matches this filter, except these" (`TargetKind.query`), which a backend with `capabilities.bulkByQuery` runs in one call.
- `update` and `remove` get the record's `version` in their context when the resource is versioned ([edit conflicts](#8-resources-and-relations)); `versionOf` reads it from a row.
- `export` answers with a `download` URL or a `job` id ([Files](#13-files-import-export-and-upload)).
- A service that only reads is wrapped with `readOnlyService` rather than leaving writes out of the contract; `capabilities.readOnly` makes its resource refuse `create`, `update`, `remove`, `restore` and `import` with the reason.

### 2.4 `ServiceError`

Every failure becomes a `ServiceError`: a `kind` (`ServiceErrorKind`), a `message`, whether it's `retryable`, the field errors (`fields`, which forms place on their fields), the server's record in a conflict (`current`), the HTTP `status`, a `reason` (`ErrorReason`) when the transport says more than the kind, the backend's own `code`, and `retryAt`, an epoch in ms from `Retry-After` or a body's `retryAfter`.

- Throw a `ServiceFailure` (an `Error` carrying `error`) from a service; the screens read it back unchanged.
- Anything else is normalized: an abort is `aborted` (also one its caller aborted with a reason of its own), a timeout or the `TypeError` `fetch` rejects with when no answer came is `network` (any other `TypeError` is a bug: `server`, not retried), an object with an HTTP `status` goes by that status, anything else is `server` with the reason `unknown`.
- By status: 400 and 422 are `validation`, 401 and 403 `forbidden`, 404 and 410 `notFound`, 409 and 412 `conflict`, the rest `server`.
- `problemDetailError(response)` reads an RFC 9457 problem (or Spring and JSON:API field errors) into a `ServiceFailure`, with its `Retry-After`. `httpServiceError` does the same from a status and a parsed body.
- Without a `reason` of its own, an error gets the one its status and kind tell (401 `unauthorized`, 429 `rateLimited`). [Errors and retries](#4-errors-and-retries) builds on it.

### 2.5 Decisions

Every check answers a `Decision`, one shape for the person (a disabled button's tooltip), an agent (the step's error) and a test:

```ts
type Decision =
  | { kind: "allowed" }
  | { kind: "denied"; code: RefusalKind; reason: string; rule?: string }
  | { kind: "needs-approval"; requirements: Requirement[]; reason: string }
```

`DecisionKind` names the kinds; `RefusalKind` says who denied it: a `can` or the server (`refused`), the state or `Hidden` (`unavailable`) or a person (`declined`). `rule` names what decided: `<action id>:can`, `<resource>:can`, or `server` for a 403. `needs-approval` means an agent's step waits for its person to confirm (`requirements` of kind `confirm`); a person's own press never gets it. Read one with `decision.kind === DecisionKind.allowed`, and its reason with `decision.reason` once it isn't allowed.

`toDecision(answer, fallback)` turns a `boolean`, a reason, `{ allowed: false, reason }` or a `Decision` into a decision, `combine(...decisions)` keeps the first denial and merges what needs confirming, and `decisionOf(value)` reads one back from an error, a response body or an agent's failed step (`undefined` when there's none).

An action called from code or by an agent that doesn't run throws an `ActionRefusedError(action, decision)`. Its `decision` holds the why, also in `toJSON()`, and its message is the sentence with the `[refused:action]` or `[unavailable:action]` tag Eskais UI's `parseActionRefusal` reads (`needs-approval` carries the `unavailable` tag). The sentence is the catalog's `refusal` group, in the app's language ("orders.markPaid no está disponible: No tienes permiso para esto." in Spanish); pass a layer's `labels.refusal` as the third argument to follow labels it overrides. `failedError(action, why, cause)` reports a step that ran and failed. An agent's step its person hasn't confirmed throws one whose decision is `needs-approval`; one a person turned down is `denied` with the code `declined`. A backend that answers `202` (the change waits for someone there) isn't a refusal: the run resolves with a `pending` result ([9.1](#91-defineaction)).

### 2.6 Constants

Every constant is an `as const` object and a type of the same name. The core ones:

| Constant                                                                                                                                                                                      | Used by                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `SortDirection`, `CursorDirection`, `PagePositionKind`, `TotalKind`                                                                                                                           | queries, pages and `SourceCapabilities`                |
| `ServiceErrorKind`, `ErrorReason`, `FeedbackPlace`, `Operation`, `Idempotency`                                                                                                                | errors and retries                                     |
| `TargetKind`, `TargetKind`, `SelectionKind`, `SelectionMode`, `ActionScope`, `Concurrency`, `ActionStatus`                                                                                    | actions and selection                                  |
| `ResourceAction`, `ScreenKind`, `RelationDenied`, `RowsMode`, `CreateMode`                                                                                                                    | resources and relations                                |
| `TextFormat`, `ChoiceLook`, `ChoiceControl`, `FlagControl`, `ImageLook`, `Filter`, `Column`, `Stage`, `Loaded`, `MoneyUnits`, `Align`, `MobileSlot`, `ResourceFormMode`, `ResourceDetailMode` | fields and blocks                                      |
| `NavMatch`, `RouterKind`                                                                                                                                                                      | navigation                                             |
| `VersionRead`, `VersionSend`                                                                                                                                                                  | `restService`'s `version` option                       |
| `NewRows`                                                                                                                                                                                     | what a background reload does with rows it didn't show |
| `DecisionKind`, `RefusalKind`, `Oversight`                                                                                                                                                    | a `Decision` and its requirements                      |
| `JsonType`, `JsonFormat`                                                                                                                                                                      | schema introspection                                   |

The feature entries export their own next to their defines: `DraftPersist` and `DraftStatus` from `/features`, `FileFormat` and `ImportMode` from `/files`, `JobState`, `LiveEventType` and `PollStatus` from `/live`, `IdleStatus` from `/auth`.

The texts the blocks fall back to without a locale come per feature, each from its own `…LabelsOf` in `@eskais/app-sdk`: `dataLabelsOf` gives the records' and lists' `DataLabels` (with `ControlLabels`), `actionLabelsOf` the part an action needs, and `historyLabelsOf`, `boardLabelsOf`, `workLabelsOf`… each feature's own, so a screen ships only the words it shows. `useLabels(historyLabelsOf, resource)` reads one in the `DataLayer`'s language. `@eskais/app-sdk/testing` exports the English and Spanish ones, `dataLabelsEn`, `dataLabelsEs`, `featureLabelsEn` and `featureLabelsEs`, for tests. A `defineLocale` catalog is the way to word them ([Languages and formatting](#7-languages-and-formatting)).

<!-- reference . core -->

```ts
/** What the appearance settings say; a theme or palette of your own is worded by `settings.<id>.values.<field>`. */
type AppearanceScreenLabels = {
  title: string
  personal: string
  organization: string
  organizationDescription: string
  fields: {
    colorScheme: string
    theme: string
    palette: string
    density: string
    radius: string
  }
  /** A field that follows the organisation's look, with what that is now: "Organisation default (Dark)". */
  inherit: (value: string) => string
  discard: string
  /** A value that isn't one of the field's choices. */
  notOneOf: (value: string, choices: string) => string
  values: {
    colorScheme: Readonly<Record<string, string>>
    theme: Readonly<Record<string, string>>
    palette: Readonly<Record<string, string>>
    density: Readonly<Record<string, string>>
    radius: Readonly<Record<string, string>>
  }
}

type BoardLabels = {
  /** The board's name: "Tasks board". */
  name: (resources: string) => string
  /** The agents' group of moves: "Tasks cards". */
  cards: (resources: string) => string
  /** A column's count with its WIP limit: "2/3". */
  wip: (count: number, limit: number) => string
  /** A card's menu of columns: "Move Write the brief to…". */
  moveTo: (title: string) => string
  /** A column's total on a board that stopped at its `limit`: "Amount (loaded cards)". */
  loadedTotal: (field: string) => string
}

type DashboardLabels = {
  /** The row of figures: "Sales figures". */
  figures: (dashboard: string) => string
  /** The agents' group: "Sales metrics". */
  metrics: (dashboard: string) => string
  /** Under a value with a target: "Target $5,000". */
  target: (target: string) => string
  /** Under a value with a limit, with its share: "Limit 50 (84%)". */
  limit: (limit: string, usage: string) => string
  /** What the change compares with. */
  comparison: string
}

declare const SortDirection: {
  readonly asc: "asc"
  readonly desc: "desc"
}
type SortDirection = (typeof SortDirection)[keyof typeof SortDirection]

declare const CursorDirection: {
  readonly forward: "forward"
  readonly backward: "backward"
}
type CursorDirection = (typeof CursorDirection)[keyof typeof CursorDirection]

declare const PagePositionKind: {
  readonly page: "page"
  readonly cursor: "cursor"
}
type PagePositionKind = (typeof PagePositionKind)[keyof typeof PagePositionKind]

declare const TotalKind: {
  readonly exact: "exact"
  readonly estimate: "estimate"
  readonly none: "none"
}
type TotalKind = (typeof TotalKind)[keyof typeof TotalKind]

declare const ServiceErrorKind: {
  readonly validation: "validation"
  readonly conflict: "conflict"
  readonly forbidden: "forbidden"
  readonly notFound: "not-found"
  readonly network: "network"
  readonly server: "server"
  readonly aborted: "aborted"
}
type ServiceErrorKind = (typeof ServiceErrorKind)[keyof typeof ServiceErrorKind]

/** What a call acts on: nothing, a row, rows, rows by id (a service's write), or every row a query matches. */
declare const TargetKind: {
  readonly none: "none"
  readonly row: "row"
  readonly rows: "rows"
  readonly ids: "ids"
  readonly query: "query"
}
type TargetKind = (typeof TargetKind)[keyof typeof TargetKind]

declare const ResourceAction: {
  readonly list: "list"
  readonly get: "get"
  readonly create: "create"
  readonly update: "update"
  readonly remove: "remove"
  readonly restore: "restore"
  readonly export: "export"
  readonly import: "import"
  readonly history: "history"
}
type ResourceAction = (typeof ResourceAction)[keyof typeof ResourceAction]

declare const ColumnKind: {
  readonly text: "text"
  readonly number: "number"
  readonly currency: "currency"
  readonly date: "date"
  readonly datetime: "datetime"
  readonly relativeTime: "relativeTime"
  readonly boolean: "boolean"
  readonly status: "status"
  readonly badge: "badge"
  readonly avatar: "avatar"
  readonly link: "link"
  readonly tags: "tags"
}
type ColumnKind = (typeof ColumnKind)[keyof typeof ColumnKind]

declare const FieldKind: {
  readonly text: "text"
  readonly textarea: "textarea"
  readonly email: "email"
  readonly password: "password"
  readonly number: "number"
  readonly currency: "currency"
  readonly date: "date"
  readonly datetime: "datetime"
  readonly time: "time"
  readonly duration: "duration"
  readonly select: "select"
  readonly radio: "radio"
  readonly checkbox: "checkbox"
  readonly switch: "switch"
  readonly tags: "tags"
  readonly color: "color"
  readonly file: "file"
  readonly image: "image"
  readonly markdown: "markdown"
  readonly resource: "resource"
  readonly rows: "rows"
  readonly object: "object"
  readonly recurrence: "recurrence"
}
type FieldKind = (typeof FieldKind)[keyof typeof FieldKind]

declare const FilterKind: {
  readonly select: "select"
  readonly multiSelect: "multiSelect"
  readonly resource: "resource"
  readonly dateRange: "dateRange"
  readonly numberRange: "numberRange"
  readonly boolean: "boolean"
  readonly search: "search"
  readonly checkbox: "checkbox"
}
type FilterKind = (typeof FilterKind)[keyof typeof FilterKind]

declare const Align: {
  readonly start: "start"
  readonly end: "end"
}
type Align = (typeof Align)[keyof typeof Align]

declare const MobileSlot: {
  readonly title: "title"
  readonly description: "description"
  readonly meta: "meta"
}
type MobileSlot = (typeof MobileSlot)[keyof typeof MobileSlot]

declare const FormStage: {
  readonly create: "create"
  readonly edit: "edit"
}
type FormStage = (typeof FormStage)[keyof typeof FormStage]

declare const ActionScope: {
  readonly row: "row"
  readonly global: "global"
}
type ActionScope = (typeof ActionScope)[keyof typeof ActionScope]

declare const Concurrency: {
  readonly block: "block"
  readonly switch: "switch"
  readonly queue: "queue"
}
type Concurrency = (typeof Concurrency)[keyof typeof Concurrency]

declare const SelectionMode: {
  readonly none: "none"
  readonly single: "single"
  readonly multiple: "multiple"
}
type SelectionMode = (typeof SelectionMode)[keyof typeof SelectionMode]

declare const SelectionKind: {
  readonly ids: "ids"
  readonly query: "query"
}
type SelectionKind = (typeof SelectionKind)[keyof typeof SelectionKind]

declare const NavMatch: {
  readonly exact: "exact"
  readonly prefix: "prefix"
}
type NavMatch = (typeof NavMatch)[keyof typeof NavMatch]

declare const RouterKind: {
  readonly tanstack: "tanstack"
  readonly hash: "hash"
  readonly history: "history"
  readonly memory: "memory"
  readonly react: "react"
  readonly next: "next"
}
type RouterKind = (typeof RouterKind)[keyof typeof RouterKind]

declare const VersionRead: {
  readonly etag: "etag"
  readonly field: "field"
}
type VersionRead = (typeof VersionRead)[keyof typeof VersionRead]

declare const VersionSend: {
  readonly ifMatch: "ifMatch"
  readonly field: "field"
}
type VersionSend = (typeof VersionSend)[keyof typeof VersionSend]

declare const ResourceFormMode: {
  readonly inline: "inline"
  readonly dialog: "dialog"
  readonly drawer: "drawer"
  readonly page: "page"
}
type ResourceFormMode = (typeof ResourceFormMode)[keyof typeof ResourceFormMode]

declare const ResourceDetailMode: {
  readonly page: "page"
  readonly drawer: "drawer"
}
type ResourceDetailMode = (typeof ResourceDetailMode)[keyof typeof ResourceDetailMode]

/** What a relation shows when the session can't read the related resource. */
declare const RelationDenied: {
  readonly showId: "show-id"
  readonly hide: "hide"
}
type RelationDenied = (typeof RelationDenied)[keyof typeof RelationDenied]

declare const RowsMode: {
  readonly tab: "tab"
  readonly section: "section"
  readonly list: "list"
  readonly inline: "inline"
}
type RowsMode = (typeof RowsMode)[keyof typeof RowsMode]

declare const CreateMode: {
  readonly text: "text"
  readonly form: "form"
}
type CreateMode = (typeof CreateMode)[keyof typeof CreateMode]

/** How a list's changes reach the browser's history: pushed, so Back undoes a page, a filter or a sort. */
declare const ListHistory: {
  readonly push: "push"
  readonly replace: "replace"
}
type ListHistory = (typeof ListHistory)[keyof typeof ListHistory]

declare const ScreenKind: {
  readonly list: "list"
  readonly create: "create"
  readonly detail: "detail"
  readonly edit: "edit"
}
type ScreenKind = (typeof ScreenKind)[keyof typeof ScreenKind]

/** The record page's own tabs, each on its own path: `/contracts/7/history` for a resource with `audit.history`. */
declare const ResourceTab: {
  readonly history: "history"
}
type ResourceTab = (typeof ResourceTab)[keyof typeof ResourceTab]

declare const JsonType: {
  readonly string: "string"
  readonly number: "number"
  readonly integer: "integer"
  readonly boolean: "boolean"
  readonly array: "array"
  readonly object: "object"
  readonly null: "null"
}
type JsonType = (typeof JsonType)[keyof typeof JsonType]

declare const JsonFormat: {
  readonly email: "email"
  readonly uri: "uri"
  readonly url: "url"
  readonly uuid: "uuid"
  readonly date: "date"
  readonly dateTime: "date-time"
  readonly time: "time"
  readonly duration: "duration"
  readonly password: "password"
}
type JsonFormat = (typeof JsonFormat)[keyof typeof JsonFormat]

/**
 * Why a decision denies: a rule, a `can` or the server (`refused`), the state now (`unavailable`), a person's no
 * (`declined`), or nothing known yet to decide by (`unknown`: who's signed in is loading, or no record is chosen).
 */
declare const RefusalKind: {
  readonly refused: "refused"
  readonly unavailable: "unavailable"
  readonly declined: "declined"
  readonly unknown: "unknown"
}
type RefusalKind = (typeof RefusalKind)[keyof typeof RefusalKind]

/** Whether who's signed in is known: the app's `me()` answered (`answered`), hasn't yet (`loading`) or failed. */
declare const SessionStatus: {
  readonly answered: "answered"
  readonly loading: "loading"
  readonly failed: "failed"
}
type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus]

/** What a check answers: it may run, it may not, or someone must approve it first. */
declare const DecisionKind: {
  readonly allowed: "allowed"
  readonly denied: "denied"
  readonly needsApproval: "needs-approval"
}
type DecisionKind = (typeof DecisionKind)[keyof typeof DecisionKind]

/** What a `needs-approval` decision waits for: its person's yes, `confirm`. */
declare const Oversight: {
  readonly confirm: "confirm"
}
type Oversight = (typeof Oversight)[keyof typeof Oversight]

/**
 * What an agent may do with an action: `ask` its person first (a person's press opens no dialog for it), or `never`
 * (left out of the agent's tools, and refused). An action with `confirm` asks unless it says otherwise.
 */
declare const AgentPolicy: {
  readonly ask: "ask"
  readonly never: "never"
}
type AgentPolicy = (typeof AgentPolicy)[keyof typeof AgentPolicy]

declare const ErrorReason: {
  readonly network: "network"
  readonly timeout: "timeout"
  readonly unauthorized: "unauthorized"
  readonly sessionExpired: "session-expired"
  readonly forbidden: "forbidden"
  readonly notFound: "not-found"
  readonly conflict: "conflict"
  readonly editConflict: "edit-conflict"
  readonly validation: "validation"
  readonly rateLimited: "rate-limited"
  readonly server: "server"
  readonly unknown: "unknown"
  readonly aborted: "aborted"
}
type ErrorReason = (typeof ErrorReason)[keyof typeof ErrorReason]

/**
 * Where an action's outcome shows: `inline` beside the control that ran it (an action's error by default), `toast`
 * (its success by default), `page` in the page's `FeedbackRegion`, `dialog` for an edit conflict, `silent` nowhere.
 */
declare const FeedbackPlace: {
  readonly inline: "inline"
  readonly toast: "toast"
  readonly page: "page"
  readonly dialog: "dialog"
  readonly silent: "silent"
}
type FeedbackPlace = (typeof FeedbackPlace)[keyof typeof FeedbackPlace]

/** A read retries on its own; a write only when repeating it can't do it twice. */
declare const Operation: {
  readonly query: "query"
  readonly mutation: "mutation"
}
type Operation = (typeof Operation)[keyof typeof Operation]

/**
 * Whether a write may run again after a failure: `none` never retries, `idempotent` repeats safely (a PUT, a "set
 * status"), `key` sends one idempotency key for the submit, the same on every retry, so the server runs it once.
 */
declare const Idempotency: {
  readonly none: "none"
  readonly idempotent: "idempotent"
  readonly key: "key"
}
type Idempotency = (typeof Idempotency)[keyof typeof Idempotency]

declare const ActionStatus: {
  readonly idle: "idle"
  readonly pending: "pending"
  readonly success: "success"
  readonly error: "error"
}
type ActionStatus = (typeof ActionStatus)[keyof typeof ActionStatus]

/** `hold` keeps rows a background reload found behind a "N new rows" banner; `show` puts them in at once. */
declare const NewRows: {
  readonly hold: "hold"
  readonly show: "show"
}
type NewRows = (typeof NewRows)[keyof typeof NewRows]

declare const FormLayout: {
  readonly stack: "stack"
  readonly grid: "grid"
}
type FormLayout = (typeof FormLayout)[keyof typeof FormLayout]

type CallContext = {
  signal: AbortSignal
  session?: Session | undefined
  /** The same on every retry of one submit, for an `Idempotency.key` write: send it as `Idempotency-Key`. */
  idempotencyKey?: string | undefined
  /** The app's router when the run comes from its screens: what a command navigates with. */
  router?: RouterAdapter | undefined
}

/** What a synchronous check asks with: the last argument of every `check*` method. */
type CheckContext = {
  /** The signed-in person's; nothing asks a session without one. */
  session?: Session | undefined
  /** The reason a rule's bare `false` refuses with: the catalog's `notAllowed`. Empty by default. */
  notAllowed?: string | undefined
}

/** What a run goes with: the last argument of `execute`, `start` and the other acts that call a service. */
type RunOptions = {
  session?: Session | undefined
  signal?: AbortSignal | undefined
  /** The `DataLayer` passes its own. */
  errors?: Errors | undefined
  /** A new one per run by default. */
  idempotencyKey?: string | undefined
  /** The `DataLayer` passes its own: what a command navigates with. */
  router?: RouterAdapter | undefined
}

/** A count of the rows the list shows for the same filter and `search`. */
type CountContext = CallContext & {
  search?: string | undefined
}

type SortSpec = {
  field: string
  direction: SortDirection
}

type PagePosition =
  | {
      page: number
    }
  | {
      cursor: string | null
      direction: CursorDirection
    }

type Query<F = Record<string, unknown>> = {
  filter: F
  search?: string | undefined
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
  /** Relations to embed in the page if the server can; a service may ignore it, and the rest is read in batches. */
  include?: readonly string[] | undefined
}

type Page<T> = {
  items: T[]
  total?: number
  totalEstimate?: number
  hasMore?: boolean
  hasPrevious?: boolean
  nextCursor?: string | null
  prevCursor?: string | null
  /** What the answer says over every row that matches, for a resource with a `summary`. */
  summary?: unknown
}

type SourceCapabilities = {
  position: PagePositionKind
  total?: TotalKind
  maxPageSize?: number
  /** The most ids one `getMany` takes; unlimited by default. */
  batchSize?: number
  /** Sorts by a related record's field (`customer.name`); off by default. */
  relationSort?: boolean
}

type Version = string | number

type Target<Id, F> =
  | {
      kind: typeof TargetKind.ids
      ids: readonly Id[]
    }
  | {
      kind: typeof TargetKind.query
      filter: F
      search?: string | undefined
      except: readonly Id[]
    }

type ResourceCapabilities = SourceCapabilities & {
  /** `create`, `update`, `remove`, `restore` and `import` are refused. */
  readOnly?: boolean
  restore?: boolean
  versioned?: boolean
  /** `update` replaces the whole record (a `PUT`), so a form sends every field it shows, not only the changed ones. */
  replaces?: boolean
  bulkByQuery?: boolean
  /** How each request carries the session's tenant (`restService`'s `tenant`); `undefined` when it carries none. */
  tenant?: TenantTransport
}

/** The file, a link to it (storage's, which the browser opens itself), or the id of the job making it. */
type ExportResult =
  | {
      file: Blob
    }
  | {
      download: string
    }
  | {
      job: string
    }

/** A call to an endpoint of the collection or of one record that isn't a create, an update or a delete. */
type ServiceRequest = {
  method: HttpMethod
  /** After the service's base (`"{id}/approve"`), or the whole path when it starts with `/` or names an origin. */
  path: string
  /** What fills the `{name}`s of the path and of the base, each encoded as one segment. */
  values: Readonly<Record<string, unknown>>
  body?: unknown
  /** The answer is the record as it is now, read as an update's is. */
  record: boolean
}

interface ResourceService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> extends ServiceReads<T, Id, F> {
  /** Without it the resource refuses `create`, as without `update` and `remove`: a block that writes doesn't compile. */
  create?(input: Create, context: CallContext): Promise<T>
  update?(
    id: Id,
    patch: Update,
    context: CallContext & {
      version?: Version | undefined
    },
  ): Promise<T>
  /** `version` is given only when one record of a versioned resource is removed. */
  remove?(
    target: Target<Id, F>,
    context: CallContext & {
      version?: Version | undefined
    },
  ): Promise<void>
}

/** The verbs a service writes with. */
type ServiceWrite = typeof ResourceAction.create | typeof ResourceAction.update | typeof ResourceAction.remove

/** A service with every write: `restService`, `springService` and `memoryService` give one. */
type WritableService<
  T,
  Id = string,
  F = Record<string, unknown>,
  Create = Partial<T>,
  Update = Partial<T>,
> = ResourceService<T, Id, F, Create, Update> & Required<Pick<ResourceService<T, Id, F, Create, Update>, ServiceWrite>>

type AnyService = ResourceService<any, any, any, any, any>

type PageSourceLike<T, F> = {
  key: readonly unknown[]
  getId(item: T): string
  capabilities: SourceCapabilities
  fetchPage(
    request: {
      filter: F
      sort: readonly SortSpec[]
      size: number
      position: PagePosition
    },
    context: {
      signal: AbortSignal
    },
  ): Promise<Page<T>>
  fetchTotal?(
    filter: F,
    context: {
      signal: AbortSignal
    },
  ): Promise<number>
}

type ListenerTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">

/** What a browser side effect hooks into, for `attach`. Call it from an effect; it returns the detach. */
type AttachContext = {
  router?: RouterAdapter | undefined
  session?: Session | undefined
  /** Where it listens for browser events. Default the page's window. */
  target?: ListenerTarget | undefined
  /** Resolves true to leave unsaved changes. */
  ask?: (() => Promise<boolean>) | undefined
}

type ImportCounts = {
  created: number
  updated: number
  failed: number
  cancelled: boolean
}

type ControlLabels = {
  refreshing: string
  filters: {
    chip: (field: string, summary: string) => string
    selected: (count: number, locale?: string) => string
    any: string
    from: string
    to: string
    min: string
    max: string
    value: string
    comparison: string
    operators: {
      eq: string
      neq: string
      lt: string
      lte: string
      gt: string
      gte: string
      between: string
    }
  }
  combobox: {
    trigger: string
    clear: string
    remove: (label: string) => string
    error: string
    empty: (query: string) => string
    count: (count: number, hasMore: boolean, locale?: string) => string
  }
  files: {
    list: string
    remove: (name: string) => string
    rejected: (name: string) => string
  }
  date: {
    clear: string
    previousMonth: string
    nextMonth: string
    start: string
    end: string
  }
  time: string
  colorValue: string
}

type WorkLabels = {
  pollTimedOut: string
  liveReconnecting: string
  jobs: string
  /** "Background jobs, 2 running". */
  jobsRunning: (count: number, locale?: string) => string
  noJobs: string
  jobStates: Readonly<Record<JobState, string>>
  /** "3 of 10". */
  jobProgress: (done: number, total: number, locale?: string) => string
  cancelJob: (label: string) => string
  dismissJob: (label: string) => string
  download: (label: string) => string
  jobDone: (label: string) => string
  jobFailed: (label: string) => string
  cantCancel: string
  /** "Available again in 42 seconds". */
  availableIn: (seconds: number, locale?: string) => string
}

type UploadLabels = {
  /** "Invoice uploads": the group agents reach a field's uploads through. */
  tool: (label: string) => string
  waiting: string
  uploading: (name: string) => string
  done: (name: string) => string
  cancelled: string
  cancel: (name: string) => string
  retry: (name: string) => string
  remove: (name: string) => string
  /** Beside a form's submit, held while a file is still being sent. */
  busy: string
  issues: {
    type: (name: string) => string
    /** `max` is already formatted: "5 MB". */
    size: (name: string, max: string) => string
    count: (name: string, max: number, locale?: string) => string
    invalid: (name: string) => string
  }
}

/** `field` is its form path (`lines.2.quantity`), for a sentence the catalog has for that field alone. */
type IssueText = {
  code: string
  params: Record<string, unknown>
  field?: string
  label?: string
  message?: string
}

type RowRange = {
  from: number
  to: number
  total?: number | undefined
  estimate?: boolean | undefined
  /** The page shown, 1-based. */
  page?: number | undefined
  /** How many pages there are, when the total is exact. */
  pageCount?: number | undefined
}

/** `one` and `other` are the resource's label in the singular and the plural. */
type DataLabels = {
  create: (one: string) => string
  /** A form's submit button for a new record: "Create product". */
  createRecord: (one: string) => string
  /** A form's submit button for a record that exists. */
  saveChanges: string
  edit: string
  editRecord: (title: string) => string
  /** A record's state with how long it has been in it: "Paid for 3 days". */
  inStateFor: (state: string, duration: string) => string
  remove: string
  restore: string
  save: string
  cancel: string
  undo: string
  /** An action's success notice when it says nothing of its own. */
  done: string
  open: string
  back: string
  retry: string
  records: (other: string) => string
  listTool: (other: string) => string
  removeRecords: (other: string) => string
  rowActions: (title: string) => string
  /** A row's selection checkbox: "Select Acme". */
  selectRow: (title: string) => string
  /** The header checkbox that selects every row on the page. */
  selectPage: string
  /** "Quick create country": the group agents create a record through from a combobox. */
  quickCreate: (one: string) => string
  createOption: (text: string) => string
  creatingOption: (text: string) => string
  empty: (other: string) => string
  /** The live status of a list with no rows, beside `empty`: "0 results". */
  noResults: string
  errorTitle: (other: string) => string
  /** A record that couldn't be read, with a retry. */
  errorTitleOne: (one: string) => string
  notFound: (one: string) => string
  forbidden: (one: string) => string
  notAllowed: string
  /** Why an action whose `visible` is false for a record refuses an agent's call on it. */
  actionNotOffered: string
  /** Why every check waits while the app's `me()` hasn't answered: who acts isn't known yet. */
  whoUnknown: string
  /** Why every check waits once the app's `me()` failed: who acts couldn't be read. */
  whoFailed: string
  /** Why a check waits when its `can` threw. */
  checkFailed: string
  forbiddenPage: string
  /** The heading of a path no screen has. */
  notFoundPage: string
  /**
   * The sentence an agent's step or the calling code reads when an action doesn't run. `reason` comes without its
   * full stop, in the app's language when it comes from a permission rule: "orders.markPaid isn't available: …".
   */
  refusal: {
    unavailable: (action: string, reason: string) => string
    /** "start was refused." */
    refused: (action: string) => string
    /** "update was refused: the record changed since it was read." */
    refusedBecause: (action: string, reason: string) => string
  }
  newRows: (count: number, locale?: string) => string
  /** Confirm's yes and alert's button. */
  confirm: string
  ok: string
  range: (range: RowRange, locale?: string) => string
  /** "Page 2 of 16", or "Page 2" without an exact total: a table's footer with `footer={ServerDataTableFooter.page}`. */
  pageOf: (range: RowRange, locale?: string) => string
  loading: string
  search: (other: string) => string
  filters: (other: string) => string
  pageSize: string
  addFilter: string
  resetFilters: string
  applyFilters: string
  removeFilter: (field: string) => string
  previousPage: string
  nextPage: string
  /** A page link's name; `pageCount` lets it say "Page 2 of 16". */
  page: (page: number, pageCount?: number) => string
  pagination: (other: string) => string
  loadMore: string
  showDeleted: string
  columns: string
  selected: (count: number, locale?: string) => string
  selectAllMatching: (count: number, other: string, locale?: string) => string
  allMatchingSelected: (count: number, other: string, locale?: string) => string
  clearSelection: string
  exportCsv: string
  importCsv: string
  next: string
  close: string
  stop: string
  exportTooLarge: (count: number, limit: number, locale?: string) => string
  /** `count` is how many records it deletes: 1 for one record. */
  confirmRemove: (target: string, count?: number) => string
  confirmRemoveDescription: string
  /** The confirmation's button, when it isn't `remove`: "Yes, delete it". */
  confirmRemoveButton?: string
  removeAgentConfirm: (target: string) => string
  removed: (count: number, other: string, locale?: string) => string
  removedOne: (title: string) => string
  created: (title: string) => string
  saved: (title: string) => string
  restored: (count: number, locale?: string) => string
  failed: string
  unsavedChanges: string
  discard: string
  keepEditing: string
  draftFound: (date: Date, locale?: string) => string
  draft: (title: string) => string
  /** Why a draft can't be restored. */
  noDraft: string
  restoreDraft: string
  discardDraft: string
  favorites: string
  recents: string
  pin: (label: string) => string
  unpin: (label: string) => string
  goTo: string
  pages: string
  actions: string
  moreActions: string
  breadcrumb: string
  audit: {
    createdAt: string
    createdBy: string
    updatedAt: string
    updatedBy: string
  }
  yes: string
  no: string
  notSet: string
  /** Beside an amount being typed whose currency isn't known yet. */
  currencyUnknown: string
  /** An amount whose currency the record doesn't say: "12.34, unknown currency". */
  unknownCurrency: (amount: string) => string
  /** The same for one stored in minor units, whose decimals aren't known either. */
  unknownMinorUnits: (amount: string) => string
  dropFile: string
  browseFiles: string
  /** Under an import's drop zone, the columns it can fill: "Columns: Name, Email". */
  fileColumns: (names: string) => string
  /** Under an upload's drop zone, after the types it takes: "up to 5 MB". */
  fileUpTo: (size: string) => string
  /** `image/*` in words, under an upload's drop zone. */
  imageFiles: string
  controls: ControlLabels
  /** `undefined` keeps the form's own English text. */
  issues: (issue: IssueText) => string | undefined
  missingRecord: (id: string) => string
  addRow: string
  removeRow: (row: number) => string
  invalidDuration: string
  errors: Readonly<Record<ErrorReason, string>>
  /** "3 done, 2 failed". */
  bulkResult: (succeeded: number, failed: number, locale?: string) => string
  retryFailed: (count: number, locale?: string) => string
  /** Why a resource refuses a use it doesn't offer, as an agent or a disabled control reads it. */
  refusals: {
    readOnly: string
    noSoftDelete: string
    noHistory: string
    /** A file an import doesn't read: "this import takes csv, xlsx files". */
    importFormats: (formats: string) => string
    /** A format an export doesn't write: "this export takes csv, xlsx files". */
    exportFormats: (formats: string) => string
    exportTooLarge: (count: number, limit: number, locale?: string) => string
    /** A board column that holds as many cards as its WIP limit. */
    columnFull: (column: string, limit: number) => string
    noSelection: string
    nothingSelected: string
    /** "the record has no invoice". */
    recordLacks: (name: string) => string
    noExport: string
    emptyText: string
    stillLoading: string
    alreadyRunning: string
    /** An action that asks first, pressed where no `NavDialogs` can ask. */
    confirmHost: string
    fieldReadOnly: string
    /** Said of a field its rule leaves out, to an agent that gave it. */
    fieldHidden: string
    recordChanged: string
    noRecordPage: string
    nothingToRetry: string
  }
  /** The import button when it takes more than CSV. */
  importFile: string
  exportXlsx: string
  /** The export menu's button, when it offers more than one format. */
  exportFile: string
  exportJson: string
  /** A large export that went to a background job. */
  exportStarted: string
  /** Read by screen readers on a table's editable cell: how to start editing. */
  editCell: string
  /** The first cell of a table's totals row. */
  totals: string
  /** When an optimistic change failed and was put back. */
  reverted: string
}

/** A list's saved views. */
type ViewLabels = {
  views: (other: string) => string
  allRows: string
  /** The view picker's first option: the list as it starts, with no saved view applied. */
  standardView: string
  saveView: string
  viewName: string
  removeView: (label: string) => string
  removeViews: (other: string) => string
  confirmRemoveView: (label: string) => string
  viewOptions: (label: string) => string
  viewModified: string
  saveViewChanges: string
  renameView: string
  defaultView: string
  setDefaultView: string
  unsetDefaultView: string
  onlyThisBrowser: string
}

/** Importing records from a file. */
type ImportLabels = {
  importTitle: (other: string) => string
  /** The group agents import rows through. */
  importTool: (other: string) => string
  importNoRows: string
  columnField: (column: string) => string
  skipColumn: string
  importReady: (valid: number, invalid: number, locale?: string) => string
  /** After a server's dry run: "2 to create, 1 to update". */
  importPlanned: (created: number, updated: number, locale?: string) => string
  importRows: (count: number, locale?: string) => string
  downloadErrors: string
  importing: (done: number, total: number, locale?: string) => string
  importSummary: (counts: ImportCounts, locale?: string) => string
  /** The values a rule leaves out of their rows: "2 values left out". */
  importLeftOut: (count: number, locale?: string) => string
  /** The same for one field, with its rows: "3, 5". */
  importLeftOutOf: (field: string, count: number, lines: string, locale?: string) => string
  line: string
  errorColumn: string
  importUnreadable: string
  sheet: string
}

/** What running an action, asking first and telling how it went say: a part of `DataLabels`, from `actionLabelsOf`. */
type ActionLabels = Pick<DataLabels, Exclude<keyof typeof actionEn, "refusals">> & {
  refusals: Pick<DataLabels["refusals"], keyof typeof actionEn.refusals>
}

type SessionLabels = {
  idleTitle: string
  /** `time` is what's left: "0:42". */
  idleCountdown: (time: string) => string
  staySignedIn: string
  signOut: string
  signIn: string
  email: string
  password: string
  emailRequired: string
  passwordRequired: string
  unknownAccount: string
  wrongCredentials: string
}

/** What `resourceHandler` answers a request it refuses or fails, in the request's language. */
type HandlerLabels = {
  /** A path deeper than one id. */
  noPath: string
  noRecord: string
  signedOut: string
  notAllowed: string
  notJson: string
  idChanged: string
  /** An update that moves a route param or the scope's key. */
  keyChanged: (key: string) => string
  notAFilter: (key: string) => string
  changed: string
  updateNeedsId: string
  createOnCollection: string
  removeById: string
  /** An unexpected error, whose own message stays on the server. */
  failed: string
}

/** The language switcher's name, and why a language can't be chosen. */
type LanguageLabels = {
  label: string
  unsupported: (code: string) => string
  onServer: string
}

/** The tenant switcher's name, and why a tenant can't be switched to or created. */
type TenantLabels = {
  label: string
  current: (name: string) => string
  create: string
  loading: string
  unknown: (name: string) => string
  cantSwitch: (name: string) => string
  cantCreate: string
  noCreate: string
  none: string
  failed: string
}

/** A saved view's sharing: who sees it, and why it can't be shared or changed. */
type ViewSharingLabels = {
  share: string
  shareView: (label: string) => string
  audience: string
  onlyYou: string
  everyone: string
  role: (name: string) => string
  team: (name: string) => string
  shared: string
  sharedWith: (names: string) => string
  notOwner: (label: string) => string
  cantShare: string
  cantShareWith: (name: string) => string
  signedOut: string
  noView: (id: string) => string
  localOnly: string
}

/** Each settings' own texts go under `settings.<key>` in the catalog: `title`, `fields`, `values`. */
type SettingsScreenLabels = {
  title: string
  saved: string
  reset: string
  /** A versioned save over a newer version. */
  changed: string
}

type EditConflictLabels = {
  title: (title: string) => string
  description: string
  field: string
  yours: string
  theirs: string
  original: string
  keepMine: string
  takeTheirs: string
  merge: string
  choice: (field: string) => string
  /** The alert over a stale save: "This product was changed by someone else." */
  changed: (one: string) => string
  /** What Reload does to the edit. */
  changedDescription: string
  reload: string
  saveAnyway: string
  /** Why a save has no record to write. */
  noRecord: string
  /** Why Save anyway has nothing to settle. */
  noConflict: string
  /** Why a conflict can't be settled while it saves. */
  saving: string
  /** Why a field can't be chosen: none by that key differs. */
  noField: (field: string) => string
  /** Why a side can't be chosen: it's `mine` or `theirs`. */
  noSide: (side: string) => string
}

/** Every feature's labels by its key in the catalog: `board.name` is `FeatureLabels["board"]["name"]`. */
type FeatureLabels = {
  flow: FlowLabels
  consent: ConsentLabels
  palette: PaletteLabels
  upload: UploadLabels
  lines: LinesLabels
  board: BoardLabels
  dashboard: DashboardLabels
  schedule: ScheduleLabels
  history: HistoryLabels
  thread: ThreadLabels
  series: SeriesLabels
  workflow: WorkflowLabels
  assignee: AssigneeLabels
  governance: GovernanceLabels
  work: WorkLabels
  editConflict: EditConflictLabels
  session: SessionLabels
  language: LanguageLabels
  tenant: TenantLabels
  viewSharing: ViewSharingLabels
  handler: HandlerLabels
  settingsScreen: SettingsScreenLabels
  notificationsScreen: NotificationsScreenLabels
  appearanceScreen: AppearanceScreenLabels
}

/**
 * What must happen before it runs: an agent's person says yes through the bridge's `allow` (a person's own press needs
 * none: the block confirms).
 */
type Requirement = {
  readonly kind: typeof Oversight.confirm
  readonly reason: string
}

type AllowedDecision = {
  readonly kind: typeof DecisionKind.allowed
}

type DeniedDecision = {
  readonly kind: typeof DecisionKind.denied
  readonly code: RefusalKind
  /** The sentence, in the app's language: never a catalog key. */
  readonly reason: string
  /** What decided: `<action>:can`, `<resource>:can`, or `server` for a 403. */
  readonly rule?: string | undefined
}

type ApprovalDecision = {
  readonly kind: typeof DecisionKind.needsApproval
  readonly requirements: readonly Requirement[]
  /** The first requirement's. */
  readonly reason: string
}

/** Whether something may run, from `check`, from a run's `ActionRefusedError`, from an agent's failed step and from a 403's body. */
type Decision = AllowedDecision | DeniedDecision | ApprovalDecision

/** A decision that stops a run. */
type Refused = DeniedDecision | ApprovalDecision

/** What a `can`, a session or a permission answers: `true` or `undefined` allow, `false` refuses, a string is the reason. */
type DecisionAnswer = boolean | string | Denial | Decision | undefined

/** An answer as a decision: `false` refuses with `fallback`; `rule` names what answered when the answer doesn't. */
declare function toDecision(answer: DecisionAnswer, fallback: string, rule?: string): Decision

/** One decision from several: the first denial wins, and confirmations add up. */
declare function combine(...decisions: Decision[]): Decision

/** How a refusal is worded: `DataLabels["refusal"]`. */
type RefusalWording = DataLabels["refusal"]

/**
 * What a `run` of your own throws when the backend took the call and a person decides it later (a 202): the result is
 * `pending` with `reason` as its message. The package's REST services throw it for a 202 themselves.
 */
declare class PendingError extends Error {
  name: string
}

/**
 * What a run throws when the backend did the work and its answer isn't what the action's `returns` says: `paths` are
 * the fields it couldn't read. Never retried: the result is `unreadable`, and the rows are read again.
 */
declare class UnreadableAnswerError extends Error {
  name: string
  readonly paths: readonly string[]
  constructor(message: string, paths: readonly string[])
}

/**
 * What a run throws when its decision isn't `allowed`. Its message is the sentence in the app's language and ends with
 * the `[refused:action]` or `[unavailable:action]` tag Eskais UI's `parseActionRefusal` reads; `decision` holds it in fields.
 */
declare class ActionRefusedError extends Error {
  name: string
  readonly action: string
  readonly decision: Refused
  /** `wording` defaults to the package's catalog in the app's language; pass `labels.refusal` to follow a layer's labels. */
  constructor(action: string, decision: Refused, wording?: RefusalWording)
  toJSON(): {
    action: string
    decision: Refused
    message: string
  }
}

/**
 * Reads a decision from what refused something: an `ActionRefusedError`, its JSON, a decision itself, a 403's
 * `ServiceFailure` or a body that carries one, an error caused by one, or an agent's failed step (`result.error`, its `message`, or the text). `undefined` for a failure that
 * isn't a refusal, like a label that names no component.
 */
declare function decisionOf(value: unknown): Decision | undefined

declare function httpServiceError(status: number, body: unknown, statusText?: string, headers?: Headers): ServiceError

declare function problemDetailError(response: Response): Promise<ServiceFailure>

type FlowLabels = {
  /** "Step 2 of 3". */
  progress: (step: number, total: number, locale?: string) => string
  finish: string
  restart: string
  resumed: (date: Date, locale?: string) => string
  firstStep: string
  lastStep: string
  busy: string
  unknownStep: (step: string) => string
  skippedStep: (step: string) => string
  /** When a step's guard refuses without a reason. */
  refused: string
  completed: string
}

/** `accept` wraps the document's name in `<link>…</link>`. */
type ConsentLabels = {
  accept: (document: string) => string
  required: (document: string) => string
  version: (version: string) => string
}

/** The audit log's texts, and how an agent acting for a person is named. */
type GovernanceLabels = {
  /** An agent with no name of its own. */
  agent: string
  auditLog: string
  auditEmpty: string
  /** A sink that writes but can't list. */
  auditNotListed: string
  /** An `AuditOutcome` in words. */
  outcome: (outcome: string) => string
  outcomeFilter: string
  anyOutcome: string
  actorFilter: string
  anyone: string
  people: string
  agents: string
  searchLog: string
  loadMore: string
  /** What stands for a secret value. */
  redacted: string
  input: string
}

/** `GovernanceLabels` in a locale; `useLabels(governanceLabelsOf)` reads it in the layer's. */
declare const governanceLabelsOf: LabelsOf<GovernanceLabels>

type HistoryLabels = {
  /** The timeline's heading and the record page's tab. */
  title: string
  /** The row action that opens it. */
  view: string
  /** The dialog's title: "History of Acme". */
  of: (title: string) => string
  empty: string
  loadMore: string
  /** Why the session can't see it, when its rule refused with no reason. */
  notAllowed: string
  created: string
  updated: string
  removed: string
  /** A revision with no actor. */
  someone: string
  /** What an entry did, in a sentence: "Ana Ruiz changed Status and Total". */
  entry: (kind: string, actor: string, fields: string) => string
  /** What was done, after who did it: "Ana Ruiz" and "approved it". */
  did: (actor: string, did: string) => string
  /** An entry's sentence with the step it was done in: "Ana Ruiz approved it (Finance)". */
  atStep: (entry: string, step: string) => string
  /** An entry's sentence with what the person wrote: "Leo Gil rejected it: the receipt is missing". */
  withReason: (entry: string, reason: string) => string
  /** "Status: Draft → Paid". */
  change: (field: string, before: string, after: string) => string
  /** A changed field whose values never show (a password). */
  hidden: (field: string) => string
  /** The change table's columns, and what stands for a hidden value in it. */
  field: string
  before: string
  after: string
  hiddenValue: string
  /** A row of a list, by its id: "Lines #7". */
  row: (field: string, id: string) => string
  /** A field inside a row: "Quantity (Lines #7)". */
  inRow: (field: string, row: string) => string
  rowAdded: (row: string) => string
  rowRemoved: (row: string) => string
  /** The toggle that shows an entry's changes. */
  changes: (count: number, locale?: string) => string
  /** An entry that changed no field the page shows. */
  noChanges: string
  reason: (reason: string) => string
  /** Why `show` can't open an entry. */
  noEntry: (entry: string) => string
  /** Why `loadMore` can't run. */
  noMore: string
}

type LinesLabels = {
  /** "Line 2". */
  line: (line: number) => string
  /** The button under the lines. */
  add: string
  remove: (line: number) => string
  moveUp: (line: number) => string
  moveDown: (line: number) => string
  total: string
  empty: string
  /** Announced after a move. */
  moved: (line: number, to: number) => string
  readOnly: string
  noLine: (line: string) => string
  first: (line: number) => string
  last: (line: number) => string
}

/** What the notification bell, its page and its preferences say; each inbox's own words go under `notifications.<id>`. */
type NotificationsScreenLabels = {
  title: string
  /** The bell's name while it has some to show: "Notifications, 3 new". */
  bell: (count: number, locale?: string) => string
  /** A count past the badge's room: "99+". */
  overflow: (count: number, locale?: string) => string
  inbox: string
  archived: string
  empty: string
  archivedEmpty: string
  unread: string
  open: string
  markSeen: string
  markRead: string
  markUnread: string
  markAllRead: string
  archive: string
  unarchive: string
  snooze: string
  remove: string
  removeAll: string
  /** The delete confirmation's title: "Delete this notification?", "Delete 3 notifications?". */
  removeTitle: (count: number, locale?: string) => string
  /** "Delete everything in Archived?". */
  removeAllTitle: (box: string) => string
  /** What the delete confirmation warns, and what an agent shows a person before confirming. */
  removeWarning: string
  /** Why an act the backend lacks refuses: "archive isn't available: the backend doesn't support it". */
  unsupported: string
  laterToday: string
  tomorrow: string
  nextWeek: string
  /** The row menu's name: "More for Invoice 7 paid". */
  more: (title: string) => string
  mute: (kind: string) => string
  viewAll: string
  loadMore: string
  reconnecting: string
  noLink: string
  cantMute: string
  all: string
  kinds: string
  /** "3 selected". */
  selected: (count: number, locale?: string) => string
  preferences: {
    toasts: string
    muted: string
    notKinds: string
    notBoolean: string
  }
}

/** What the app's command palette and its global search say. */
type PaletteLabels = {
  title: string
  placeholder: string
  commands: string
  searching: string
  /** "Nothing matches “acme”". */
  noResults: (text: string) => string
  searchFailed: string
  /** The palette's group for agents: `search` and `run`. */
  tool: string
  /** The group whose `run` waits for a person's approval: the destructive commands. */
  confirmTool: string
  /** Why the other group refuses a command, and where it runs: `tool` is that group's name. */
  needsApproval: (tool: string) => string
  needsNoApproval: (tool: string) => string
}

/** A slot or a booking as its name reads it: times in the locale's clock, the column's label if the day has columns. */
type ScheduleCellText = {
  start: string
  end: string
  column: string | undefined
}

type ScheduleLabels = {
  previousDay: string
  nextDay: string
  /** Names the column of times. */
  time: string
  /** A free slot's name: "Room A, 9:00 to 9:30, free". */
  free: (slot: ScheduleCellText) => string
  /** A slot no one may take, like one in the past. */
  unavailable: (slot: ScheduleCellText) => string
  /** A booking's name: "Team sync, Room A, 9:00 to 10:00". */
  booking: (
    booking: ScheduleCellText & {
      title: string
    },
  ) => string
}

type SeriesLabels = {
  /** The recurrence field's frequency select, and its choices. */
  frequency: string
  never: string
  daily: string
  weekly: string
  /** How the series ends, and its two ends. */
  ends: string
  until: string
  count: string
  /** The end day's and the number of dates' fields. */
  untilDate: string
  times: string
  /** Under the field: "6 dates, the last on 30 Dec 2026". */
  summary: (count: number, last: string, locale?: string) => string
  /** Over the taken dates a create was refused for. */
  conflicts: (count: number, locale?: string) => string
  /** Retries without them. */
  skip: string
  /** After a series create: "4 saved; 2 dates skipped". */
  created: (count: number, skipped: number, locale?: string) => string
  /** `SeriesScope`'s words, for an act on one record of a series. */
  scope: {
    single: string
    following: string
    all: string
  }
}

/** `params` are the values a code's message takes: `{ min: 8 }` for `min_length`. */
type ServiceFieldError = {
  path: string
  message: string
  code?: string
  params?: Readonly<Record<string, unknown>>
}

type ServiceError = {
  kind: ServiceErrorKind
  message: string
  retryable: boolean
  fields?: readonly ServiceFieldError[]
  current?: unknown
  status?: number
  cause?: unknown
  /** Set when the transport says more than `kind`. */
  reason?: ErrorReason
  /** The backend's own code, which `defineErrors({ codes })` words and classifies. */
  code?: string
  /**
   * The backend's words for a person, from a response body's `detail`, `message` or `error.message`; never a status
   * line or a transport's text. `defineErrors` shows it unless `messageSource` is `catalog`.
   */
  serverMessage?: string
  /** When it may run again, as an epoch in ms, from `Retry-After` or a body's `retryAfter`. */
  retryAt?: number
}

/** `toServiceError` reads its `error` back unchanged. */
declare class ServiceFailure extends Error {
  name: string
  readonly error: ServiceError
  readonly kind: ServiceErrorKind
  readonly retryable: boolean
  readonly status: number | undefined
  readonly fields: readonly ServiceFieldError[] | undefined
  constructor(error: ServiceError)
}

declare function serviceError(
  kind: ServiceErrorKind,
  message: string,
  extra?: Partial<Omit<ServiceError, "kind" | "message">>,
): ServiceError

/** A service's writes, each refusing as `forbidden` where the service has none. */
declare function writesOf<T, Id, F, Create, Update>(
  service: ResourceService<T, Id, F, Create, Update>,
): Required<Pick<ResourceService<T, Id, F, Create, Update>, ServiceWrite>>

type ThreadLabels = {
  /** The conversation's name. */
  title: string
  /** Its name beside a record: "Conversation on Order 1042". */
  of: (title: string) => string
  empty: string
  /** Reads older messages. */
  loadMore: string
  /** The composer's kinds, and the switch between them. */
  reply: string
  note: string
  kind: string
  /** Names the text field. */
  message: string
  replyPlaceholder: string
  notePlaceholder: string
  /** The submit button, per kind. */
  sendReply: string
  addNote: string
  /** Marks a note in the conversation. */
  internal: string
  /** A message with no author. */
  someone: string
  /** Why the session can't read the conversation, when its rule refused with no reason. */
  notAllowedRead: string
  /** Why the session can't post a kind, when its rule refused with no reason. */
  notAllowed: string
  /** Why a post can't run. */
  emptyMessage: string
  /** Why `loadMore` can't run. */
  noMore: string
}

type WorkflowLabels = {
  /** A transition's default label: "Move to Shipped". */
  to: (state: string) => string
  /** The parametrised move's label and the transitions menu's button. */
  change: string
  /** `from` is already joined: "Pending or Paid". */
  notFrom: (transition: string, from: string, state: string) => string
  same: (state: string) => string
  final: (state: string) => string
  noPath: (state: string, to: string) => string
  unknown: (state: string) => string
}

type AssigneeLabels = {
  me: string
  unassigned: string
  assignToMe: string
  assigned: string
  alreadyYours: string
  signedOut: string
}
```

<!-- /reference -->

## 3. Services

A service is a `ResourceService`. The package ships adapters for the common backends and one in memory; anything else is an object with the contract's methods.

```ts
import { memoryService, restService } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

export const orderService = restService<Order, number>("/api/orders", { batch: true })
export const invoiceService = springService<Invoice, string>("/api/invoices", { springFilter: true })
export const demoOrders = memoryService(orderSchema, { count: 200, latency: [80, 400], versioned: true })
```

### 3.1 `restService`

`restService(base, options)` speaks plain REST: `GET /x?page=&size=&sort=`, `GET /x/:id`, `POST /x`, `PATCH /x/:id` (or `PUT`, `updateMethod`) and `DELETE /x/:id`.

- Pages by number (from 1 by default, `pageBase: 0` for zero-based) or by cursor (`position: PagePositionKind.cursor`); every parameter name can change (`params`).
- `session.token()` goes as `Authorization: Bearer …`, a body as `Content-Type: application/json` and a keyed write's `idempotencyKey` as `Idempotency-Key`, unless `headers` says otherwise: a header from `headers` replaces the built-in one whatever its case (`Content-Type`), except `Authorization`, which is the token's alone and never goes from `headers` (a warning in development says so). A custom `fetch` gets them as a `Headers`.
- `include` goes as `?include=a,b` (`includeParams` changes or drops it); `filterParams` and `sortStyle` shape the rest of the query, `read` the answer: without it, an array, or the rows in `items`, `data` or `content` and how many there are in `total`, `totalElements` or `meta.total`.
- `query` takes a `defineQueryCodec` for the whole list query: each filter's name and value, the search's name, the sort syntax and aliases, and the page's names and first number (3.7). `paths.list` reads lists from another path than the records and writes (`/api/products/search/filter`, 3.6).
- `batch` reads `getMany` as `GET /x?ids=1&ids=2`, `size` ids per request; `bulkByQuery` deletes by filter in one call; `restore` posts `{ ids }` to `/x/restore`.
- `version` sends a record's version back as `If-Match` or a body field (see [Version transport](#36-version-transport)). A version a resource's `concurrency` passes goes as `If-Match` without it, and a 412 to a write that sent one is an `ErrorReason.editConflict`.
- RFC 9457 problems, Spring validation and JSON:API errors become `ServiceError`s with their fields; `errorFormat` picks a preset for a backend's own shape (see [Error formats](#35-error-formats)) and `mapError` adjusts the result.
- `paths` gives an operation its own path when it isn't the base: `list`, `count`, `create`, and `get`, `update` and `remove`, each a base the id is appended to or a function of the id. `count` is only there when its path is: a `GET` with the filter's parameters and the search that answers a number, `{ count }`, `{ total }`, `{ totalElements }` or `{ meta: { total } }`.
- A collection under a parent: a `{name}` in the base or a path is filled from the filter (`list`, `count`, a delete or restore by query) or from the body (`create`), and that value leaves the query and the body. `list`, `count` and `create` also take a function of the filter or the body, and `get`, `update` and `remove` a path with `{id}` in it. A path whose value is missing fails as an `ErrorReason.validation` that names it, before any request, and so does a value or an id that is `.` or `..`, which would climb out of the collection. A batch read and a restore by ids have no filter to fill a `{name}` from: give them `paths.getMany` and `paths.restore`. With a resource's `scope` ([8.1](#81-defineresource)), the filter always carries the parent's id.

```ts
export const taskService = restService<Task, number, TaskFilter, TaskInput>("/api/projects/{projectId}/tasks", {
  batch: true,
  paths: { get: "/api/tasks", update: "/api/tasks", remove: "/api/tasks", getMany: "/api/tasks" },
})
// list({ filter: { projectId: 7, status: "todo" } }) → GET /api/projects/7/tasks?status=todo
// create({ projectId: 7, title: "Copy" })           → POST /api/projects/7/tasks { "title": "Copy" }
// get(12)                                           → GET /api/tasks/12
```

```ts
import { restService } from "@eskais/app-sdk"

export const productService = restService<Product, number>("/api/products", {
  paths: { list: "/api/products/search/filter", count: "/api/products/search/count" },
})
```

### 3.2 `springService`

`springService(base, options)`, from `@eskais/app-sdk/spring` with `springFilter`, `springParams` and `springErrors`, is `restService` for Spring Data: `Pageable` parameters (`?page=0&size=25&sort=name,asc`), a `Page<T>` or `PagedModel` answer, or `Slice<T>` with `slice: true` (no total, only whether more follow). The filter goes as data-binder parameters (`springParams`: a list repeats its parameter, a nested record goes by dotted path) or as one spring-filter expression in `?filter=` (`springFilter: true`, or your own function). Relations go as `?projection=`. `ProblemDetail` and Bean Validation errors become field errors, with a constraint violation's method and argument dropped (`create.arg0.email` is `email`, `fieldPath` changes it).

### 3.3 `memoryService`

`memoryService(schema, options)` keeps rows in memory, for tests, documentation, mockups and prototypes. Without `rows` it generates `count` rows (50) from the schema with a seeded `Rng` (`seed`, `generate` per field), so the same seed gives the same data. `latency` delays every call, `failRate` fails that share of calls with a retryable server error, `versioned` and `softDelete` turn on conflicts and restore, and `expand` adds computed fields on every read without storing them. It filters, searches, sorts and pages with `applyQuery`. `rows()` reads what it holds and `reset()` starts over.

### 3.4 `readOnlyService` and `fromPageSource`

- `readOnlyService(service)` takes a `ReadService` (`capabilities`, `list`, `get`, and `count`, `getMany` or `export` if it has them): a third-party API, a report, a log. Its resource refuses every write with `capabilities.readOnly`'s reason, so the buttons don't show and an agent's step fails saying so; a write that reaches the service anyway throws a `forbidden` `ServiceError`. With `get` alone it's one record at its own path: `navItem(resource)` links to `/<key>`, which `NavScreen` shows as the record's page read with `get("")`, and asks the session for `get`.
- `fromPageSource(source, crud)` turns an existing Eskais UI `PageSource` into a service, adding `get` and whichever writes `crud` has.

### 3.5 Error formats

`errorFormat` says how a backend writes its errors. The presets read these bodies, and keep `code`, `status`, `retryAt` and a conflict's `current` like the default:

| `ErrorFormat` | Errors                                        | Validation                                                        | Stale write                                        | Missing version                            |
| ------------- | --------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------ |
| `auto`        | RFC 9457 problems, `{ message }`, JSON:API    | `errors`, `fieldErrors`, `fields`, `invalid-params`, `violations` | 412, or a 409 with `current`, to a versioned write | a `server` error                           |
| `rest`        | `{ message, code }`; 429 with `Retry-After`   | 422 `{ message, code, errors: [{ field, code, message }] }`       | 409 `version_conflict` with `current`, or 412      | 428: a `conflict`, `precondition_required` |
| `spring`      | `{ timestamp, status, error, message, path }` | 400 `{ errors: [{ entity, property, invalidValue, message }] }`   | 412 (`precondition_failed`), read again            | 428: a `conflict`, `precondition_required` |

- `auto` is the default and stays as it was. The presets also give every field its form path: `lines[2].quantity` is `lines.2.quantity`, the name of line 2's quantity in `ResourceForm`.
- A preset sets the `code` a status means when the body has none, so the catalog can word it: `errors.codes.precondition_required`.
- Every format also reads the same keys under `error`: `{ error: { code, message, fields: { name: "…" }, current } }` gives the code, the server's sentence, each field's error and a conflict's record.
- `restErrors` and `springErrors` are the parsers; `errorFormat` also takes your own `ErrorParser`, a function of `{ status, body, statusText, headers }`.
- `createBackendClient` takes the same `errorFormat`, so a backend's shape is one parser for its services, its `backend.get`/`put` calls and the actions that run them. `defineErrors`' `adapters` are for what isn't an HTTP answer (a Firebase error, a thrown `Response`): a failed status is already a `ServiceError` by then.

```ts
import { ErrorFormat, ifMatchVersion } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

export const products = springService<Product, number>("/api/products", {
  errorFormat: ErrorFormat.spring,
  version: ifMatchVersion(),
  paths: { list: "/api/products/search/filter" },
})
```

### 3.6 Version transport

`version` is a `VersionTransport`: where the version is read (`read`: the response's `ETag` or the row's `field`), how it goes back (`send`: `If-Match` or the body `field`), and how a stale write comes back (`conflict`):

- `ifMatchVersion(options)`: `If-Match` with the `ETag` a read answered, and a 412 (`VersionConflict.precondition`) that the form answers by reading the record again. `read: VersionRead.field` sends the row's `field` instead, and `quote: true` sends it as `"3"`, as Spring Data REST's `ETag`.
- `bodyVersion(field, options)`: the row's `field` goes back in the body, and a 409 carries the server's record in `current` (`current` names another field).
- Without `conflict`, a 412 or a 409 that carries the record is stale, as before.

Either way the write rejects with an `EditConflict`, and `ResourceForm`'s conflict dialog shows it (see [Edit conflicts](#84-edit-conflicts)).

```ts
import { bodyVersion, ErrorFormat, restService } from "@eskais/app-sdk"

export const tasks = restService<Task, number>("/api/tasks", {
  errorFormat: ErrorFormat.rest,
  version: bodyVersion("version"),
})
```

| Backend                                 | Service         | `errorFormat` | `version`          | `paths`                                     |
| --------------------------------------- | --------------- | ------------- | ------------------ | ------------------------------------------- |
| Plain REST, `{ items, total }`, 1-based | `restService`   | `rest`        | `bodyVersion()`    | none, or a nested collection's (`create`)   |
| Spring Data REST                        | `springService` | `spring`      | `ifMatchVersion()` | `list` at `/search/…` when it filters there |
| An RFC 9457 API, `resourceHandler`      | `restService`   | `auto`        | `ifMatchVersion()` | none                                        |

<!-- reference . services -->

```ts
/**
 * How a create or update body goes: `json`, or `multipart` (`multipart/form-data`) with the record as a JSON part and
 * each `File` or `Blob` value, or list of them, as a part under its field's key: Spring's `@RequestPart` DTO plus
 * `MultipartFile` in one request.
 */
declare const BodyEncoding: {
  readonly json: "json"
  readonly multipart: "multipart"
}
type BodyEncoding = (typeof BodyEncoding)[keyof typeof BodyEncoding]

type PageSourceCrud<T, Id, F> = {
  get(id: Id, context: CallContext): Promise<T>
  create?(input: Partial<T>, context: CallContext): Promise<T>
  update?(
    id: Id,
    patch: Partial<T>,
    context: CallContext & {
      version?: Version | undefined
    },
  ): Promise<T>
  remove?(target: Target<Id, F>, context: CallContext): Promise<void>
  restore?(target: Target<Id, F>, context: CallContext): Promise<void>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  versionOf?(row: T): Version | undefined
}

declare function fromPageSource<T, Id = string, F = Record<string, unknown>>(
  source: PageSourceLike<
    T,
    F & {
      q?: string | undefined
    }
  >,
  crud: PageSourceCrud<T, Id, F>,
): ResourceService<T, Id, F>

declare const HttpMethod: {
  readonly get: "GET"
  readonly post: "POST"
  readonly put: "PUT"
  readonly patch: "PATCH"
  readonly delete: "DELETE"
}
type HttpMethod = (typeof HttpMethod)[keyof typeof HttpMethod]

/** `Given` is a row as `rows` writes it, which the functions get: its status is one of theirs, not any text. */
type MemoryServiceOptions<T, Given = T> = {
  /** Default 1. */
  seed?: number
  /** Default 50. */
  count?: number
  rows?: readonly T[]
  generate?: RowGenerators
  /** In ms, or a range to pick from. */
  latency?: number | readonly [min: number, max: number]
  /** From 0 to 1: the share of calls that fail with a retryable server error. */
  failRate?: number
  /**
   * `versionOf` reads a version from the copy it's given, made from the record's content as it was read, so a write
   * from a copy read before someone else's save is an `ErrorReason.editConflict`.
   */
  versioned?: boolean
  softDelete?: boolean
  /** Runs on every read; what it adds is never stored. */
  expand?: (row: Given) => T
  introspect?: Introspect
  /** A fixed date by default. */
  now?: Date
  /** The field with each record's id when it isn't `"id"`, for a service no resource holds: a resource says its own. */
  idField?: string
  /**
   * What a page says over every row that matches its filter and search, for a resource with a `summary`:
   * `(rows) => ({ amount: sumOf(rows) })`.
   */
  summary?: (rows: readonly Given[], query: Query<Record<string, unknown>>) => unknown
  /** The endpoints the actions' `request`s call, by their path: `{ "{id}/approve": () => ({ status: "approved" }) }`. */
  requests?: Readonly<Record<string, MemoryRequest<Given>>>
}

/**
 * What an endpoint of the backend would do, for an action's `request`: with a row, the changes it saves (the answer is
 * the record with them); without one, or for a request with `returns`, the answer itself. Throw a `ServiceFailure` to
 * refuse it.
 */
type MemoryRequest<T> = (body: Readonly<Record<string, unknown>>, row: T | undefined) => unknown

type MemoryService<T, Id> = WritableService<T, Id> & {
  rows(): T[]
  reset(): void
}

/**
 * A backend in memory, for a demo or a test: `service: memoryService({ rows })` holds the records the resource's fields
 * say. A schema first is for one that no resource holds yet.
 */
declare function memoryService<const R extends object = never>(
  options?: Omit<MemoryServiceOptions<RowOf<NoInfer<R>>, GivenOf<NoInfer<R>>>, "rows"> & {
    rows?: readonly R[]
  },
): RowsInMemory<R>
declare function memoryService<T, Id = IdOf<T>>(options?: MemoryServiceOptions<NoInfer<T>>): MemoryService<T, Id>
declare function memoryService<T, Id = IdOf<T>>(
  resource:
    | StandardSchema<unknown, T>
    | {
        schema: StandardSchema<unknown, T>
      },
  options?: MemoryServiceOptions<NoInfer<T>>,
): MemoryService<T, Id>

/** A service's reads: `list`, `get` or both. `capabilities` says how `list` pages: by page number by default. */
type ReadService<T, Id = string, F = Record<string, unknown>> = {
  capabilities?: ResourceCapabilities | undefined
  list?: ListOf<T, F> | undefined
  get?: GetOf<T, Id> | undefined
  count?(filter: F, context: CountContext): Promise<number>
  getMany?(ids: readonly Id[], context: CallContext): Promise<T[]>
  export?: ResourceService<T, Id, F>["export"]
  aggregate?(query: AggregateQuery<F>, context: CallContext): Promise<AggregateResult>
  /** An action's `request` still goes: the records change by their actions only. */
  request?: ResourceService<T, Id, F>["request"]
  versionOf?(row: T): Version | undefined
  readonly wire?: RestWire | undefined
}

/** A service with no writes: its resource refuses `create`, `update`, `remove`, `restore` and `import`. */
type ReadOnlyService<T, Id = string, F = Record<string, unknown>> = ServiceReads<T, Id, F>

/** A service that only gets: its resource is a record, and a block that lists doesn't take it. */
type UnlistedService<T, Id = string, F = Record<string, unknown>> = ReadOnlyService<T, Id, F> & {
  readonly unlisted: true
}

/**
 * A service that reads, with `list`, `get` or both. Its resource refuses `create`, `update`, `remove`, `restore` and
 * `import` with `capabilities.readOnly`'s reason; without `list` it's a record that `ResourceTable` doesn't take, and
 * a read it lacks throws a `forbidden` `ServiceError`.
 */
declare function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F> & {
    list: ListOf<T, F>
  },
): ReadOnlyService<T, Id, F>
declare function readOnlyService<T, Id = string, F = Record<string, unknown>>(
  service: ReadService<T, Id, F> & {
    list?: undefined
    get: GetOf<T, Id>
  },
): UnlistedService<T, Id, F>

/** How a REST adapter reaches the backend: the same in `restAuditSink`, `restViews` and the feeds. */
type RestClientOptions = {
  /** The app's backend client: its `baseUrl`, headers, credentials and error reading. `fetch` goes unused with one. */
  backend?: Backend | undefined
  fetch?: typeof fetch | undefined
  /** Sent with every call, but `Authorization`: that is the app's token's (`defineApp({ token })`) alone. */
  headers?: ((context: CallContext) => Record<string, string> | Promise<Record<string, string>>) | undefined
  /** How the backend writes errors: `ErrorFormat.auto` by default. */
  errorFormat?: ErrorFormat | ErrorParser | undefined
  /**
   * The app's `defineTenant(…)`: each request carries the session's tenant as its `send` says, and one without an
   * active tenant fails as forbidden before it leaves.
   */
  tenant?: Pick<AnyTenant, "send"> | undefined
}

/** How a feed under one record (its revisions, its messages) reaches the backend, and how it pages. */
type RestFeedOptions = RestClientOptions & {
  /** Reads by cursor (`nextCursor`) rather than by page number. */
  cursor?: boolean
  /** Default 1. */
  pageBase?: 0 | 1
  params?: {
    page?: string
    size?: string
    cursor?: string
  }
}

/**
 * A path per operation, over the service's base: a list read from a search endpoint, writes to the collection. A
 * `{name}` in a path, or in the base, is filled from the filter (list, count, a delete by query) or the body
 * (create) and leaves the query and the body: `"/api/projects/{projectId}/tasks"`.
 */
type OperationPaths<Id, F = Record<string, unknown>, Create = unknown> = {
  list?: string | ((filter: F) => string)
  /** `GET` with the filter's parameters, answering a number, or `{ count }`, `{ total }`, `{ totalElements }` or `{ meta: { total } }`. */
  count?: string | ((filter: F) => string)
  create?: string | ((input: Create) => string)
  /**
   * A base the id is appended to (`/api/products` → `/api/products/7`), a path with `{id}` in it, or the record's
   * whole path.
   */
  get?: string | ((id: Id) => string)
  update?: string | ((id: Id) => string)
  remove?: string | ((id: Id) => string)
  /** Where `batch` reads `?ids=`: a base with a `{name}` has no filter to fill it from, so it needs its own path. */
  getMany?: string
  /** The whole path `restore` posts to (`/x/restore` by default); a restore by ids fills no `{name}`. */
  restore?: string
}

type RestServiceOptions<T, F, Id = unknown, Create = Partial<T>> = {
  fetch?: typeof fetch
  /**
   * Each replaces the built-in header of the same name, whatever its case: a body's `Content-Type: application/json`
   * and a write's `Idempotency-Key`. Never `Authorization`: that is the app's token's (`defineApp({ token })`) alone.
   * `fetch` gets them as a `Headers`.
   */
  headers?: (context: CallContext) => Record<string, string> | Promise<Record<string, string>>
  position?: PagePositionKind
  /** Default 1. */
  pageBase?: 0 | 1
  /** `include` carries the relations to embed: `?include=customer,tags`. */
  params?: {
    page?: string
    size?: string
    sort?: string
    search?: string
    cursor?: string
    before?: string
    include?: string
  }
  /** `?include=a,b` by default; `false` sends nothing. */
  includeParams?: false | ((include: readonly string[]) => Record<string, string>)
  filterParams?: (filter: F) => Record<string, unknown>
  sortStyle?: (field: string, direction: SortDirection) => string
  /**
   * The list's query grammar (`defineQueryCodec`): each filter's name and value, the search, the sort syntax and
   * aliases (a field and direction in two params with `SortSyntax.pair`), and the page's params and first number, or
   * `offset` and `limit` with `PageStyle.offset`. It replaces `pageBase`, `sortStyle` and the page, size, sort and
   * search names in `params`; `filterParams` runs before it.
   */
  query?: QueryCodec<F>
  /**
   * The answer as a page, for one of another shape. Without it: an array, or the rows in `items`, `data` or `content`
   * and how many there are in `total`, `totalElements` or `meta.total`.
   */
  read?: (raw: unknown, response: Response) => Page<T>
  /** Default `PATCH`. */
  updateMethod?: typeof HttpMethod.patch | typeof HttpMethod.put
  /**
   * `BodyEncoding.json` by default, which refuses a body holding a file with a validation error on its field rather
   * than send it as `{}`. `BodyEncoding.multipart` sends creates and updates as `multipart/form-data`.
   */
  body?: BodyEncoding
  /** The JSON part's name with `BodyEncoding.multipart`: `data` by default. */
  dataPart?: string
  /**
   * Sent back on updates and deletes as `If-Match`, or as `field` in the body (`ifMatchVersion`, `bodyVersion`). A
   * version a resource's `concurrency` passes goes as `If-Match` without it. A 412, or a 409 carrying the record, to
   * a write that sent one is an `ErrorReason.editConflict`. The version is the row's own `field`, or the `ETag` of the
   * response it came in; a copy of that row (the cache makes them) has the last `ETag` read for its `id`.
   */
  version?: VersionTransport
  /** How the backend writes errors: `ErrorFormat.auto` by default, a preset, or your own parser. */
  errorFormat?: ErrorFormat | ErrorParser
  /** Each operation's path when it isn't the base. */
  paths?: OperationPaths<Id, F, Create>
  total?: TotalKind
  maxPageSize?: number
  /** `DELETE /x?…` with the filter instead of one call per id. */
  bulkByQuery?: boolean
  /** `GET /x?ids=1&ids=2`; `size` is the most ids per request. */
  batch?:
    | boolean
    | {
        param?: string
        size?: number
      }
  /** The server has `POST /x/restore` with `{ ids }`. */
  restore?: boolean
  /**
   * The server computes metrics: `GET /x?aggregate={"fn":"sum","field":"total"}` with the filter's parameters answers
   * `{ value, count, groups?, series? }`, as the OpenAPI contract says. Without it `defineMetric` reads the rows.
   */
  aggregate?: boolean
  mapError?: (error: ServiceError) => ServiceError
  /**
   * The app's `defineTenant(…)`: every request carries the session's tenant as its `send` says (the `X-Tenant-Id`
   * header by default, a `{tenant}` placeholder in the base and paths, or a query parameter), and a request without
   * an active tenant fails as forbidden before it leaves.
   */
  tenant?: Pick<AnyTenant, "send"> | undefined
}

/**
 * `GET /x?page=&size=&sort=`, `GET /x/:id`, `POST /x`, `PATCH /x/:id` and `DELETE /x/:id`. RFC 9457 problem details,
 * Spring validation and JSON:API errors become `ServiceError`s with their fields. `Create` and `Update` are the
 * bodies `POST` and `PATCH`/`PUT` send, partial rows by default.
 */
declare function restService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>>(
  base: string,
  options?: RestServiceOptions<T, F, Id, Create>,
): WritableService<T, Id, F, Create, Update>

/** How a service calls the backend: the base and options it was made with, which the OpenAPI contract describes. */
type RestWire = {
  readonly base: string
  readonly options: AnyRestServiceOptions
  /** Spring Data's page; `slice` has no total. */
  readonly spring?:
    | {
        readonly slice: boolean
      }
    | undefined
  /** The service's own calls: one spread into another whose `get` maps the rows answers a `request` unmapped. */
  readonly own?: AnyService | undefined
}

/** The same for a feed under one record: its revisions, its messages. */
type RestFeedWire = {
  readonly url: (id: any) => string
  readonly options: RestFeedOptions
}

type Rng = {
  /** A number in [0, 1). */
  next(): number
  /** An integer in [min, max], both included. */
  int(min: number, max: number): number
  pick<T>(values: readonly T[]): T
  bool(probability?: number): boolean
}
```

<!-- /reference -->

<!-- reference /spring services -->

```ts
/** Spring Data's `Page<T>`, or the `PagedModel` that `VIA_DTO` serialization writes (`page: {…}`). */
type SpringPage<T> = {
  content: T[]
  totalElements?: number
  totalPages?: number
  number?: number
  size?: number
  first?: boolean
  last?: boolean
  hasNext?: boolean
  page?: {
    size?: number
    number?: number
    totalElements?: number
    totalPages?: number
  }
}

type SpringServiceOptions<T, F, Id = unknown, Create = Partial<T>> = Omit<
  RestServiceOptions<T, F, Id, Create>,
  "pageBase" | "position" | "read" | "sortStyle" | "total" | "includeParams"
> & {
  /** A `Slice<T>` backend: no total, only whether another slice follows. */
  slice?: boolean
  select?: (raw: unknown) => unknown
  /**
   * One spring-filter expression in `?filter=` instead of a parameter per field; `true` writes it with `springFilter`.
   */
  springFilter?: boolean | ((filter: F) => string | undefined)
  /** By default a constraint violation's method and argument are dropped: `create.arg0.email` is `email`. */
  fieldPath?: (path: string) => string
  /** `?projection=customer,tags` by default; `false` sends nothing. */
  projection?: false | ((include: readonly string[]) => Record<string, string>)
}

/**
 * A value is `field : 'x'`, a list `field in ['a', 'b']`, a range (`{ from, to }`, `{ min, max }`) `field >: a and
 * field <: b`, a nested record `country.code : 'ES'`.
 */
declare function springFilter(filter: unknown): string | undefined

/**
 * A list repeats its parameter (`status=a&status=b`), a nested record goes by dotted path (`createdAt.from=…`), a date
 * as ISO text.
 */
declare function springParams(filter: unknown, prefix?: string): Record<string, unknown>

/**
 * Spring Data's `Pageable` (`?page=0&size=25&sort=name,asc`), a `Page<T>`, `PagedModel` or (with `slice`) `Slice<T>`
 * answer, and `ProblemDetail` and Bean Validation errors as `ServiceError`s with their field errors.
 */
declare function springService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>>(
  base: string,
  options?: SpringServiceOptions<T, F, Id, Create>,
): WritableService<T, Id, F, Create, Update>
```

<!-- /reference -->

### 3.7 Query grammars: `defineQueryCodec`

A list's query has two directions: the browser's URL, which a spec fixes, and the backend's request, which a contract fixes. They rarely match (`assignee=me` against `assigneeId=me`, `sort=-sla` against `sort=slaDueAt,asc`, page 1 against page 0), and neither has to be App SDK's own. `defineQueryCodec(grammar)` declares one direction; the view takes the URL's as `codec`, the services and `resourceHandler` take the backend's as `query`, and the state in between stays the app's own.

```ts
import { defineQueryCodec, flagParam, QueryPreset, SortSyntax } from "@eskais/app-sdk/auth"
import { restService } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

// Support tickets, plain REST: /tickets?assignee=me&sort=-sla&page=2
export const ticketsUrl = defineQueryCodec<TicketFilter>({
  sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } },
})
// asks /api/tickets?assigneeId=me&sort=slaDueAt,desc&size=20&page=2
export const ticketService = restService<Ticket, number, TicketFilter>("/api/tickets", {
  query: defineQueryCodec<TicketFilter>({ preset: QueryPreset.rest, params: { assignee: { name: "assigneeId" } } }),
})

// Inventory on Spring Data REST: /products?lowStock=1&sort=-price&page=3
export const productsUrl = defineQueryCodec<ProductFilter>({
  sort: { syntax: SortSyntax.signed },
  params: { lowStock: flagParam() },
})
// asks /api/products/search/filter?lowStock=true&sort=unitPrice,desc&size=20&page=2 and reads { content, page }
export const productService = springService<Product, number, ProductFilter>("/api/products", {
  paths: { list: "/api/products/search/filter" },
  query: defineQueryCodec<ProductFilter>({
    preset: QueryPreset.spring,
    sort: { aliases: { unitPrice: "price", stockOnHand: "onHand" } },
  }),
})
```

- `preset` sets the sort syntax and the first page: `QueryPreset.app` (the default, App SDK's own: `sort=name.asc,price.desc`, pages from 1), `QueryPreset.rest` (`sort=name,asc&sort=price,desc`, pages from 1) or `QueryPreset.spring` (the same, pages from 0, as `springService` always sent). Search is `q`, page `page` and size `size` in every preset; `search`, `page: { name, size, base }` and `sort: { name, syntax, aliases, repeat }` change them.
- `SortSyntax.dotted` writes `name.asc`, `SortSyntax.signed` `-price` (and reads `+price`), `SortSyntax.comma` `name,asc` (and reads `name` alone as ascending, in either case). Dotted and signed join several fields with commas, or repeat the param with `repeat: true`; comma always repeats. `aliases` maps the query's name to the app's field: `{ sla: "slaDueAt" }`.
- `params` is by filter key: `name`, `encode` (a list writes the param once per entry; `undefined` leaves it out), `decode` (gets every value; `undefined` reads as absent), `default` and `omitDefault` (true: a default stays out). A filter without one keeps its key and writes its value as text, a list as repeated params. `flagParam({ on, off })` writes `true` as `1`, `listParam({ join })` a list in one param (`assigneeId=a,b`; reading accepts both), `tokenParam({ unassigned: "none" })` maps app values to the query's tokens.
- The app's page always starts at 1; the codec shifts it. `decode(encode(state))` gives the state back. A page or size that isn't a whole number, or a page before the first, takes the default.
- The codec's parts serve other code: `encode(state, { defaults })` and `decode(params, { keys, defaults, decode })`, `merge(current, state)` (keeps the params it doesn't own), `owns`, `names`, `paramName`, `keyOf`, `encodeSort` and `decodeSort`, `encodePage` and `decodePage`, and `withPrefix`.
- The registry's `createUrlCodec(schema, { grammar })`, and so `ServerDataTable`'s `urlState`, take a grammar of the same shape (`preset`, `prefix`, `params` with `name`, `encode` and `decode`, `search`, `sort`, `page`), so one object can describe a URL for both.

<!-- reference /auth codec -->

```ts
type ParamCodec<V = unknown> = {
  /** The param's name in the query. Default the key. */
  name?: string
  /** `undefined` leaves the param out; a list writes it once per entry. */
  encode?(value: V): string | readonly string[] | undefined
  /** Every value the param has, in order; `undefined` reads as if it were absent. */
  decode?(values: readonly string[]): V | undefined
  /** The value when the param is absent. */
  default?: V
  /** Leave the param out when it holds its default. Default true. */
  omitDefault?: boolean
}

type ParamCodecs<Values> = {
  readonly [Key in keyof Values]?: ParamCodec<Values[Key]>
}

type FlagParamOptions = {
  /** What `true` writes. Default `1`. */
  on?: string
  /** What `false` writes; by default `false` leaves the param out. */
  off?: string
}

/** `true` as `1` and back (`true` reads too), `false` left out unless `off` names it. */
declare function flagParam(options?: FlagParamOptions): ParamCodec<boolean>

type ListParamOptions = {
  /** One param joined by this (`status=a,b`) instead of one param per value. */
  join?: string
}

/** A list of strings, as repeated params or joined in one; reading accepts both. */
declare function listParam(options?: ListParamOptions): ParamCodec<readonly string[]>

/** Maps app values to the query's tokens and back: `{ unassigned: "none" }` writes `none`. Others pass through. */
declare function tokenParam(tokens: Readonly<Record<string, string>>): ParamCodec<string>

/**
 * `app`: App SDK's own, `sort=name.asc,price.desc` and pages from 1. `rest`: `sort=name,asc&sort=price,desc` and pages
 * from 1. `spring`: Spring Data's `Pageable`, the same sort and pages from 0. Search is `q`, page `page` and size
 * `size` in all three.
 */
declare const QueryPreset: {
  readonly app: "app"
  readonly rest: "rest"
  readonly spring: "spring"
}
type QueryPreset = (typeof QueryPreset)[keyof typeof QueryPreset]

/**
 * `number`: the page's number and size, `page=2&size=25`. `offset`: the rows to skip and the most to return,
 * `offset=25&limit=25`; a query whose offset falls inside a page reads as that page.
 */
declare const PageStyle: {
  readonly number: "number"
  readonly offset: "offset"
}
type PageStyle = (typeof PageStyle)[keyof typeof PageStyle]

type PageGrammar = {
  /** Default `PageStyle.number`. */
  style?: PageStyle
  /** The first page's number in the query, with `PageStyle.number`. The app's own pages always start at 1. */
  base?: 0 | 1
  /** Default `page`, and `offset` with `PageStyle.offset`. */
  name?: string
  /** The page size's param. Default `size`, and `limit` with `PageStyle.offset`. */
  size?: string
}

type QueryGrammar<F = Record<string, unknown>> = {
  /** Sort, page and search as the preset writes them, before the sections below. Default `QueryPreset.app`. */
  preset?: QueryPreset
  /** Before every name: `orders.`, for two lists on one page. */
  prefix?: string
  /** By filter key. A filter without one keeps its key as the name and writes its value as text. */
  params?: ParamCodecs<F>
  /** The search text's param. Default `q`. */
  search?: string
  sort?: SortGrammar
  page?: PageGrammar
}

type QueryState<F = Record<string, unknown>> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  /** From 1, whatever the query's base. */
  page: number
  size: number
}

type QueryNames = {
  readonly search: string
  /** With `SortSyntax.pair`, the field's param. */
  readonly sort: string
  /** `SortSyntax.pair`'s direction param; absent with the other syntaxes. */
  readonly order?: string
  /** With `PageStyle.offset`, the offset's param. */
  readonly page: string
  readonly size: string
}

type QueryDecodeOptions<F> = {
  /** Taken for what the query leaves out. */
  defaults?: Partial<QueryState<F>>
  /** The filters to read. Default the keys in `params`. */
  keys?: readonly string[]
  /** Reads a filter without its own `decode`. Default: one value as text, several as a list. */
  decode?: (key: string, values: readonly string[]) => unknown
}

type QueryEncodeOptions<F> = {
  /** What equals them is left out. Without them, page and size are always written. */
  defaults?: Partial<QueryState<F>>
  /** The filters `merge` replaces. Default the keys in `params` and in the state's filter. */
  keys?: readonly string[]
}

type QueryCodec<F = Record<string, unknown>> = {
  /** What `defineQueryCodec` was given. */
  readonly options: QueryGrammar<F>
  /** With the prefix. */
  readonly names: QueryNames
  /** A filter's param, with the prefix. */
  paramName(key: string): string
  /** The filter key a param holds, or `undefined` for one that isn't a filter's. */
  keyOf(name: string): string | undefined
  encodeValue(key: string, value: unknown): string[]
  decodeValue(key: string, values: readonly string[], fallback?: (values: readonly string[]) => unknown): unknown
  /** The sort param's values; with `SortSyntax.pair`, the field's only (`encodeSortParams` writes both). */
  encodeSort(sort: readonly SortSpec[]): string[]
  /** With `SortSyntax.pair`, every field ascends (`decodeSortParams` reads the directions). */
  decodeSort(values: readonly string[]): SortSpec[] | undefined
  /** Every sort param, in order, in every syntax. */
  encodeSortParams(sort: readonly SortSpec[]): URLSearchParams
  /** The sort in the query's params, in every syntax; `undefined` when it has none. */
  decodeSortParams(params: URLSearchParams): SortSpec[] | undefined
  /** The page param's value; `PageStyle.offset` counts rows with `size`, 25 when not given. */
  encodePage(page: number, size?: number): string
  /** `undefined` for a value that isn't a page; `PageStyle.offset` reads it with `size`, 25 when not given. */
  decodePage(raw: string | null, size?: number): number | undefined
  encode(state: Partial<QueryState<F>>, options?: QueryEncodeOptions<F>): URLSearchParams
  decode(params: URLSearchParams, options?: QueryDecodeOptions<F>): QueryState<F>
  /** `current` with the params this codec writes replaced by `state`'s; the others stay. */
  merge(current: URLSearchParams, state: Partial<QueryState<F>>, options?: QueryEncodeOptions<F>): URLSearchParams
  /** Search, sort, page, size and the filters in `params` or `keys`. */
  owns(name: string, keys?: readonly string[]): boolean
  /** The same grammar under another prefix, put before its own. */
  withPrefix(prefix: string): QueryCodec<F>
}

/**
 * One direction of a list's query: the browser's URL or the backend's request. `decode(encode(state))` gives the
 * state back for every value the grammar can write.
 */
declare function defineQueryCodec<F = Record<string, unknown>>(grammar?: QueryGrammar<F>): QueryCodec<F>

/**
 * `dotted`: `sort=name.asc,price.desc`, App SDK's own. `signed`: `sort=-price,name`, a minus for descending.
 * `comma`: `sort=name,asc&sort=price,desc`, Spring's `Pageable`, one param per field. `pair`:
 * `sortField=name&sortOrder=asc`, the field and its direction in two params, for the first column only unless
 * `repeat` sends a pair per column.
 */
declare const SortSyntax: {
  readonly dotted: "dotted"
  readonly signed: "signed"
  readonly comma: "comma"
  readonly pair: "pair"
}
type SortSyntax = (typeof SortSyntax)[keyof typeof SortSyntax]

/** How a direction is written: `{ asc: "ASC", desc: "DESC" }`. */
type SortWords = Readonly<Record<SortDirection, string>>

type SortGrammar = {
  /** Default `SortSyntax.dotted`. */
  syntax?: SortSyntax
  /** Default `sort`, and `sortField` with `SortSyntax.pair`. */
  name?: string
  /** `SortSyntax.pair`'s direction param. Default `sortOrder`. */
  order?: string
  /** `SortSyntax.pair`'s direction words, read in any case. Default `asc` and `desc`. */
  directions?: SortWords
  /** The name in the query for each field the app sorts by: `{ sla: "slaDueAt" }` reads `sla` as `slaDueAt`. */
  aliases?: Readonly<Record<string, string>>
  /**
   * One param per field (`sort=-a&sort=b`) instead of one joined by commas; `SortSyntax.comma` always repeats. With
   * `SortSyntax.pair`, a field and direction pair per column (`sortField=a&sortOrder=asc&sortField=b&sortOrder=desc`)
   * instead of the first column only.
   */
  repeat?: boolean
}
```

<!-- /reference -->

### 3.8 The backend contract: `app-sdk openapi`

What a backend answers is described by an OpenAPI 3.1 document made from the app's definitions. `npx app-sdk openapi --out openapi.json` loads the module that exports `defineApp(…)`, as `app-sdk check` does, and writes it; `openApiDocument(app, options)` from `@eskais/app-sdk/openapi` is the same as a pure function, for a test that holds the document. Neither calls the backend, and the backend needs nothing of App SDK.

```bash
npx app-sdk openapi --app src/admin/app.ts --with views --with audit=/v1/audit --server https://api.example.com --out openapi.json
```

A resource is described as its service calls it. `restService` and `springService` keep what they were given as `service.wire`, and the document asks the service's own writers for each name: `paths`, `params`, `filterParams`, the `query` codec, `sortStyle`, `includeParams`, `pageBase`, `updateMethod`, `batch`, `version` and the tenant's `send`. A resource whose service isn't REST gets the default paths, `/api/<key>`, or `/api/<parent>/{<scope key>}/<key>` under a scope.

| Endpoint                                               | Described when                                                         | Client                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------- | --------------------------------- |
| a list, a record, create, update, delete               | always; the writes only when the service isn't read-only               | `restService`, `springService`    |
| `?ids=`, `/count`, `/restore`, a delete by filter      | `batch`, `paths.count`, `restore` (or a soft delete), `bulkByQuery`    | the same                          |
| `?export=csv\|xlsx\|json&columns=`                     | always, for `defineExport({ server: true })`                           | the same                          |
| `?aggregate={"fn":"sum","field":"total"}`              | `aggregate: true`                                                      | `defineMetric`                    |
| `POST /api/actions/<id>`                               | the app has actions                                                    | a `run` of yours that posts to it |
| `GET /api/tenants`                                     | the app has a `tenant`                                                 | `defineTenant`'s `list`           |
| `GET /api/me`: `Me { permissions }`                    | the app declares `permissions`                                         | `defineApp`'s `me`                |
| `/api/audit`                                           | `endpoints.audit`                                                      | `restAuditSink`                   |
| `/api/views`                                           | `endpoints.views`                                                      | `restViews`                       |
| `/api/notifications`, `/count`, `/stream` and its acts | `endpoints.notifications`                                              | `restNotifications`               |
| `/api/session`                                         | `endpoints.session`                                                    | `backendSession`                  |
| a record's revisions and messages                      | `audit.history` is a `restHistory`; `threads` lists the `defineThread` | `restHistory`, `restThread`       |

`defineApp`'s `endpoints` takes `true` for the default path or the path the store was given; `false` takes `actions`, `tenants` or `me` out. `threads` takes the app's threads.

Every operation answers `default` with an RFC 9457 problem: `detail` for a person, `reason` (an `ErrorReason`) or the backend's own `code`, `errors` by field, `current` when a conflict refused the write, and `retryAfter`. With `ErrorFormat.rest` or `ErrorFormat.spring` the body that format reads is there too. A refusal is a 403 whose `detail` says why. Every write may also answer `202` with a `Pending` (`reason`): accepted, waiting for someone, nothing changed yet; the action's run resolves with a `pending` result. The row schema of a resource with actions has an optional `can`, `Record<action key, Capability>` where a `Capability` is `{ allowed, reason? }`: what a row action's `can: ({ row }) => row?.can?.refund` reads. Operation ids are `<resource>_list`, `_get`, `_create`, `_update` and `_delete`, and an action's id with `_` for each dot; two definitions that would share one throw a `TypeError`.

The document's description states what its operations can't say one by one, so a backend team needs nothing else to enforce it: every request is checked again against the session, never against what the app showed; what `GET /me` and a row's `can` answer; 401, 403 and 404 and what `detail` says; that a `202` changes nothing yet; that a tenant is checked for membership and another tenant's record is a 404; that counts, exports, searches and every aggregate cover only the rows the person could list; and that a failed export isn't a file; and that an audit entry from the app is a claim.

<!-- reference /openapi openapi -->

```ts
/** Where each endpoint is served; one that is off is left out. */
declare function endpointsOf(
  source: OpenApiSource,
  options?: Pick<OpenApiOptions, "endpoints">,
): Partial<Record<OpenApiEndpoint, string>>

/**
 * The backend's contract as an OpenAPI 3.1 document, from the app's definitions alone: what each resource's service
 * calls as it writes it, the actions, and the endpoints the app's stores use. Same definitions, same document.
 */
declare function openApiDocument(source: OpenApiSource, options?: OpenApiOptions): OpenApiDocument

type JsonSchema = Record<string, unknown>

/** Where an OpenAPI parameter is read from. */
declare const OpenApiParameterIn: {
  readonly path: "path"
  readonly query: "query"
  readonly header: "header"
}
type OpenApiParameterIn = (typeof OpenApiParameterIn)[keyof typeof OpenApiParameterIn]

/**
 * What a backend may serve beside the resources, and where each is by default: `POST /api/actions/<id>` for a server's
 * actions without a `request` of their own, and the person's `GET /me` (`defineApp`'s `me`), the paths `restAuditSink`, `restViews`, `restNotifications`, `defineTenant`'s `list`
 * and `backendSession` call.
 */
declare const openApiEndpointPaths: {
  readonly actions: "/api/actions"
  readonly me: "/api/me"
  readonly audit: "/api/audit"
  readonly views: "/api/views"
  readonly notifications: "/api/notifications"
  readonly tenants: "/api/tenants"
  readonly session: "/api/session"
}

type OpenApiEndpoint = keyof typeof openApiEndpointPaths

/**
 * Which of them the backend serves: `true` at its default path (`/api/views`), or the path the store was given.
 * `actions` is on for an app with actions, `tenants` for one with a tenant and `me` for one with permissions; the others are off until named.
 */
type OpenApiEndpoints = Partial<Readonly<Record<OpenApiEndpoint, boolean | string>>>

/** A `defineThread`, as far as the document reads it. */
type OpenApiThread = {
  readonly id: string
  readonly resource: AnyResource
  readonly options: {
    readonly source: ThreadSource<any, any>
  }
}

/** The definitions the document is made from: a `defineApp(…)`, or its parts. */
type OpenApiSource = {
  readonly resources: readonly AnyResource[]
  readonly actions?: readonly AnyAction[] | undefined
  readonly tenant?: AnyTenant | undefined
  /** The app's permission names: with them the document serves `GET /me`. */
  readonly permissions?: Readonly<Record<string, string>> | undefined
  /** Whether requests for `resource` belong to the tenant: every one's by default. */
  tenantScoped?: ((resource: { readonly key: string }) => boolean) | undefined
  readonly endpoints?: OpenApiEndpoints | undefined
  readonly threads?: readonly OpenApiThread[] | undefined
}

type OpenApiInfo = {
  title?: string | undefined
  version?: string | undefined
  /** Before the contract's own rules: who checks permissions and tenants, and when. */
  description?: string | undefined
}

type OpenApiServer = {
  url: string
  description?: string | undefined
}

type OpenApiOptions = {
  /** `title` "API" and `version` "1.0.0" by default. */
  info?: OpenApiInfo | undefined
  servers?: readonly OpenApiServer[] | undefined
  /** Over the app's own `endpoints`, one by one. */
  endpoints?: OpenApiEndpoints | undefined
}

type OpenApiParameter = {
  name: string
  in: OpenApiParameterIn
  required?: boolean
  description?: string
  schema?: JsonSchema
  content?: JsonSchema
  explode?: boolean
  example?: unknown
}

type OpenApiOperation = {
  operationId: string
  summary?: string
  description?: string
  tags?: readonly string[]
  parameters?: readonly OpenApiParameter[]
  requestBody?: JsonSchema
  responses: Record<string, JsonSchema>
}

/** A path's operations by method, with the path's own parameters, and its server when a service calls another origin. */
type OpenApiPathItem = {
  parameters?: readonly OpenApiParameter[]
  servers?: readonly OpenApiServer[]
  get?: OpenApiOperation
  post?: OpenApiOperation
  put?: OpenApiOperation
  patch?: OpenApiOperation
  delete?: OpenApiOperation
}

type OpenApiDocument = {
  openapi: "3.1.0"
  info: {
    title: string
    version: string
    description: string
  }
  servers?: readonly OpenApiServer[]
  security: readonly Record<string, readonly string[]>[]
  paths: Record<string, OpenApiPathItem>
  components: {
    schemas: Record<string, JsonSchema>
    responses: Record<string, JsonSchema>
    securitySchemes: Record<string, JsonSchema>
  }
}
```

<!-- /reference -->

## 4. Errors and retries

`defineErrors` is the app's error policy: how failures classify into a stable `ErrorReason` (never by their message), how each reason is worded and where it shows, when calls retry, and how an expired session signs in again. Give it to `DataLayer` and every resource call, action, poll, lease, job and upload goes through it.

```tsx
import { defineErrors, ErrorReason, FeedbackPlace } from "@eskais/app-sdk"
import { firebaseErrors } from "@eskais/app-sdk/auth"
import { DataLayer } from "@eskais/app-sdk/react"

export const errors = defineErrors({
  adapters: [firebaseErrors],
  reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } },
  codes: { card_declined: { reason: ErrorReason.validation, message: "The card was declined." } },
})

export function Providers({ children }: { children: React.ReactNode }) {
  return <DataLayer errors={errors}>{children}</DataLayer>
}
```

### 4.1 Classifying

`errors.classify(raw)` runs the `adapters` in order (the first that answers wins), then the default normalization ([2.4](#24-serviceerror)), then `codes`, and returns an `AppError`: a `ServiceError` with its `reason`.

- `firebaseErrors` reads callable `HttpsError`s, Auth and Firestore errors; a callable's `details.reason` wins when it's an `ErrorReason` and stays as the `code` otherwise.
- `responseErrors` classifies a thrown `Response` by its status, without reading its body.
- An `ErrorAdapter` of your own returns a `ServiceError`, or `undefined` to pass. `appError(reason, message)` makes one for a reason.
- `codes` maps a backend's own codes (`card_declined`) to a reason, a message and a `place`.

### 4.2 Wording and feedback

`errors.text(error, locale)` is the sentence a person reads: the code's message, `errors.codes.<code>` from the catalog, the reason's, or `errors.<reason>` from the catalog; never the transport's raw message.

A backend's codes are worded in the catalog under `errors.codes`, the field's label as `{field}`: `errors.fieldText(field, locale, label)` gives a field error's sentence (the code's, else the server's own message, which comes first where `messageSource` is `server`; a code sent with no message reads as the form's own issue of that name, `issues.required`), `errors.fieldTexts(error, locale, label)` every field's by its form path, and `errors.codeText(code, locale)` a code's alone, or `undefined`. `ResourceForm` puts them on its fields, so a `required` or `unknown_email` from the server reads in the person's language.

```ts
const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    errors: { codes: { required: "{field} es obligatorio.", unknown_email: "No hay ninguna cuenta con este correo." } },
  },
})
```

A field error can carry the values its message needs. The presets read them from the entry's `params` (or `meta`): `{ field: "password", code: "min_length", params: { min: 8 } }` and `{ field: "end", code: "overlaps", params: { with: "Team sync" } }` are worded by `errors.codes.min_length` with `{min}` and `{field}`. A code that reads differently on one field goes under its resource, `resources.<key>.errors.<field>.<code>`, which `fieldText` looks up first when its options name the `resource`; a line's index is left out of the path (`lines.quantity`). The options' `values` add what the server doesn't send, from the screen: a setting's maximum, by path and code. `ResourceForm` passes its resource, and `useActionForm` the action's. The same keys word what the schema refuses before anything is sent, by the form's own codes: `resources.orders.errors.customer.required`.

```ts
errors.fieldTexts(error, locale, (path) => labels[path], {
  resource: "bookings",
  values: (path, code) => (path === "duration" && code === "too_long" ? { max: settings.maxDuration } : undefined),
})
// { password: "Password needs at least 8 characters.", end: "This booking ends inside Team sync." }
```

A form shows a failure in two parts: each field error worded by its form path on its field, and one sentence for the rest, none for a validation failure whose fields say it all. `ResourceForm` and `useActionForm` (its `fieldErrors` and `rootError`) do this.

`errors.place(error, { operation, place })` says where it shows (`FeedbackPlace.toast`, `inline`, `page`, `dialog` or `silent`): the code's `place`, then the reason's, then for a write the `place` given, the app's `feedback.error.place` (`defineApp({ feedback })`). By default an edit conflict is a dialog, an abort is silent, and any other failure of a write, like its success, is a toast. `page` puts it in the page's `<FeedbackRegion />`, from Eskais UI's `resource-feedback`, or in a part of your own over `useFeedback()`.

An action words its own end: `success` for a run that went through and `error` for one that failed, each a text, `false`, or a function of the result (the `AppError`) and `{ row, input, navigate, run }`. `error` may be keyed by HTTP status or backend code instead, `error: { 409: msg("projects.quotaExceeded"), alreadyApproved: msg("projects.alreadyApproved") }`: the code wins over the status, and without a reply the error is worded as `defineErrors` words it. `useAction(action).run()` never rejects: it resolves `{ ok: true, value }` or `{ ok: false, reason, message, error }`, where `reason` is `ActionFailure.denied` (with `decision`), `ActionFailure.pending` (the backend answered `202`, or an agent's person hasn't confirmed; `message` is the reason), `ActionFailure.invalid` (with `fields`, the field errors by form path), a key of `error` (`action.errors[409]`, `action.errors.alreadyApproved`) or `ActionFailure.unexpected`, so a `switch` whose `default` is `return result satisfies never` fails to compile when a key isn't handled. `useActionDialog(action).run`, `useBulkAction(action).run` and `retryFailed`, and `app.as(user).run` resolve the same result. `useAction(action).props` goes on the button.

<!-- reference /react use-feedback -->

```ts
/**
 * The page's notices, for a part that shows them (Eskais UI's `FeedbackRegion`): an action's failure whose place is
 * `FeedbackPlace.page`, and its toasts while the `DataLayer` has no `notify`.
 */
declare function useFeedback(): readonly FeedbackNotice[]
```

<!-- /reference -->

<!-- reference /react notice -->

```ts
declare const NoticeTone: {
  readonly success: "success"
  readonly warning: "warning"
  readonly error: "error"
}
type NoticeTone = (typeof NoticeTone)[keyof typeof NoticeTone]

/** What an action's run tells the person once it ends: a toast's words, with Undo or a retry of the failed rows. */
type Notice = {
  tone: NoticeTone
  title: string
  description?: string | undefined
  action?:
    | {
        label: string
        onAction: () => void
      }
    | undefined
}

/** Shows a notice: the app's toast. */
type Notify = (notice: Notice) => void
```

<!-- /reference -->

<!-- reference /react feedback -->

```ts
/** A notice the page shows: one per action, the last of its runs. */
type FeedbackNotice = Notice & {
  readonly id: number
  readonly place: FeedbackPlace
  /** The action whose run it tells of. */
  readonly source: string
}

/** The page's notices: what `useFeedback` reads, and the toasts when the `DataLayer` has no `notify`. */
type FeedbackStore = {
  subscribe: (listener: () => void) => () => void
  get: () => readonly FeedbackNotice[]
  /** Shows how `source`'s run ended at `place`, over its last notice; a toast goes to `notify` when there is one. */
  show: (notice: Notice, place: FeedbackPlace, source: string) => void
  /** Takes `source`'s notice away: its next run went through. */
  clear: (source: string) => void
  /** Where toasts go from now on: the app's `toast`, or the region without one. */
  route: (notify: Notify | undefined) => void
}
```

<!-- /reference -->

### 4.3 Retries and idempotency

`errors.run(call, { operation, signal, session, idempotency })` runs a call under the policy:

- A query (`Operation.query`) retries on `network`, `timeout`, `rateLimited` and a retryable `server` error; a reason's `retry` changes that.
- A write (`Operation.mutation`) never retries unless it's `Idempotency.idempotent`, or `Idempotency.key`, which sends one `idempotencyKey` (a UUID) for every try. A call by the same person with the same action, record and input keeps the key of the one before it while that one is unanswered or failed, from any path (a dialog's next submit, `run`, `mutate`, a resource's write); a changed input or a success starts a new one. Pass `idempotencyKey` to choose it: a bulk retry of the failed rows keeps each row's.
- `retry` defaults to 2 retries, waiting exponentially from 300 ms with jitter, at most 5 s. A retry waits at least as long as the error's `retryAt` (`Retry-After`); a `retryAt` more than 5 s away isn't retried, so a poll asks again later instead of holding the call. Leases, live sources and uploads take the same `RetryOptions` (`attempts`, `delay(attempt, error)`) with their own defaults.
- Every wait stops when `signal` aborts. It rejects with a `ServiceFailure` whose error carries its `reason`.

### 4.4 Signing in again

An `unauthorized` or `sessionExpired` error pauses the call and asks the `reauthenticate` handler (or the one a dialog registers with `onReauthenticate`, which `useReauthenticate` does in React) once for every call failing meanwhile. Resolving `true` runs each call again once; `false` or a rejection fails them. A network error never asks to sign in.

<!-- reference . errors -->

```ts
/** `undefined` passes `raw` on to the next adapter, then `toServiceError`. */
type ErrorAdapter = (raw: unknown) => ServiceError | undefined

declare function appError(
  reason: ErrorReason,
  message?: string,
  extra?: Partial<Omit<ServiceError, "kind" | "message" | "reason">>,
): ServiceError

/** Classifies a thrown `Response` by its status, without reading its body. */
declare const responseErrors: ErrorAdapter

/** A field's label for `{field}` in a code's message; the path when it gives none. */
type FieldLabel = (path: string) => string | undefined

type FieldTextOptions = {
  /** A resource's key: its `resources.<key>.errors.<path>.<code>` words the code for that field first. */
  resource?: string | undefined
  /** Values the server doesn't send, from the screen: a setting's maximum. Over the field error's `params`. */
  values?: MessageValues | ((path: string, code: string) => MessageValues | undefined) | undefined
}

type AppError = ServiceError & {
  reason: ErrorReason
  /** The key of the action's own `error` it matched, `run`'s `reason`, with its words when they're a text. */
  declared?: DeclaredError | undefined
}

/**
 * Whose words `errors.text` shows. `catalog` (the default) shows the app's: the code's, the reason's, the locale's.
 * `server` shows the backend's `serverMessage` when the error carries one (a body's `detail`, `message` or
 * `error.message`), and the catalog's otherwise: for a backend that writes its business errors for people.
 */
declare const ErrorMessage: {
  readonly catalog: "catalog"
  readonly server: "server"
}
type ErrorMessage = (typeof ErrorMessage)[keyof typeof ErrorMessage]

type ReasonPolicy = {
  message?: Text
  place?: FeedbackPlace
  retry?: boolean
  /** Over `messageSource` in the options, under a code's. */
  messageSource?: ErrorMessage
}

type CodePolicy = {
  reason?: ErrorReason
  message?: Text
  place?: FeedbackPlace
  /** Over the reason's `messageSource` and the options'. */
  messageSource?: ErrorMessage
}

/** The key of an action's own `error` that matched, `run`'s `reason`, and its words when they're a text. */
type DeclaredError = {
  readonly key: string | number
  readonly message?: Text | undefined
}

/** `true` runs the failed call again; `false` or a rejection gives up. */
type Reauthenticate = (error: AppError) => Promise<boolean> | boolean

type RetryOptions = {
  /** Retries after the first try. */
  attempts?: number | undefined
  /** The wait before retry `attempt` (0 first), in ms. */
  delay?: ((attempt: number, error: AppError) => number) | undefined
}

type ErrorsOptions = {
  /** Run in order before `toServiceError`. */
  adapters?: readonly ErrorAdapter[]
  reasons?: Partial<Readonly<Record<ErrorReason, ReasonPolicy>>>
  codes?: Readonly<Record<string, CodePolicy>>
  /**
   * 2 retries by default, each waiting exponentially from 300 ms with jitter, at most 5 s. A `Retry-After` (`retryAt`)
   * waits at least that long, and one further than 5 s isn't retried: the caller (a poll) asks again later.
   */
  retry?: RetryOptions
  reauthenticate?: Reauthenticate
  /**
   * Whose words `text` shows, unless a code or reason says otherwise. By default the app's own words for the code or
   * reason, then the server's sentence wherever it gives one, then the catalog's; `server` puts the server's first and
   * `catalog` never shows it.
   */
  messageSource?: ErrorMessage
}

type CallOptions = {
  operation: Operation
  signal?: AbortSignal | undefined
  session?: Session | undefined
  /** A write retries only when `idempotent`, or with `key`, which sends one key for every try. */
  idempotency?: Idempotency | undefined
  /** A key that outlives this call, over the one `key` would make. */
  idempotencyKey?: string | undefined
  /** This call's tries over the policy's `retry`; `false` for none. Re-authentication still runs once. */
  retry?: RetryOptions | false | undefined
  router?: RouterAdapter | undefined
}

/** A write's `place` is the app's `feedback.error.place`, under the code's and the reason's. */
type PlaceOptions = {
  operation?: Operation
  place?: FeedbackPlace | undefined
}

type Errors = {
  /** What `defineErrors` was given. */
  readonly options: ErrorsOptions
  /** Adapters first, then `toServiceError`, then `codes`. */
  classify(raw: unknown): AppError
  /**
   * The code's message, `errors.codes.<code>` in the locale, the reason's, or `errors.<reason>` in the locale (or in
   * `fallback`); never the transport's raw message. The server's `serverMessage` comes before the catalog's words by
   * default and first of all where `messageSource` is `server`; a refusal says its own reason. The locale is the app's unless given one.
   */
  text(error: AppError, locale?: Locale, fallback?: Readonly<Record<ErrorReason, string>>): string
  /** The code's own message, else `errors.codes.<code>` in the locale; `undefined` when neither words it. */
  codeText(code: string | undefined, locale?: Locale, values?: MessageValues): string | undefined
  /**
   * The code's message for the field (`resources.<resource>.errors.<path>.<code>`), the code's own or
   * `errors.codes.<code>` in the locale, else the server's own message; the server's first where `messageSource` is
   * `server`. A code sent alone reads as the form's own issue of that name (`required`). Each gets `{field}`, the
   * error's `params` and `values`.
   */
  fieldText(field: ServiceFieldError, locale?: Locale, label?: FieldLabel, options?: FieldTextOptions): string
  /** Each field error's `fieldText` by its form path: `lines[2].quantity` is `lines.2.quantity`. */
  fieldTexts(
    error: ServiceError,
    locale?: Locale,
    label?: FieldLabel,
    options?: FieldTextOptions,
  ): Record<string, string>
  /** Where `error` shows: the code's `place`, the reason's, then a write's `place` (a toast by default). */
  place(error: AppError, options?: PlaceOptions): FeedbackPlace
  /** `unauthorized` and `session-expired`, never a network error. */
  needsReauth(error: AppError): boolean
  /** Takes over from `reauthenticate` until removed. */
  onReauthenticate(handler: Reauthenticate): () => void
  /**
   * A query retries with backoff on a retryable reason, a write only when idempotent or keyed; `unauthorized` and
   * `session-expired` wait for one shared re-authentication and run again once. Every wait stops when `signal`
   * aborts. Rejects with a `ServiceFailure` whose error has its `reason`.
   */
  run<R>(call: (context: CallContext) => Promise<R>, options: CallOptions): Promise<R>
}

declare function defineErrors(options?: ErrorsOptions): Errors

/**
 * How a backend writes its errors. `auto` reads RFC 9457 problems, Spring validation and JSON:API (the default);
 * `rest` and `spring` are the presets below.
 */
declare const ErrorFormat: {
  readonly auto: "auto"
  readonly rest: "rest"
  readonly spring: "spring"
}
type ErrorFormat = (typeof ErrorFormat)[keyof typeof ErrorFormat]

type HttpFailure = {
  status: number
  body: unknown
  statusText?: string | undefined
  headers?: Headers | undefined
}

type ErrorParser = (failure: HttpFailure) => ServiceError

/**
 * `{ message, code }`, a 422 with `errors: [{ field, code, message }]`, a 409 `version_conflict` with the server's
 * record in `current`, a 429 with `Retry-After`, and a 428 for a write sent without its version.
 */
declare const restErrors: ErrorParser
```

<!-- /reference -->

<!-- reference /spring errors -->

```ts
/**
 * Spring Boot's `{ timestamp, status, error, message, path }`, Spring Data REST's 400 with `errors: [{ entity,
 * property, invalidValue, message }]`, a 412 for a stale `If-Match` and a 428 when it's missing.
 */
declare const springErrors: ErrorParser
```

<!-- /reference -->

<!-- reference /auth errors -->

```ts
/**
 * Callable `HttpsError`s, Auth and Firestore errors. A callable's `details.reason` wins when it's an `ErrorReason` and
 * is kept as the `code` otherwise.
 */
declare const firebaseErrors: ErrorAdapter
```

<!-- /reference -->

## 5. Sessions and permissions

### 5.1 `Session`

A `Session` says who is signed in and which permissions they hold. It only reads: signing in, signing out and refreshing a token stay with the auth library.

```ts
import { createSession } from "@eskais/app-sdk"

const session = createSession({
  user: { id: "u-7", name: "Ana Ruiz", permissions: ["orders.read", "orders.refund"] },
  tenant: "acme",
})

session.has("orders.refund") // true
```

- `has(name)` is whether the person holds a permission the server sent. It reads `permissions`, else the user's own `permissions` list, as `GET /me` answers it ([5.3](#53-who-may-permissions-me-and-can)). A name it wasn't sent is never held.
- `subscribe` is for a session object that changes in place (getters over a provider's store): the `DataLayer` listens, re-renders what reads the session, and drops cached reads when the user or tenant changed. A session rebuilt as a new object on each change needs no `subscribe`. Every App SDK read (lists, feeds, records, counts, options, a source's pages) is keyed by `sessionScope(session)` (tenant and user), so one user never sees another's cached rows. When the scope changes, the `DataLayer` drops every App SDK read of another scope once the screen has the new session, and what still shows a dropped read reads it again with the new one: never with the previous user's token.
- The bearer token has two places, one per side: the browser's is `defineApp({ token: () => auth.currentToken() })`, read before each call and given to `me({ token })`; a server gives its request's to `app.as(user, { token })`. Every REST service, the upload transports and `me` send it as `Authorization: Bearer …`, over a service's own `headers`.

Any auth provider fits without an adapter from App SDK. The contract is the interface below; only `user` and `has` are required:

| Member      | Required | Read by                                                                                             |
| ----------- | -------- | --------------------------------------------------------------------------------------------------- |
| `user`      | yes      | the cache scope (its `id`, else `uid`, `sub`, `userId` or `email`); `null` when nobody is signed in |
| `has`       | yes      | every `can`, as `({ has }) => has(Permission.ordersRefund)`; synchronous                            |
| `tenant`    | no       | the cache scope, with the user                                                                      |
| `subscribe` | no       | the `DataLayer`, for a session that changes in place                                                |

In React the screens don't take a session: `<DataLayer app={app} user={user}>` acts as `app.as(user)`, and without `user` it reads the app's `me()` ([5.3](#53-who-may-permissions-me-and-can)). A session of your own goes to the checks that take one, `resource.check(verb, row, { session })`, and to services through `CallContext`; an action is checked as someone with `app.as(user).check(action, { on })`.

Adapters build one from an auth library, with structural types and no dependency on it:

| Adapter                                           | For                         | What it gives                                                                                                                                                   |
| ------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `betterAuthUser(data, Permission, options)`       | Better Auth, `useSession()` | The signed-in user with the `permissions` its roles grant, each name of `Permission` asked of the access control: the `DataLayer`'s `user`                      |
| `useBetterAuthUser(state, Permission, options)`   | Better Auth in React        | The same, memoized on the session data                                                                                                                          |
| `betterAuthSession(data, options)`                | Better Auth, on the server  | A `Session` whose `has` asks the person's roles (the admin plugin's `user.role`, or `role` for an organization member) through `roles` or `checkRolePermission` |
| `betterAuthServerSession(auth, headers, options)` | Better Auth on the server   | The same, from `auth.api.getSession({ headers })`                                                                                                               |

```tsx
import { DataLayer } from "@eskais/app-sdk/react"
import { useBetterAuthUser } from "@eskais/app-sdk/auth/react"

const options = { roles: { admin, clerk } }

export function Providers({ children }: { children: ReactNode }) {
  const user = useBetterAuthUser(authClient.useSession(), Permission, options)
  return (
    <DataLayer app={app} user={user}>
      {children}
    </DataLayer>
  )
}
```

```ts
import { betterAuthServerSession } from "@eskais/app-sdk/auth"

const session = await betterAuthServerSession(auth, request.headers, { roles: { admin, clerk } })
session.has("customers.block") // asks Better Auth's access control for { customers: ["block"] }
```

- `betterAuthPermissions` maps a permission name to its access-control request: `customers.block` asks `{ customers: ["block"] }`; a name with no resource before its dot is never held.
- With nobody signed in, `has` answers `false` for every name.
- Keep `options` stable: a new object makes a new user or `Session`.

`useReauthenticate(handler)` registers a re-login or MFA dialog for as long as the component is mounted: calls that fail with `unauthorized` or `session-expired` wait for it and run again once it resolves `true` (see [Errors and retries](#4-errors-and-retries)).

### 5.2 Ending the session and the idle timeout

`onSessionEnd(listener)` runs before the app signs out, and `endSession(reason)` calls every listener and resolves once the work each gave to `ending.waitUntil` settles. A failing listener doesn't stop the sign-out. Call it from your own Sign out button:

```ts
import { endSession, onSessionEnd, SessionEndReason } from "@eskais/app-sdk"

const stop = onSessionEnd((ending) => ending.waitUntil(cache.clear()))

async function signOut() {
  await endSession(SessionEndReason.logout)
  await authClient.signOut()
}
```

What listens already:

- a draft with `FlushOn.sessionEnd` saves its latest values inside `endSession` (see [Drafts](#11-drafts-flows-and-consent));
- a held lease (`createLease`, `useLease`) is given back, and `endSession` waits for its `end` call (see [Background work](#12-background-work));
- the idle timeout calls `endSession(SessionEndReason.idle)` before its `onIdle`.

`createIdleTimeout({ after, warnFor, crossTab, onIdle, holds })` ends the session after `after` ms without activity, with a warning phase of `warnFor` ms (a minute by default, never more than `after`) before it. `useIdleTimeout` runs it while a component is mounted, and the `nav-idle-timeout` block draws the warning (see [Settings, idle timeout and dialogs](#14-settings-idle-timeout-and-dialogs)).

- One timer waits for the next change (the warning, then the end) instead of ticking. Activity only notes the time, and doesn't count while the warning shows: then only `stay()` keeps the session.
- `crossTab` (true by default; a string names the channel, for two apps on one origin) shares activity, `stay` and the end between the app's tabs through a `BroadcastChannel`, or `localStorage`'s `storage` event where there is none. One tab running out ends every tab.
- Named holds keep the session while something must finish: `useIdleHold(name, { enabled })` holds while mounted. Outside React, `createSessionHolds()` makes a set to pass as `holds` (to the timeout and to `useIdleHold`), and `holds.hold("upload")` returns the release. While anything holds it, no tab times out. A name held twice needs two releases.
- Ending awaits `endSession`, then `onIdle`, then the `timeout.onIdle(listener)` listeners, in every tab that ends. `end(reason)` ends it at once, as running out would; `stay()` is refused once the session has ended.
- `attach({ target })` listens for activity on `target` (the page's window by default); it's browser only, and `useIdleTimeout` calls it in an effect. The snapshot's `status` is `IdleStatus.active`, `warning` or `idle`.
- `holds.getSnapshot()` lists the names held, once each.

A sign-out or an expiry in one tab reaches the others through `shareSessionEnd({ onOtherTab, name, channel })`, which listens while attached (`useSharedSessionEnd(options)` from `@eskais/app-sdk/auth/react` while mounted):

- `announceSessionEnd(reason)` tells the other attached tabs, once this one has signed out. Each runs its own `onSessionEnd` work, then `onOtherTab(reason)`, where the app signs that tab out or opens the sign-in page. Nothing is sent while no `shareSessionEnd` is attached in the announcing tab.
- `expireSession()` is for a session the backend revoked without a failed call (a push, an admin's "sign out everywhere"): it awaits `endSession(SessionEndReason.expired)`, then announces. The app signs out after it.
- `name` separates two apps on one origin; the channel works like the idle timeout's, which shares its own ending.

<!-- reference . session -->

```ts
/** Who did something: a person signed in, or an agent acting for one. */
declare const ActorKind: {
  readonly person: "person"
  readonly agent: "agent"
}
type ActorKind = (typeof ActorKind)[keyof typeof ActorKind]

type Actor = {
  readonly kind: ActorKind
  readonly id: string
  readonly name?: string | undefined
}

/** An agent that acts for the session's user: an assistant, an automation. */
type AgentIdentity = {
  readonly id: string
  /** As refusals and the audit log name it; the id without one. */
  readonly name?: string | undefined
}

/** `readOnly`: the agent reads (`list`, `get`, `history`, `export`) and nothing else. */
declare const AgentAccess: {
  readonly readOnly: "read-only"
}
type AgentAccess = (typeof AgentAccess)[keyof typeof AgentAccess]

/**
 * What an agent may do of what its person may: reading only, the uses and action ids in `allow`, or both (it reads,
 * and runs what `allow` names). An empty grant leaves the person's permissions as they are.
 */
type AgentGrant = {
  readonly readOnly?: boolean | undefined
  readonly allow?: readonly string[] | undefined
}

/** `AgentAccess.readOnly`, the uses and action ids it may run (`["list", "get", "orders.refund"]`), or a grant. */
type AgentPermissions = AgentAccess | readonly string[] | AgentGrant

type ActAsOptions = {
  /** Intersected with the person's: the agent never gets more. Default: the person's, unattenuated. */
  permissions?: AgentPermissions | undefined
  /** The refusals' language. Default the app's. */
  locale?: Locale | undefined
}

/** What `actorsOf` reads: a session, or its user and actors. */
type ActorSource = {
  readonly user?: unknown
  readonly actors?: readonly Actor[] | undefined
}

/** Holding a name twice needs two releases. */
type SessionHolds = {
  /** Calling the returned release twice does nothing. */
  hold(name: string): () => void
  /** The names held, once each, in the order they were first held. The same array until one changes. */
  getSnapshot(): readonly string[]
  subscribe(listener: () => void): () => void
}

/** `null` for each part the session doesn't have. */
type SessionScope = readonly [tenant: string | null, user: string | null]

/** The user is read by `id`, `uid`, `sub`, `userId` or `email`, in that order. */
declare function sessionScope(session: ScopedSession | undefined): SessionScope

declare const SessionEndReason: {
  readonly idle: "idle"
  readonly logout: "logout"
  readonly expired: "expired"
}
type SessionEndReason = (typeof SessionEndReason)[keyof typeof SessionEndReason]

type SessionEnding = {
  readonly reason: SessionEndReason
  /** Delays the sign-out until `work` settles. */
  waitUntil(work: Promise<unknown>): void
}

type SessionEndListener = (ending: SessionEnding) => void

/** Runs before the app signs out; `endSession` waits for the work given to `ending.waitUntil`. */
declare function onSessionEnd(listener: SessionEndListener): () => void

/**
 * Resolves once every `onSessionEnd` listener's `waitUntil` work settles; a failure doesn't reject. Call it before
 * signing out; the idle timeout calls it before `onIdle`.
 */
declare function endSession(reason?: SessionEndReason): Promise<void>

type SharedSessionEndOptions = {
  /** Signs this tab out after another tab's session ended and this tab's `onSessionEnd` work settled. */
  onOtherTab: (reason: SessionEndReason) => void
  /** Separates apps on one origin. */
  name?: string
  channel?: TabChannel
}

/**
 * For a session the backend revoked without a failed call (a push, a websocket message): runs every `onSessionEnd`
 * work here, then tells the other tabs. Sign out or open the sign-in page after it.
 */
declare function expireSession(): Promise<void>

interface Session<User = unknown> {
  user: User | null
  /**
   * `loading` while the app's `me()` hasn't answered and `failed` once it failed: every check is then `unknown`, never
   * a refusal, and every read waits for the answer, so the server is asked once, as whoever it is (as nobody once it
   * failed). Known (`answered`) when absent.
   */
  status?: SessionStatus | undefined
  /** The active tenant's id (`defineTenant`): it scopes every cached read, draft, saved view and job. */
  tenant?: string | undefined
  /** The bearer token REST services send: the app's `token`, or `app.as(user, { token })`'s on a server. */
  token?(): Promise<string | undefined>
  /** Whether the person holds a permission the server sent: their `permissions`, as `GET /me` answers. */
  has: Has
  subscribe?(listener: () => void): () => void
  /** Who acts, then whom each acts for: `[agent, person]` after `actAs`. Read it with `actorsOf`. */
  actors?: readonly Actor[] | undefined
  /** An agent's grant, after the person's permissions: set by `actAs`, asked by checks that skip the session. */
  attenuation?: ((use: string) => true | Denial) | undefined
  /** This session as `agent` acting for its user, with at most `permissions`: `actAs(session, agent, options)`. */
  actAs?(agent: AgentIdentity, options?: ActAsOptions): Session<User>
}

type SessionOptions<User> = {
  user: User | null
  tenant?: string | undefined
  /** The permission names the person holds: the user's own `permissions` list by default. */
  permissions?: readonly string[] | undefined
  /** The app's permission names (`defineApp({ permissions })`): any other is never held. */
  declared?: Readonly<Record<string, string>> | undefined
  subscribe?: (listener: () => void) => () => void
}

declare function createSession<User>(options: SessionOptions<User>): Session<User>
```

<!-- /reference -->

`useSharedSessionEnd` from `@eskais/app-sdk/auth/react`:

<!-- reference /auth/react use-shared-session-end -->

```ts
/** `shareSessionEnd` while mounted, given its options; or the `attach` of a `backendSession` (or of anything else). */
declare function useSharedSessionEnd(source: Attachable | SharedSessionEndOptions): void
```

<!-- /reference -->

<!-- reference /auth session -->

```ts
type BetterAuthSessionData<User = BetterAuthUser> = {
  user: User
  session: {
    activeOrganizationId?: string | null
    token?: string
    [key: string]: unknown
  }
} | null

type BetterAuthUser = {
  id: string
  role?: string | null
  [key: string]: unknown
}

type BetterAuthPermissions = Record<string, string[]>

type BetterAuthRoleLike = {
  authorize(request: BetterAuthPermissions): {
    success: boolean
    error?: string | undefined
  }
}

type BetterAuthServerLike<User = BetterAuthUser> = {
  api: {
    getSession(input: { headers: Headers }): Promise<BetterAuthSessionData<User> | undefined>
  }
}

type BetterAuthSessionOptions<User = BetterAuthUser> = {
  /**
   * The admin plugin's `user.role` by default, comma-separated. With the organization plugin, pass the active
   * member's role, which the session doesn't carry.
   */
  role?:
    | string
    | readonly string[]
    | ((data: NonNullable<BetterAuthSessionData<User>>) => string | readonly string[] | undefined)
  roles?: Record<string, BetterAuthRoleLike>
  /** Used instead of `roles`. */
  checkRolePermission?: (input: { role: string; permissions: BetterAuthPermissions }) => boolean
  /** What a permission name asks the access control: `betterAuthPermissions` by default. */
  permissions?: (permission: string) => BetterAuthPermissions | undefined
  token?: () => Promise<string | undefined>
}

/** `customers.block` asks `{ customers: ["block"] }`; a name with no resource before its dot is `undefined`. */
declare function betterAuthPermissions(permission: string): BetterAuthPermissions | undefined

/** The tenant is the organization plugin's active organization. */
declare function betterAuthSession<User = BetterAuthUser>(
  data: BetterAuthSessionData<User> | undefined,
  options?: BetterAuthSessionOptions<User>,
): Session<User>

/**
 * The signed-in user with the names in `permissions` (the app's `Permission` object) their roles grant, for `DataLayer`'s `user`:
 * `betterAuthUser(data, Permission, { roles })`. `null` signed out.
 */
declare function betterAuthUser<User = BetterAuthUser>(
  data: BetterAuthSessionData<User> | undefined,
  permissions: Readonly<Record<string, string>>,
  options?: BetterAuthSessionOptions<User>,
):
  | (User & {
      readonly permissions: readonly string[]
    })
  | null

declare function betterAuthServerSession<User = BetterAuthUser>(
  auth: BetterAuthServerLike<User>,
  headers: Headers,
  options?: BetterAuthSessionOptions<User>,
): Promise<Session<User>>

declare function createSessionHolds(): SessionHolds

declare const IdleStatus: {
  readonly active: "active"
  readonly warning: "warning"
  readonly idle: "idle"
}
type IdleStatus = (typeof IdleStatus)[keyof typeof IdleStatus]

type IdleTimeoutOptions = {
  /** In ms. */
  after: number
  /** In ms. Default a minute, never more than `after`. */
  warnFor?: number
  /** Activity and the end are shared between tabs. Default true; a string names the channel. */
  crossTab?: boolean | string
  /** Runs after the `onSessionEnd` listeners settle, in every tab that ends. */
  onIdle?: () => void | Promise<void>
  /** Default `sessionHolds`. */
  holds?: SessionHolds
  /** Default pointer, key, wheel, touch and scroll. */
  events?: readonly string[]
  now?: () => number
  channel?: TabChannel
}

type IdleSnapshot = {
  readonly status: IdleStatus
  /** When the session ends, in ms since the epoch, while the warning shows. */
  readonly deadline: number | undefined
  /** While anything holds it, it never times out. */
  readonly holds: readonly string[]
}

type IdleTimeout = {
  readonly options: IdleTimeoutOptions
  getSnapshot(): IdleSnapshot
  subscribe(listener: () => void): () => void
  /** Counts as activity, unless the warning is showing: then only `stay` keeps the session. */
  activity(): void
  /** In every tab. Refused once the session has ended. */
  stay(): Decision
  /** As running out would. */
  end(reason?: SessionEndReason): Promise<void>
  /** Runs after `onIdle`. Returns the cleanup. */
  onIdle(listener: () => void | Promise<void>): () => void
  hold(name: string): () => void
  /** Listens for activity on `target` (default the page's window). Browser only. Returns the detach. */
  attach(context?: AttachContext): () => void
}

declare function createIdleTimeout(options: IdleTimeoutOptions): IdleTimeout

/**
 * While attached, `announceSessionEnd` in another tab of the app runs this tab's `onSessionEnd` work, then
 * `onOtherTab`. The idle timeout shares its own ending.
 */
declare function shareSessionEnd(options: SharedSessionEndOptions): () => void

/** Tells the app's other tabs, once this one has signed out, that the session ended. */
declare function announceSessionEnd(reason: SessionEndReason): void

type TabChannel = {
  post(message: unknown): void
  /** Each message another tab posts. Returns the remover. */
  onMessage(listener: (message: unknown) => void): () => void
  close(): void
}
```

<!-- /reference -->

### 5.3 Who may: `permissions`, `me` and `can`

The backend decides who may do what. The app shows it: it reads the person's permission names from `GET /me`, and each action, resource, column, nav item or command says with one `can` whether to show it, show it disabled with why, or leave it out. Nothing in the frontend is a rule engine, and the server checks every call again.

```ts
import { ActionScope, defineAction, defineApp, Hidden } from "@eskais/app-sdk"
import type { ComponentType, SVGProps } from "react"
import { z } from "zod"

import { Tone } from "@/lib/tone"

export const Permission = {
  ordersExport: "orders.export",
  ordersRefund: "orders.refund",
  customersBlock: "customers.block",
} as const

type Me = { id: number; name: string; permissions: readonly string[] }

declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof Permission
    user: Me
    icon: ComponentType<SVGProps<SVGSVGElement>>
  }
}

export const exportOrders = defineAction(orders, {
  id: "orders.export",
  scope: ActionScope.global,
  can: ({ has }) => has(Permission.ordersExport), // false: shown disabled, with the catalog's notAllowed
  run: () => api.exportOrders(),
})

export const blockCustomer = defineAction(customers, {
  id: "customers.block",
  can: ({ has }) => has(Permission.customersBlock) || Hidden, // not rendered
  confirm: { tone: Tone.destructive },
  run: (row) => api.block(row.id),
})

export const refund = defineAction(orders, {
  id: "orders.refund",
  can: ({ row }) => row?.can?.refund, // the backend decided for this row: { allowed, reason }; absent, it decides on the call
  input: { amount: money({ label: "Amount", required: true, min: 1 }) },
  run: (row, input) => api.refund(row.id, input),
})

export const app = defineApp({
  resources: [orders, customers],
  actions: [exportOrders],
  permissions: Permission,
  me: () => api.me(), // GET /me: { id, name, permissions: ["orders.export", …] }
})

app.as(me).check(refund, { on: order }) // { kind: "denied", reason: "Only paid orders can be refunded.", rule: "orders.refund:can" }
```

| `can` returns                                | Result                                                         |
| -------------------------------------------- | -------------------------------------------------------------- |
| `true` (or no `can`)                         | allowed                                                        |
| `false`                                      | denied, with the catalog's `notAllowed` sentence (overridable) |
| `{ allowed: false, reason }`, a `Capability` | denied with that reason                                        |
| `Hidden`                                     | the control isn't rendered; an agent step is `unavailable`     |

- `permissions` is an `as const` object of the names `GET /me` sends. Register it first (`interface Register { permissions: typeof Permission }`, as above): `has` then takes only its values, and `has("orders.exprt")` doesn't compile. `defineApp` can't type `has` on its own, since every `can` is written before the app. Unregistered, `has` takes any string, and a name the app doesn't declare is never held, whatever the server sends: asking for one warns in development, once. Register `user` too and `can` gets it typed. Register `icon` and every `icon` (an action's, a resource's, a nav item's, a command's, a notification kind's) takes that type: `ComponentType<SVGProps<SVGSVGElement>>` for lucide's; without it, `icon` is `unknown`.
- `me: () => api.me()` reads the signed-in person, with their `permissions: string[]`. `app.permissions` and `app.me` keep both.
- `can` gets a `CanContext`, `{ has, user }`. An action's adds `row` for a row or bulk action; a global action has no `row`. No `can` gets the input: its schema and the server judge it. A resource's `can` gets `verb` (`ResourceAction`) and the `row` for a verb about one. A column, field or export column takes `can: ({ has }) => boolean` and is left out when it answers `false`.
- `row.can` is the backend's answer by action key, `Record<string, Capability>` with `Capability = { allowed, reason? }` ([3.8](#38-the-backend-contract-app-sdk-openapi)). It's optional, so type it so and read it as `row?.can?.refund`: a row without it is allowed, and the backend decides on the call. A `can` that throws never breaks a render: its decision is `unknown`, "This couldn't be checked", and development warns.
- `can` blocks: what it refuses is never sent, from a press, an agent's step, `app.as(user).run`, a workflow transition, a board's move, an update or a remove, and `check` and `run` always agree. A row action asked with no row (a header button, ⌘K, an agent's tool list, a select-all by `TargetKind.query`) gets `row: undefined`, typed `T | undefined`, and its answer stands: `row === undefined || row.can?.refund` offers a bulk action on a select-all, whose rows the server refuses one by one (`BulkResult.failed`). A run or a write by id reads the row first. Rows stay fresh through the cache (invalidated after writes, refetched by policy), and a 403 or 409 refreshes them.
- `canDecision(answer, { notAllowed, hidden })` turns an answer into a `Decision`; `hasFor(user)` builds `has` from a user's `permissions`.
- `app.as(user)` is the app acting for someone (`app.as(user, { agent: { id, name, grant } })` for their agent, `app.as(null)` for nobody). `check(what, { on })` is synchronous: it answers a `Decision` for the rows in `on`, never ids. Every decision but `allowed` carries its sentence as `reason`, so `decision.kind === DecisionKind.allowed ? undefined : decision.reason` is why it can't run. `run(what, { on, input })` reads ids first, checks, runs, and records the audit entry. `what` is an action or `[verbs, resource]` with `ResourceAction`s.
- In React, `<DataLayer app={app} user={user}>` acts as `app.as(user)`: the server passes the user, which is JSON. Without `user` the `DataLayer` reads `app.me()` through the cache (`meQueryOf(app)` from `/query`, so the app's own `useQuery(meQueryOf(app))` shares the request). Until it answers, every check is `unknown` (`RefusalKind.unknown`, "Still checking who's signed in"): controls are off with that reason, never "You don't have permission". If it fails, the person isn't taken for anonymous: checks stay `unknown` ("Couldn't check who's signed in"), the page shows the error with a Try again, and `useMe()` answers `{ status, error, retry }` (`SessionStatus`). `usePermission(Permission.ordersExport)` answers `boolean`, and `useAction(action, { on: row }).decision` the decision for an action. Outside a `DataLayer`, `useAction(action, { as: app.as(user) })` needs no provider.

Routes ask too: `nav.checkPath(path, { session })` asks the screen's verb (`list`, `create`, `get`, `update`) through the resource's `can`, or its item's `can`; the `nav-screen` block shows the catalog's `forbiddenPage`, and `navPage` doesn't read the data of a screen the session may not open.

<!-- reference . permissions -->

```ts
/**
 * What an app tells the package about itself, by declaration merging:
 * `declare module "@eskais/app-sdk" { interface Register { permissions: typeof Permission; user: Me; icon: Icon } }`.
 * With `permissions`, `has` takes only their values, so a misspelt name fails to compile; with `user`, `can` gets it
 * typed; with `icon`, every `icon` takes that type: `ComponentType<SVGProps<SVGSVGElement>>`.
 */
interface Register {}

/** A permission name the app declares: a value of its registered `permissions`, any string before it registers them. */
type PermissionName = Register extends {
  permissions: infer Names
}
  ? Names extends Readonly<Record<string, string>>
    ? Names[keyof Names]
    : string
  : string

/** What an `icon` takes, as the app registered it: `unknown` before it does. */
type RegisteredIcon = Register extends {
  icon: infer Icon
}
  ? Icon
  : unknown

/** The signed-in person as the app registered it: `unknown` before it does. */
type RegisteredUser = Register extends {
  user: infer User
}
  ? User
  : unknown

/** Whether the person holds `permission`, as the server's `GET /me` sent it. A name the app doesn't know is never held. */
type Has = (permission: PermissionName) => boolean

/** What `can` gets on every check: the person's permissions as `has`, and the person. A row action gets its `row`. */
type CanContext = {
  readonly has: Has
  readonly user: RegisteredUser | null
}

/** Leave the control out instead of showing it off: `can: ({ has }) => has(Permission.customersBlock) || Hidden`. */
declare const Hidden: unique symbol
type Hidden = typeof Hidden

/** The backend's answer for one row and action, `row?.can?.refund`: `reason` is the sentence a disabled control shows. */
type Capability = {
  readonly allowed: boolean
  readonly reason?: Text | undefined
}

/**
 * What `can` answers: `true` allows; `false` refuses with the catalog's `notAllowed` sentence; a `Capability` refuses
 * with its `reason` when `allowed` is false; `Hidden` leaves the control out. `undefined`, a row the backend sent
 * without its answer (`row?.can?.refund`), allows: the backend decides on the call.
 */
type CanAnswer = boolean | Capability | Hidden | undefined
```

<!-- /reference -->

<!-- reference /auth/react use-better-auth -->

```ts
type BetterAuthSessionState<User = BetterAuthUser> = {
  data: BetterAuthSessionData<User> | undefined
  isPending?: boolean
}

/**
 * `betterAuthUser` over `authClient.useSession()`, for `DataLayer`'s `user`. A new user comes on sign-in, sign-out, a
 * role change or a new `options` object: keep it stable.
 */
declare function useBetterAuthUser<User = BetterAuthUser>(
  state: BetterAuthSessionState<User>,
  permissions: Readonly<Record<string, string>>,
  options?: BetterAuthSessionOptions<User>,
):
  | (User & {
      readonly permissions: readonly string[]
    })
  | null
```

<!-- /reference -->

<!-- reference /react use-permissions -->

```ts
/** Whether the signed-in person holds `permission`, as `GET /me` sent it: false with no one signed in. */
declare function usePermission(permission: PermissionName): boolean
```

<!-- /reference -->

<!-- reference /auth/react use-reauthenticate -->

```ts
/**
 * While mounted, calls that fail with `unauthorized` or `session-expired` wait for `handler`, and run again once it
 * resolves `true`. An inline `handler` keeps its place: the latest one runs.
 */
declare function useReauthenticate(handler: Reauthenticate): void
```

<!-- /reference -->

### 5.4 A backend that owns the session

When the backend keeps the session behind an httpOnly cookie (`POST /api/session { email }` signs in, `GET /api/session` answers `{ user }` or 401, `DELETE /api/session` signs out) and the app proxies `/api/*` on its own origin, `backendSession(options)` is that contract:

```ts
import { backendSession } from "@eskais/app-sdk/auth"
import { defineErrors } from "@eskais/app-sdk"

export const account = backendSession<User>()
export const errors = defineErrors({ reauthenticate: account.reauthenticate })
```

- `read({ backend?, signal? })` answers the user, or `null` on a 401; any other failure rejects. The browser's default backend is `createBackendClient()`, on the page's own origin; on the server pass `createBackend(…)` from `@eskais/app-sdk/next/server`, which forwards the request's cookie.
- `signIn` is an action posting `{ email, password? }` that resolves with the user. A 422 or a Spring 400 keeps its field errors; a 401 or 403 becomes a validation failure with the code `invalid_credentials` (`SignInCode`), so it never asks to sign in again.
- `signOut` is an action that awaits `endSession(SessionEndReason.logout)`, then sends `DELETE`; a 401 counts as signed out already.
- `reauthenticate`, given to `defineErrors`, makes a 401 on any call end the session (`expireSession()`, so every tab) and load `signInPath?next=<the page>` (`onExpired` replaces the page load). It resolves `false`, so the call fails.
- `expire()` does the same for a session the backend revoked without a failed call.
- `signOut` announces the end to the other tabs after the `DELETE`. `attach()` (or `useSharedSessionEnd(account)` while mounted) makes this tab follow the others' sign-out or expiry to `signInPath`, with `?next=` after an expiry; `crossTab: { name, channel }` sets its channel.
- `path` (`/api/session`), `signInPath` (`/sign-in`), `user` (the body's `user` by default) and `read`, `signIn` or `signOut` fit another backend's shape.
- The `nav-sign-in` block words a sign-in failure from the catalog's `session` (`emailRequired`, `passwordRequired`, `unknownAccount`, `wrongCredentials`); other field errors keep the backend's words.
- `safeNextPath(raw, fallback)` keeps a `next` value only when it stays on the app's origin. `backendRewrites(baseUrl, prefixes)` gives `next.config`'s `rewrites()` for the proxy.
- `createBackendClient({ baseUrl, fetch, headers, credentials, cache, errors, errorFormat })` is the fetch under it: it joins the path, sends and reads JSON, and rejects with a `ServiceFailure` read from RFC 9457, `{ message, code, errors }` (at the top or under `error`) or Spring bodies, or by the `errorFormat` its services take ([3.5](#35-error-formats)), classified by `errors` when given.

The `nav-sign-in` block draws the sign-in page (`NavSignIn`) and the sign-out button (`NavSignOut`).

<!-- reference /auth backend -->

```ts
type SignInInput = {
  email: string
  password?: string | undefined
}

/** The codes a sign-in failure carries, which `signInErrors` words. */
declare const SignInCode: {
  readonly invalidCredentials: "invalid_credentials"
  readonly unknownEmail: "unknown_email"
  readonly required: "required"
}
type SignInCode = (typeof SignInCode)[keyof typeof SignInCode]

type BackendSessionOptions<User, Input> = {
  /** `/api/session` by default: `GET` reads it, `POST` signs in, `DELETE` signs out. */
  path?: string
  /** The browser's, on the page's own origin, by default. The server passes its own to `read`. */
  backend?: Backend
  /** The user in a `GET` or `POST` answer: its `user` by default. */
  user?: (body: unknown) => User | null | undefined
  /** Over the `GET`; `null` for nobody. */
  read?: (backend: Backend, signal?: AbortSignal) => Promise<User | null>
  /** Over the `POST` of the input. */
  signIn?: (input: Input, backend: Backend, context: CallContext) => Promise<User>
  /** Over the `DELETE`. */
  signOut?: (backend: Backend, context: CallContext) => Promise<void>
  /** `/sign-in` by default. */
  signInPath?: string
  /**
   * Where an expired or ended session goes, as `signInPath` (with `?next=…` once expired); a full page load by default,
   * which drops every cache.
   */
  onExpired?: (href: string) => void
  /** For `attach`: a name separates apps on one origin. */
  crossTab?: {
    name?: string
    channel?: TabChannel
  }
}

/** On the server, `backend` forwards the request's cookie. */
type SessionReadOptions = {
  backend?: Backend | undefined
  signal?: AbortSignal | undefined
}

type BackendSession<User, Input = SignInInput> = {
  readonly path: string
  readonly signInPath: string
  /**
   * The signed-in user, or `null` on a 401. Any other failure rejects. On the server, pass the backend that forwards
   * the request's cookie.
   */
  read(options?: SessionReadOptions): Promise<User | null>
  /** Resolves with the user. A 401 or 403 rejects as a validation failure coded `invalid_credentials`, never a session end. */
  readonly signIn: Action<undefined, Input, User>
  /**
   * Runs `endSession("logout")` first, so drafts flush and leases go back; a 401 counts as signed out already. Then
   * tells the other tabs.
   */
  readonly signOut: Action<undefined, void, void>
  /**
   * For `defineErrors({ reauthenticate })`: a 401 or an expired session on any call ends the session and opens the
   * sign-in page with `next` set to the page the person was on. Resolves `false`, so the call fails.
   */
  readonly reauthenticate: Reauthenticate
  /** For a session the backend revoked without a failed call: `expireSession()`, then the sign-in page with `next`. */
  expire(): Promise<void>
  /** Follows a sign-out or an expiry in another tab of the app to the sign-in page. Returns the detach. */
  attach(): () => void
}

/**
 * A session the backend owns behind a cookie: `GET` reads it, `POST { email }` signs in, `DELETE` signs out, at
 * `/api/session` unless `path` says otherwise.
 */
declare function backendSession<User, Input = SignInInput>(
  options?: BackendSessionOptions<User, Input>,
): BackendSession<User, Input>

type BackendQuery = Readonly<Record<string, unknown>> | URLSearchParams

type BackendRequest = {
  method?: HttpMethod
  /** Arrays repeat the parameter; `undefined`, `null` and `""` are left out. */
  query?: BackendQuery
  /** Sent as JSON, unless it's a string, `FormData`, `Blob`, `URLSearchParams` or `ArrayBuffer`. */
  body?: unknown
  headers?: Readonly<Record<string, string>>
  signal?: AbortSignal | undefined
}

type Backend = {
  /** The parsed JSON body, `undefined` when it's empty. Rejects with a `ServiceFailure` for a failed status. */
  request<T = unknown>(path: string, request?: BackendRequest): Promise<T>
  get<T = unknown>(path: string, request?: BodylessRequest): Promise<T>
  post<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  put<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  patch<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  delete<T = unknown>(path: string, request?: BodylessRequest): Promise<T>
  /** The response as it came, for a body that isn't JSON; a failed status still rejects. */
  response(path: string, request?: BackendRequest): Promise<Response>
  url(path: string, query?: BackendQuery): string
  /** `""` for the page's own origin. */
  readonly baseUrl?: string
  readonly credentials?: RequestCredentials
  /** The client's own headers (CSRF, tenant), read now; uploads send them to the backend. */
  headers?(): Promise<Readonly<Record<string, string>>>
}

type BackendClientOptions = {
  /** `""` by default: the page's own origin, which proxies `/api/*` to the backend. */
  baseUrl?: string
  fetch?: typeof fetch
  /** Read on every call. */
  headers?: () => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `same-origin` by default, so the session cookie goes along. */
  credentials?: RequestCredentials
  cache?: RequestCache
  /** Classifies a failure, so its `codes` give the error its reason before it rejects. */
  errors?: Errors
  /** How the backend writes a failure: `auto` by default, a preset or the `ErrorParser` its services take. */
  errorFormat?: ErrorFormat | ErrorParser
}

/**
 * A fetch for the app's backend: joins `baseUrl` and the path, sends JSON, reads JSON, and rejects a failed status
 * with a `ServiceFailure` read from its body by `errorFormat` (by default RFC 9457, `{ message, code, errors }`, the same
 * under `error`, Spring's `errors`).
 */
declare function createBackendClient(options?: BackendClientOptions): Backend

/**
 * The path, query and hash of `raw` when it stays on this origin, `fallback` otherwise. Takes a search param's value
 * as it comes, a list included.
 */
declare function safeNextPath(raw: unknown, fallback?: string): string

type BackendRewrite = {
  source: string
  destination: string
}

/**
 * For `next.config`'s `rewrites()`: each path prefix (`/api` by default) of the app's origin goes to the same path on
 * `baseUrl`, so the browser calls its own origin and the backend's cookie stays first-party.
 */
declare function backendRewrites(baseUrl: string, prefixes?: readonly string[]): BackendRewrite[]

type SignInErrors = {
  /** For the form as a whole; `undefined` when the fields say it all. */
  form: string | undefined
  /** By field path: `email`, `password`. */
  fields: Readonly<Record<string, string>>
}
```

<!-- /reference -->

<!-- reference /react use-nav -->

```ts
type NavState = NavSnapshot & {
  /** The router the nav follows: its own, else the `DataLayer`'s. */
  router: RouterAdapter
  location: RouterLocation
  current: NavItem | undefined
  trail: readonly TrailEntry[]
  items: readonly NavItem[]
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(id: string): Decision
}

/**
 * Attaches the nav while mounted, with the `DataLayer`'s session, and its router when its options have none: a manifest
 * shared with server code needs no `useRoutedNav`.
 */
declare function useNav<Route>(nav: Nav<Route>): NavState

type UseDocumentTitleOptions = {
  /** Default true. */
  enabled?: boolean
}

/** Sets `document.title` to the page's title in the `DataLayer`'s language. */
declare function useDocumentTitle<Route>(nav: Nav<Route>, pathname: string, { enabled }?: UseDocumentTitleOptions): void

/** For a `defineNav` without a `router`, as one shared with server code: binds it to the `DataLayer`'s router. */
declare function useRoutedNav<Route>(nav: Nav<Route>): Nav<Route>
```

<!-- /reference -->

<!-- reference /react use-url-state -->

```ts
type UseUrlStateOptions<Values = Record<string, unknown>> = UrlStateOptions<Values> & {
  /** Adds a history entry per change, so Back undoes it. Default false: a change replaces the entry. */
  push?: boolean
}

type UrlStateHookOptions = {
  /** Adds a history entry per change, so Back undoes it. Default false: a change replaces the entry. */
  push?: boolean
}

type SetUrlState<Values> = (next: Partial<Values> | ((current: Values) => Partial<Values>)) => void

/**
 * Reads the `DataLayer`'s router, so a server render of the same search params matches. A set merges into the values
 * and replaces the history entry unless `push`. Takes a `defineUrlState`, or the schema and its options.
 */
declare function useUrlState<Values extends object>(
  state: UrlState<Values>,
  options?: UrlStateHookOptions,
): readonly [Values, SetUrlState<Values>]
declare function useUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options?: UseUrlStateOptions<NoInfer<Values>>,
): readonly [Values, SetUrlState<Values>]
```

<!-- /reference -->

### 5.5 Multi-tenancy: `defineTenant`

A tenant is the workspace, organization or account a person acts in. `defineTenant` declares where the active one lives, how services send it, the person's tenants, and how to switch and create them. The session's `tenant` is the first part of `sessionScope`, so every cached read, feed, history, thread, draft (`useDraft`), local saved view (`localViews`), live subscription and job run belongs to one tenant: a switch drops the other tenant's reads before anything paints, cancels its reads in flight, and drops a write or a live event that comes back from it.

```ts
import { claimTenants, defineTenant, TenantLocation, TenantTransport } from "@eskais/app-sdk/settings"
import { restService } from "@eskais/app-sdk"

export const tenants = defineTenant({
  location: { kind: TenantLocation.path, prefix: "t" },
  send: { transport: TenantTransport.header, name: "X-Tenant-Id" },
  ...claimTenants((claims: Claims) => claims.tenants),
  canSwitch: (tenant) => tenant.role !== undefined || { allowed: false, reason: "you have no role in it" },
  field: "tenantId",
})

// On every tenant resource's service
service: restService("/api/orders", { tenant: tenants })
```

- `location` is one of `TenantLocation.path` (`/t/:tenant/…`), `TenantLocation.subdomain` (`acme.example.com`, with its `root`) or `TenantLocation.session` (a cookie, a header or the auth provider's active organization; the URL never names it).
- `send` is one of `TenantTransport.header` (`X-Tenant-Id` by default), `TenantTransport.path` (a `{tenant}` placeholder in the service's base or paths) or `TenantTransport.query` (`?tenant=`). `restService` and `springService` take the model as `tenant` and fail as forbidden, before anything leaves, without an active tenant.
- `list` reads the person's tenants, `switch` makes one active where the backend keeps it (required with `TenantLocation.session`), `create` makes one. `member` answers, on the server, whether the session belongs to a tenant; `list` decides it without one. `betterAuthTenants(authClient.organization)` and `claimTenants(read)` fill `list`, `switch`, `create` and `member` from better-auth's organization plugin or a JWT's claims.
- Permissions differ per tenant on the backend: `GET /me` answers the person's `permissions` in the active tenant. The `DataLayer` reads `me()` once, so on a switch pass the new answer as its `user`. `app.as(user, { tenant })` acts in it.
- `useTenant(tenants)` gives the tenants, the active one, `checkSwitch`, `switchTo`, `checkCreate` and `create`; `useTenantInvitations(tenants)` gives `InvitationPanel` the active tenant's invitations. `NavTenantSwitcher` (registry item `nav-tenant-switcher`) renders them, and agents switch through it.
- On the server, `requestTenant(tenants, { params, request })` reads the request's tenant and `tenantSession(tenants, session, id)` returns the session in it, or `null` when the session doesn't belong to it. `navPage`, `resourcePage` and `resourceHandler` take `tenant`: another tenant's page is `notFound()`, its route a 404, redirects stay in the tenant, and with `field` a route filters reads by it, writes it into creates and refuses to move it. In the browser, `useNextRouter({ base, tenant: tenants })` keeps the path tenant's segment: the screens' paths are inside the tenant, links and navigations stay in it, and a switch changes only the segment. `tenants.safeNextPath(next, { active })` keeps a sign-in's `next` in a tenant the person belongs to.
- `messages` loads a tenant's own words, overrides of catalog strings checked against the base messages' placeholders: see [7.10](#710-a-tenants-own-words-tenantmessages). Saved views are shared inside a tenant with `defineViewSharing` ([10.2](#102-shared-views-defineviewsharing-and-restviews)).

<!-- reference /settings tenant -->

```ts
type BetterAuthOrganization = {
  id: string
  name: string
  slug?: string | null
  logo?: string | null
  [key: string]: unknown
}

/** The organization plugin's client (`authClient.organization`), as far as tenants use it. */
type BetterAuthOrganizationClientLike = {
  list(input?: {
    fetchOptions?: {
      signal?: AbortSignal
    }
  }): Promise<BetterAuthResult<readonly BetterAuthOrganization[]>>
  setActive(input: { organizationId: string | null }): Promise<BetterAuthResult<unknown>>
  create?(input: { name: string; slug: string }): Promise<BetterAuthResult<BetterAuthOrganization>>
}

/**
 * The organization plugin as a tenant model: its organizations are the user's tenants, `setActive` switches and
 * `create` creates (with a slug from the name unless given). Spread it into `defineTenant` with the location, which
 * for the plugin's active organization is `TenantLocation.session`.
 */
declare function betterAuthTenants(organization: BetterAuthOrganizationClientLike): {
  list: TenantOptions["list"]
  switch: NonNullable<TenantOptions["switch"]>
  create?: TenantOptions["create"]
}

/**
 * Tenants from the session's claims (a JWT's payload): `list` and `member` read them, so a server checks membership
 * without a request. Pair it with `defineApp`'s `roles(user, tenant)` for the roles each tenant gives.
 */
declare function claimTenants<Claims, T extends TenantRecord = TenantRecord>(
  read: (claims: Claims) => readonly T[] | undefined,
): {
  list: TenantOptions<T>["list"]
  member: NonNullable<TenantOptions<T>["member"]>
}

/**
 * Where the active tenant lives: `path`, a segment (`/t/acme/orders`); `subdomain`, the host's first label
 * (`acme.example.com`); `session`, only the session (a cookie, a header, the auth provider's active organization),
 * which the URL never names.
 */
declare const TenantLocation: {
  readonly path: "path"
  readonly subdomain: "subdomain"
  readonly session: "in-session"
}
type TenantLocation = (typeof TenantLocation)[keyof typeof TenantLocation]

/**
 * How a service tells the backend which tenant a request is for: `header`, `X-Tenant-Id` by default; `path`, a
 * `{tenant}` placeholder in the service's base or paths (`/api/t/{tenant}/orders`); `query`, a `tenant` parameter.
 */
declare const TenantTransport: {
  readonly header: "header"
  readonly path: "path"
  readonly query: "query"
}
type TenantTransport = (typeof TenantTransport)[keyof typeof TenantTransport]

/**
 * Where a switch lands: `home`, the tenant's `home`, since the page shown may be a record the other tenant doesn't
 * have; `samePage`, the same page in the other tenant without its query or hash, which name the other tenant's rows.
 */
declare const TenantLanding: {
  readonly home: "home"
  readonly samePage: "same-page"
}
type TenantLanding = (typeof TenantLanding)[keyof typeof TenantLanding]

type TenantPlace =
  | {
      readonly kind: typeof TenantLocation.path
      /** The segment before the tenant's: `t` by default, `""` for `/acme/orders`. */
      readonly prefix?: string | undefined
    }
  | {
      readonly kind: typeof TenantLocation.subdomain
      /** The domain under which each tenant has its label: `example.com`. */
      readonly root: string
      /** Labels that are never a tenant. Default `www`. */
      readonly reserved?: readonly string[] | undefined
    }
  | {
      readonly kind: typeof TenantLocation.session
      /** A cookie a server reads it from, when the session doesn't carry it. */
      readonly cookie?: string | undefined
      /** A header a server reads it from, when the session doesn't carry it. */
      readonly header?: string | undefined
    }

type TenantSend =
  | {
      readonly transport: typeof TenantTransport.header
      readonly name?: string | undefined
    }
  | {
      readonly transport: typeof TenantTransport.path
      readonly placeholder?: string | undefined
    }
  | {
      readonly transport: typeof TenantTransport.query
      readonly name?: string | undefined
    }

/** One of the user's tenants. */
type TenantRecord = {
  readonly id: string
  readonly name: string
  /** The user's role in it, as the switcher shows it. */
  readonly role?: string | undefined
  /** An image for the switcher; the initials show without it. */
  readonly logo?: string | undefined
}

type TenantInput = {
  name: string
  slug?: string | undefined
}

type TenantAnswer = boolean | Denial | TextRefusal | Decision

/** A pending invitation to the active tenant, as `InvitationPanel` lists it. */
type TenantInvitation = {
  id: string
  role?: string
  createdBy: string
  expiresAt: string | number | Date
  invitee?: string
}

type TenantInvitationLink = {
  id: string
  url: string
  expiresAt: string | number | Date
}

type TenantInvitations<Values = undefined> = {
  list(tenant: string, context: CallContext): Promise<readonly TenantInvitation[]>
  create(
    tenant: string,
    request: {
      role: string | undefined
      values: Values
    },
    context: CallContext,
  ): Promise<TenantInvitationLink>
  revoke(tenant: string, id: string, context: CallContext): Promise<void>
}

type TenantOptions<T extends TenantRecord = TenantRecord, Values = undefined> = {
  /** Names the tenant model's queries: `tenant` by default. */
  id?: string | undefined
  location: TenantPlace
  /** Default the `X-Tenant-Id` header. */
  send?: TenantSend | undefined
  /** The tenants the session's user belongs to. */
  list(context: CallContext): Promise<readonly T[]>
  /**
   * Makes `id` the active tenant where the backend keeps it (better-auth's `organization.setActive`). Required with
   * `TenantLocation.session`; with a path or a subdomain the URL switches it, and this runs before the navigation.
   */
  switch?: ((id: string, context: CallContext) => Promise<void>) | undefined
  /** Creates a tenant for the user; without it the app creates none. */
  create?: ((input: TenantInput, context: CallContext) => Promise<T>) | undefined
  /**
   * Whether the session may act in tenant `id`, on the server, before anything reads it: a JWT's tenant claims, a
   * membership table. Default: `list` holds it.
   */
  member?:
    | ((
        id: string,
        context: {
          session: Session | undefined
          signal?: AbortSignal | undefined
        },
      ) => boolean | Promise<boolean>)
    | undefined
  /** Whether the session may switch to `tenant`; a refusal's reason reaches the agent. */
  canSwitch?: ((tenant: T, session: Session | undefined) => TenantAnswer) | undefined
  canCreate?: ((session: Session | undefined) => TenantAnswer) | undefined
  /** The rows' tenant field: `resourceHandler` filters reads by it, writes it into creates and refuses to move it. */
  field?: string | undefined
  /** Default `TenantLanding.home`. */
  landing?: TenantLanding | undefined
  /** The path inside a tenant that a switch lands on: `/` by default. */
  home?: string | undefined
  /** The active tenant's invitations, for `useTenantInvitations` and `InvitationPanel`. */
  invitations?: TenantInvitations<Values> | undefined
  /**
   * A tenant's overrides of catalog strings in a locale (`(tenant, locale) => db.messages(tenant, locale)`), or a
   * `tenantMessages(…)` with its own options. Merged over the app's catalog, cached per tenant and locale, and checked
   * against each base message's placeholders.
   */
  messages?: TenantMessagesLoader | TenantMessages | undefined
}

type TenantRequest = {
  url: string
  headers: Headers
}

type Tenant<T extends TenantRecord = TenantRecord, Values = undefined> = {
  readonly id: string
  readonly options: TenantOptions<T, Values>
  readonly location: TenantPlace
  readonly send: TenantSend
  /** The tenant a URL names: its path segment or its subdomain; `undefined` with `TenantLocation.session`. */
  fromUrl(url: string | URL): string | undefined
  /** The tenant a request is for: from its URL, or the location's cookie or header. */
  fromRequest(request: TenantRequest): string | undefined
  /** `path` without its tenant segment; unchanged unless the location is a path. */
  within(path: string): string
  /**
   * `path`, a path inside a tenant, in tenant `id`: `/t/id/path` for a path location, an absolute URL on `id`'s subdomain
   * (with `from`'s protocol and port) for a subdomain one, `path` itself otherwise.
   */
  href(path: string, id: string, from?: string | URL): string
  /** Where a switch from `current` (a path, with its query and hash) to `id` lands. */
  landing(current: string, id: string, from?: string | URL): string
  /**
   * `safeNextPath`, and a path that names a tenant other than `active` that `allowed` doesn't accept lands on
   * `active`'s home: a sign-in link can't drop someone into another tenant's page.
   */
  safeNextPath(
    raw: unknown,
    options: {
      active: string | undefined
      allowed?: (id: string) => boolean
      fallback?: string
    },
  ): string
  /** Whether the session may act in tenant `id`: `member`, else `list` holds it. */
  isMember(
    id: string,
    context: {
      session: Session | undefined
      signal?: AbortSignal | undefined
    },
  ): Promise<boolean>
  /** Refuses an unknown tenant or one `canSwitch` refuses; the active one is allowed. */
  checkSwitch(
    id: unknown,
    context: {
      session: Session | undefined
      tenants: readonly T[] | undefined
      locale?: Locale | undefined
    },
  ): Decision
  checkCreate(context: { session: Session | undefined; locale?: Locale | undefined }): Decision
  /** The overrides of `options.messages`; `undefined` without them. */
  readonly messages: TenantMessages | undefined
  /** `base` with tenant `id`'s overrides; `base` itself without `options.messages`. */
  locale(id: string, base: Locale): Promise<TenantLocale | Locale>
}

/**
 * A tenant model: where the active tenant lives (a path segment, a subdomain or the session alone), how services
 * send it, the user's tenants, and how to switch and create them. The session's `tenant` scopes every cached read,
 * draft, saved view and job, so a switch never shows another tenant's rows.
 */
declare function defineTenant<T extends TenantRecord = TenantRecord, Values = undefined>(
  options: TenantOptions<T, Values>,
): Tenant<T, Values>

/** `key` in the session's tenant, for a store that outlives a switch: `draft@acme`. */
declare function tenantKey(key: string, session: Parameters<typeof tenantOf>[0]): string

type AnyTenant = Tenant<any, any>
```

<!-- /reference -->

<!-- reference /settings i18n -->

```ts
/**
 * Why an override was left out: `unknownKey`, no base message has its key; `syntax`, it isn't valid ICU MessageFormat;
 * `placeholders`, its arguments differ from the base message's; `notText`, its value isn't a string; `loadFailed`, the
 * loader threw, so the whole catalog fell back to the base.
 */
declare const OverrideIssueCode: {
  readonly unknownKey: "unknown-key"
  readonly syntax: "invalid-syntax"
  readonly placeholders: "placeholders"
  readonly notText: "not-text"
  readonly loadFailed: "load-failed"
}
type OverrideIssueCode = (typeof OverrideIssueCode)[keyof typeof OverrideIssueCode]

/** Thrown in `strict` mode for an invalid override. */
declare class OverrideError extends Error {
  readonly issue: OverrideIssue
  constructor(issue: OverrideIssue)
}

/**
 * Per-tenant overrides of catalog strings, merged over a base `Locale` (the shipped catalog and the app's messages).
 * Each override must name a message the base has and keep its ICU arguments: one that drops or adds a placeholder, or
 * doesn't parse, is left out (`issues`, `onReject`, a console warning in development) and the base message shows. A
 * loader that throws serves the base and is asked again next time. Catalogs are cached per tenant and locale.
 */
declare function tenantMessages(options: TenantMessagesOptions): TenantMessages
```

<!-- /reference -->

<!-- reference /settings/react use-tenant -->

```ts
type TenantState<T extends TenantRecord> = {
  /** The session's active tenant. */
  activeId: string | undefined
  active: T | undefined
  /** `undefined` until the list loads. */
  tenants: readonly T[] | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** Refuses an unknown tenant, one `canSwitch` refuses, or any while the list loads; the active one is allowed. */
  checkSwitch: (id: T["id"]) => Decision
  /**
   * Stops every read in flight, runs the tenant's `switch` and lands on the tenant's page: the `DataLayer` drops the
   * other tenant's reads before anything shows. Resolves to the refusal when `checkSwitch` refuses.
   */
  switchTo: (id: T["id"]) => Promise<Decision>
  checkCreate: () => Decision
  /** Rejects when `checkCreate` refuses; `{ switch: true }` switches to the new tenant. */
  create: (
    input: TenantInput,
    options?: {
      switch?: boolean
    },
  ) => Promise<T>
}

/**
 * The user's tenants (cached per user, across switches), the active one, and switching and creating them, with the
 * checks agents and controls read.
 */
declare function useTenant<T extends TenantRecord, Values>(tenant: Tenant<T, Values>): TenantState<T>

type TenantInvitationsState<Values> = {
  invitations: readonly TenantInvitation[]
  /** For `InvitationPanel`'s `status`. */
  status: ReadStatus
  error: unknown
  onRetry: () => void
  onCreate: (request: { role: string | undefined; values: Values }) => Promise<TenantInvitationLink>
  onRevoke: (id: string) => Promise<void>
}

/**
 * The active tenant's invitations from the tenant's `invitations`, keyed by the session's scope, as `InvitationPanel`
 * takes them: `<InvitationPanel {...useTenantInvitations(tenant)} aria-label="Invitations" text={…} />`.
 */
declare function useTenantInvitations<T extends TenantRecord, Values>(
  tenant: Tenant<T, Values>,
): TenantInvitationsState<Values>
```

<!-- /reference -->

### 5.6 An agent acting for a person: `session.actAs`

An agent that works for a signed-in person gets their session, narrowed: `session.actAs(agent, { permissions })` returns a session with the person's `has` and an `attenuation`, the agent's grant, which every check asks after the person's own permissions, so the agent never does more than the person may.

```ts
import { AgentAccess } from "@eskais/app-sdk"

const assistant = session.actAs({ id: "assistant", name: "Assistant" }, { permissions: AgentAccess.readOnly })
assistant.attenuation?.("orders.refund") // { allowed: false, reason: "Assistant acts for you read-only" }

const refunds = session.actAs({ id: "assistant", name: "Assistant" }, { permissions: [refund.id] })
refunds.attenuation?.("orders.remove") // { allowed: false, reason: "Assistant wasn't granted orders.remove for you" }
```

- `permissions` is `AgentAccess.readOnly` (the read uses: `list`, `get`, `history`, `export`), a list of the uses it may (`[refund.id, ResourceAction.update]`), or both (`{ readOnly: true, allow: [refund.id] }`). Without it the agent has the person's permissions.
- A refusal names the agent and says the grant is why, in the request's or the layer's language (`governance.readOnlyAgent`, `governance.notGranted` in the catalogs). The person's own refusal (a `can`) comes first and keeps its reason.
- `actors` lists the chain, the agent first and then the person; `actAs` on an agent's session narrows it again and adds the next agent. The audit log reads the chain.
- `app.as(user)`, `createSession` and `tenants.viewIn(session, id)` all have `actAs`. `app.as(user, { agent: { id, name, grant } })` is the same narrowing from the app.
- In React, the `DataLayer`'s `agent={{ id, name, permissions }}` is the agent that drives the page, and `useAgentSession()` is the person's session as that agent: `ResourceActionAgent` runs with it.

### 5.7 What the server answers: 403 and 202

`can` only shapes the screen; the server decides every call again, and its answer ends in the same result whichever control, agent tool or test made the call.

- A 403 is the server's decision: `run` resolves `{ ok: false, reason: ActionFailure.denied, decision }`, the decision `denied`, `rule: "server"`, with the server's sentence (`reason`, `message`, `detail` or `error` in the body) or the catalog's `notAllowed`. A body that is a `Decision` is taken as it is. A 401 is not a decision: the session ended ([4.4](#44-signing-in-again)).
- A 202 means the backend took the call and someone there decides it later (an approval, a review, a queue): nothing changed yet. `restService` (`springService` too) throws a `PendingError` for it, also for an action's `request` it sends, and a `run` of your own throws one (`throw new PendingError(reason)`); the run resolves `{ ok: false, reason: ActionFailure.pending, message }`, shown as a warning notice with the reason, and the audit entry's outcome is `pending`, "Waiting for approval". The frontend keeps no approval state: what is waiting, and who approves it, is the backend's.

```ts
import { ActionFailure, defineAction, PendingError, problemDetailError } from "@eskais/app-sdk"

export const refund = defineAction(orders, {
  id: "orders.refund",
  run: async (row, input: { amount: number }) => {
    const response = await fetch(`/api/orders/${String(row.id)}/refund`, {
      method: "POST",
      body: JSON.stringify(input),
    })
    if (response.status === 202) throw new PendingError((await response.json()).reason)
    if (!response.ok) throw await problemDetailError(response)
  },
})

const result = await app.as(me).run(refund, { on: 7, input: { amount: 600 } })
if (!result.ok && result.reason === ActionFailure.pending) notify(result.message) // "A manager approves refunds over 500 €."
```

## 6. Routers and navigation

### 6.1 Routers

A `RouterAdapter` is what views, the navigation, drafts and URL state follow: `location()`, `navigate(to, { replace })`, `href(to)` and `subscribe`. The `DataLayer` takes one as `router`, and every definition that needs one reads it there.

| Router                    | For                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| `historyRouter({ base })` | the browser's history, with real paths                                                       |
| `hashRouter()`            | `#/customers` paths, for a static host                                                       |
| `memoryRouter(initial)`   | tests, server renders and embedded screens; `MemoryRouter` also lists the entries it visited |
| `tanstackRouter(router)`  | an app on TanStack Router (code or file routes)                                              |
| `useNextRouter({ base })` | the Next.js App Router, from `@eskais/app-sdk/next` ([Next.js](#16-nextjs))                  |

### 6.2 `defineNav`

The navigation manifest: groups of items (`navItem(resource)` for a resource, or `{ id, label, to, can }`), with their badges (`count(...)`), shortcuts and the session that may see them. `NavShell`, `NavCommand` and `NavBreadcrumb` draw it ([Navigation blocks](#172-navigation-blocks)).

```ts
import { defineNav, navItem } from "@eskais/app-sdk"

import { Permission } from "./permissions"

export const nav = defineNav({
  items: [
    { group: "operations", label: "Operations", items: [navItem(customers, { shortcut: "g c" })] },
    {
      group: "system",
      label: "System",
      items: [{ id: "settings", label: "Settings", to: "/settings", can: ({ has }) => has(Permission.settingsRead) }],
    },
  ],
})
```

- An item's `can` is a `ResourceAction`, asked of its resource's `can`, or a function that answers as an action's `can` does; without permission the item doesn't show. `visibleGroups()` and `visibleItems()` keep what the session may see; `check(item)`, `checkPath(pathname)` and `checkNavigate(id)` say why one is refused.
- `navigate(id)` goes to the page when `checkNavigate` allows it and returns `true`; otherwise it stays and returns the refusal. `pin` and `unpin` return a `Decision` the same way.
- An item's `shortLabel` is a shorter name for the bottom bar and its More ("Orders" for "Purchase orders"); the sidebar, breadcrumb and palette show `label`, and the palette also matches `shortLabel`.
- `current()`, `trail()` and `documentTitle()` follow the router's path; favourites, recents and folded groups persist in the nav's preference store.
- Agents use the manifest through the blocks: `navigate`, `pin` and `unpin` by item id and the `pages` list on `NavShell`'s "Pages" group, and `search` and `run` on the palette (17.2), each refused with the reason `checkPath` gives a person.
- A shortcut is a `Shortcut`: up to three of `mod`, `ctrl`, `meta`, `alt` and `shift`, then a lower-case key (`"mod+shift+r"`, `"?"`, `"escape"`), or two keys in a row (`"g c"`). `"mod+shfit+r"` fails to compile, and `app-sdk check` reports one the compiler didn't see (from JavaScript or a cast); `isShortcut(text)` asks the same at run time.
- `shortcuts()` is the `defineShortcuts` of the items' shortcuts: `check(id)` and `run(id)` return a `Decision`, and collisions are reported in development.
- `defineUrlState(schema)` reads and writes typed values in the search params; `useUrlState(schema)` does it on the `DataLayer`'s router.

<!-- reference . navigation -->

```ts
/** No key press from the palette or an agent. */
type ShortcutContext = {
  readonly router: RouterAdapter | undefined
  readonly event: KeyboardEvent | undefined
  readonly session?: Session | undefined
}

type ShortcutDef = {
  /** Stable: conflicts and runs by id use it. */
  id: string
  /** `"n"`, `"mod+k"`, `"shift+?"` or a sequence `"g o"`; `mod` is ⌘ on Apple's platforms, Ctrl elsewhere. */
  keys: Shortcut
  run: (context: ShortcutContext) => void
  /** Checked on each press, with the session the manifest was attached or asked with. */
  can?: (session: Session | undefined) => boolean | Denial | TextRefusal | Decision
  label: Text
  group?: Text
  /** Default true. */
  palette?: boolean
}

type Shortcuts = {
  readonly entries: readonly ShortcutDef[]
  find(id: string): ShortcutDef | undefined
  /** The entry's `can`, asked with `context.session`. */
  check(id: string, context?: CheckContext): Decision
  run(id: string, context?: Partial<ShortcutContext>): Decision
  conflicts(): ShortcutConflict[]
  /** `more` comes after this manifest's entries. */
  with(more: Shortcuts | readonly ShortcutDef[]): Shortcuts
  /** Listens on `target`, the document by default; `NavShell` and `NavCommand` already do. Returns the cleanup. */
  attach(options?: { target?: EventTarget; router?: RouterAdapter; session?: Session | undefined }): () => void
}

/** Throws on two entries with one id; keys that collide are reported in the console in development. */
declare function defineShortcuts(entries: readonly ShortcutDef[]): Shortcuts

type KeyBinding = {
  keys: string
  run: (event: KeyboardEvent) => void
}

type NavCount = {
  readonly resource: AnyResource
  readonly filter: Record<string, unknown>
  readonly tone?: ToneName
  /** In ms; off by default. */
  readonly refresh?: number
}

type NavBadge =
  | NavCount
  | {
      count: () => Promise<number>
      refresh?: number
      tone?: ToneName
    }
  | string
  | number

declare function count(
  resource: AnyResource,
  filter?: Record<string, unknown>,
  options?: {
    tone?: ToneName
    refresh?: number
  },
): NavCount

/** Who sees a nav item: a resource's verb asks the resource's `can`; a function answers as an action's does. */
type NavCan = ResourceAction | ((context: CanContext) => CanAnswer)

/** A resource's screen at a path. */
type ResourcePlace = {
  /** Bound to the parent record in the path for a resource with a `scope`. */
  resource: AnyResource
  screen: ScreenKind
  /** As the resource parses it: a number for numeric ids. */
  id: unknown
  /** Without the mount `base`. */
  pathname: string
  /** The `hasMany` tab segment: `orders` in `/customers/7/orders`. */
  tab?: string
}

/** A page of the app's own: an item with a `screen`. */
type PagePlace = {
  item: NavItem
  pathname: string
  resource?: undefined
}

type NavPlace = ResourcePlace | PagePlace

type AnyResourceScreens = ResourceScreens<any, any, any>

type NavItem = {
  id: string
  label: Text
  /** A shorter name for the bottom bar and its More, like "Orders" for "Purchase orders"; the palette matches it. */
  shortLabel?: Text
  to: string
  icon?: RegisteredIcon | undefined
  /** `NavMatch.prefix` by default. */
  match?: NavMatch | ((pathname: string) => boolean)
  children?: readonly NavItem[]
  badge?: NavBadge
  /** Hidden without permission. */
  can?: NavCan
  shortcut?: Shortcut
  keywords?: readonly string[]
  mobile?:
    | boolean
    | {
        order: number
      }
  /** Where it shows: `sidebar`, `mobile`, `more` and `palette`. `[]` is a page off every menu, with its `screens`. */
  placements?: readonly string[]
  resource?: AnyResource
  /** Components of the app's own in place of the resource's screens (`navItem` types them), over its `routes`. */
  screens?: AnyResourceScreens
  /**
   * A page that belongs to no resource, like Today: `NavScreen`, `navPage` and `tanstackRoutes` show it at `to`, under
   * the item's `can` and title. With a `match`, it also has the paths that matches.
   */
  screen?: ScreenComponent<NavPageProps>
}

/** What an item's `screen` gets. */
type NavPageProps = {
  item: NavItem
  /** Without the mount `base`: the rest of the path for an item with a `match`. */
  pathname: string
}

/** Whether a `collapsible` group is folded is kept in `preferences`; it opens when the current page is in it. */
type NavGroup = {
  group: string
  label?: Text
  collapsible?: boolean
  items: readonly NavItem[]
}

type TrailEntry = {
  id: string
  label: Text
  to: string
  item?: NavItem
  record?: {
    resource: AnyResource
    id: string
  }
  screen?: typeof ScreenKind.create | typeof ScreenKind.edit
}

type NavRouteBuilder<Route> = (nav: Nav<Route>) => Route[]

type NavOptions<Route = unknown> = {
  /**
   * For a nav used outside React. Leave it out in a definition shared with server code: `nav.attach({ router })` binds
   * one while attached, and `useNav` attaches the `DataLayer`'s.
   */
  router?: RouterAdapter
  items: readonly (NavGroup | NavItem)[]
  preferences?: PreferencesStore
  title?: (trail: readonly TrailEntry[], locale: Locale | undefined) => string
  routes?: NavRouteBuilder<Route>
  /** Default 5. */
  recents?: number
  /** `nav.shortcuts()` puts the pages' own before them. */
  shortcuts?: Shortcuts | readonly ShortcutDef[]
}

type NavSnapshot = {
  favorites: readonly string[]
  recents: readonly string[]
  collapsed: readonly string[]
}

type Nav<Route = unknown> = {
  /** The attached router, else the options' one, else a memory router. */
  readonly router: RouterAdapter
  /** The attached session. */
  readonly session: Session | undefined
  readonly options: NavOptions<Route>
  groups(): readonly NavGroup[]
  /** The groups with the items the session may open; the nav's session by default. */
  visibleGroups(context?: CheckContext): readonly NavGroup[]
  items(): readonly NavItem[]
  /** The items the session may open; the nav's session by default. */
  visibleItems(context?: CheckContext): readonly NavItem[]
  find(id: string): NavItem | undefined
  /** The item's `can`; the nav's session by default. */
  check(item: NavItem, context?: CheckContext): Decision
  /** A resource's screen asks for its use, any other page its item's `can`. The nav's session by default. */
  checkPath(pathname?: string, context?: CheckContext): Decision
  /** Whether the session may open the page; the nav's session by default. */
  checkNavigate(id: string, context?: CheckContext): Decision
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(
    id: string,
    options?: {
      replace?: boolean
    },
  ): Decision
  current(pathname?: string): NavItem | undefined
  trail(pathname?: string): readonly TrailEntry[]
  documentTitle(pathname?: string, locale?: Locale): string | undefined
  /**
   * What the manifest has at a path: an item's own `screen`, else a resource's screen. `undefined` for a path it
   * doesn't have.
   */
  placeAt(pathname?: string): NavPlace | undefined
  /** The resource's own components: its item's `screens` over its `routes`'. */
  screensOf(resource: AnyResource): AnyResourceScreens
  /** The items' resources, after the resources with a `scope` under them, whose nested paths come first. */
  resources(): readonly AnyResource[]
  routes(): Route[]
  getSnapshot(): NavSnapshot
  subscribe(listener: () => void): () => void
  isFavorite(id: string): boolean
  pin(id: string): Decision
  unpin(id: string): Decision
  isCollapsed(group: string): boolean
  /** Refuses a group that doesn't exist or isn't `collapsible`. */
  setCollapsed(group: string, collapsed: boolean): Decision
  groupOf(id: string): NavGroup | undefined
  /**
   * Loads the favorites, recents and folded groups, and records each page `router` shows. While attached, the nav's
   * `router` and `session` are the context's. Returns the detach.
   */
  attach(context?: AttachContext): () => void
  /**
   * Each page the session may open with a `shortcut` (grouped as the catalog's `goTo`, kept out of the palette), then
   * the manifest's own, run under this nav's router.
   */
  shortcuts(): Shortcuts
}

type AnyNav = Nav<any>

/** `screens` gives components of the app's own for its list, record, create and edit pages, typed for its records. */
declare function navItem<T, Id, F>(
  resource: Resource<T, Id, F>,
  overrides?: Omit<Partial<NavItem>, "screens"> & {
    screens?: ResourceScreens<T, Id, F>
  },
): NavItem

declare function defineNav<Route = unknown>(options: NavOptions<Route>): Nav<Route>

type RouterLocation = {
  pathname: string
  search: string
  hash: string
}

type NavigateOptions = {
  replace?: boolean | undefined
}

interface RouterAdapter {
  kind: RouterKind
  /** The same object until it changes. */
  location(): RouterLocation
  subscribe(listener: () => void): () => void
  /** `to` may carry a query: `/customers/7?tab=orders`. */
  navigate(to: string, options?: NavigateOptions): void
  href(to: string): string
  /** Asks before leaving while `when()` holds; `ask` resolves to true to leave. */
  block?(when: () => boolean, ask: () => Promise<boolean>): () => void
  /**
   * Set by a router that keeps a path tenant's segment itself (`useNextRouter({ tenant })`), whose paths are inside
   * the tenant: goes where a switch to tenant `id` lands, the tenant's `landing`. `useTenant` switches through it.
   */
  switchTenant?: ((id: string) => void) | undefined
}

declare function splitPath(path: string): RouterLocation

declare function joinPath(location: { pathname: string; search: string }): string

type HashRouterOptions = {
  /** Default `"#"`. */
  prefix?: string
  window?: BrowserWindow
}

/** The server never sees the route, so there's no server rendering, and it clashes with OAuth's implicit flow. */
declare function hashRouter(options?: HashRouterOptions): RouterAdapter

type HistoryRouterOptions = {
  base?: string
  window?: BrowserWindow
}

/** The server must answer every path with `index.html`, or a reload of `/customers/7` is a 404. */
declare function historyRouter(options?: HistoryRouterOptions): RouterAdapter

type MemoryRouter = RouterAdapter & {
  readonly entries: readonly string[]
}

declare function memoryRouter(initial?: string): MemoryRouter

type TanstackRouterLike = {
  history: {
    location: {
      pathname: string
      search: string
      hash: string
    }
    subscribe(listener: () => void): () => void
    push(path: string): void
    replace(path: string): void
    createHref(path: string): string
    block?(blocker: {
      blockerFn: () => boolean | Promise<boolean>
      enableBeforeUnload?: boolean | (() => boolean)
    }): () => void
  }
  navigate?(options: { href: string; replace?: boolean }): Promise<void> | void
}

/** A function gives a router created after the navigation manifest. */
declare function tanstackRouter(router: TanstackRouterLike | (() => TanstackRouterLike)): RouterAdapter

/** A modifier: `mod` is ⌘ on Apple's platforms and Ctrl elsewhere. */
declare const ShortcutModifier: {
  readonly mod: "mod"
  readonly ctrl: "ctrl"
  readonly meta: "meta"
  readonly alt: "alt"
  readonly shift: "shift"
}
type ShortcutModifier = (typeof ShortcutModifier)[keyof typeof ShortcutModifier]

/** A key a shortcut ends with, lower case: a letter, a digit, a symbol, `enter`, `escape`, an arrow, `f1`… */
type ShortcutKey =
  | Chars<typeof letters>
  | Chars<typeof digits>
  | Chars<typeof symbols>
  | (typeof named)[number]
  | (typeof functionKeys)[number]

/**
 * Keys a person presses: up to three modifiers and a key, `"mod+k"`, `"mod+shift+r"`, `"?"`, or two plain keys in a
 * row, `"g o"`. A misspelt one fails to compile: `"mod+shfit+r"`.
 */
type Shortcut = ShortcutKey | `${Modifiers<ShortcutModifier, []>}${ShortcutKey}` | `${ShortcutKey} ${ShortcutKey}`

/** Whether `text` is a `Shortcut`, for a value the compiler didn't see: one read from JSON, or a check's. */
declare function isShortcut(text: string): text is Shortcut

type ShortcutEntry = {
  keys: string
  id: string
  label?: string | undefined
  /** Without one it runs everywhere. */
  scope?: string | undefined
}

type ShortcutConflict = {
  keys: string
  scope: string | undefined
  /** In registration order. */
  ids: readonly string[]
}

type ShortcutRegistry = {
  add(entry: ShortcutEntry): () => void
  entries(): readonly ShortcutEntry[]
  conflicts(): ShortcutConflict[]
}

/**
 * Where `write` puts a param it changes. `kept` leaves each one where the URL had it and adds a new one at the end;
 * `declared` rewrites them all in the order they're declared, after the URL's other params.
 */
declare const UrlParamOrder: {
  readonly kept: "kept"
  readonly declared: "declared"
}
type UrlParamOrder = (typeof UrlParamOrder)[keyof typeof UrlParamOrder]

/** One search param of a `defineUrlState` without a schema: how it reads, writes and checks its value. */
type UrlParam<V> = {
  /** The param's name in the query. Default the key. */
  readonly name?: string | undefined
  /** The value when the param is absent or doesn't read. */
  readonly default: V
  /** Leave the param out when it holds its default. Default true. */
  readonly omitDefault?: boolean | undefined
  /** Every value the param has, in order; `undefined` takes the default. */
  decode(values: readonly string[]): V | undefined
  /** `undefined` leaves the param out; a list writes it once per entry. */
  encode(value: V): string | readonly string[] | undefined
  /** Whether a value set from code is one this param holds; another takes the default. */
  accepts(value: unknown): value is V
}

type AnyUrlParam = UrlParam<any>

type UrlParams = {
  readonly [key: string]: AnyUrlParam
}

/** The values a record of params reads: each key's value type. */
type UrlParamValues<Params extends UrlParams> = {
  -readonly [Key in keyof Params]: Params[Key] extends UrlParam<infer V> ? V : never
}

type UrlParamOptions = {
  /** The param's name in the query. Default the key. */
  name?: string
  /** Leave the param out when it holds its default. Default true. */
  omitDefault?: boolean
}

/** Free text: `null` when absent, unless given a default. */
declare function textParam(fallback?: undefined, options?: UrlParamOptions): UrlParam<string | null>
declare function textParam(fallback: string, options?: UrlParamOptions): UrlParam<string>

/** One of `values`: anything else reads as the default, `null` unless given one. */
declare function enumParam<const V extends string>(
  values: readonly V[],
  fallback?: undefined,
  options?: UrlParamOptions,
): UrlParam<V | null>
declare function enumParam<const V extends string>(
  values: readonly V[],
  fallback: NoInfer<V>,
  options?: UrlParamOptions,
): UrlParam<V>

type NumberParamOptions = UrlParamOptions & {
  min?: number
  max?: number
  /** Only whole numbers read. */
  integer?: boolean
}

/** A finite number, within `min` and `max` when given: `null` when absent, unless given a default. */
declare function numberParam(fallback?: undefined, options?: NumberParamOptions): UrlParam<number | null>
declare function numberParam(fallback: number, options?: NumberParamOptions): UrlParam<number>

type BooleanParamOptions = UrlParamOptions & {
  /** What `true` writes. Default `1`. */
  on?: string
  /** What `false` writes; by default `false` leaves the param out. */
  off?: string
}

/** `true` as `1` (`true` reads too) and `false` left out, unless `off` names it. Default `false`. */
declare function booleanParam(fallback?: boolean, options?: BooleanParamOptions): UrlParam<boolean>

type ListParamsOptions = UrlParamOptions & {
  /** One param joined by this (`status=a,b`) instead of one param per value; reading accepts both. */
  join?: string
}

/** A list of free text, as repeated params or joined in one. Default empty. */
declare function textListParam(fallback?: readonly string[], options?: ListParamsOptions): UrlParam<readonly string[]>

type SearchInput = string | URLSearchParams | Readonly<Record<string, string | readonly string[] | undefined>>

type UrlStateOptions<Values = Record<string, unknown>> = {
  /** Prefixes every param: `orders.status`. */
  key?: string
  /** Zod 4 by default. */
  introspect?: Introspect
  /**
   * By field: its name in the URL and how its value reads and writes (`flagParam()` for `past=1`). The schema still
   * validates what `decode` gives and sets the defaults; `omitDefault: false` keeps a default in the URL.
   */
  params?: ParamCodecs<Values>
  /** Where `write` puts the params it changes. Default `UrlParamOrder.declared`. */
  order?: UrlParamOrder
}

type UrlParamsStateOptions = {
  /** Prefixes every param: `orders.status`. */
  key?: string
  /** Where `write` puts the params it changes. Default `UrlParamOrder.kept`. */
  order?: UrlParamOrder
}

type UrlState<Values> = {
  readonly schema: StandardSchema<unknown, Values>
  /** What `defineUrlState` was given beside the schema. */
  readonly options: UrlStateOptions<Values>
  /** A param the schema rejects takes its default. */
  parse(search: SearchInput): Values
  /** Keeps `search`'s other params and leaves defaults out. `""` or `?…`. */
  write(values: Values, search?: string): string
  defaults(): Values
}

/**
 * Search params as typed values. Given a schema, every field must be optional or have a default. Given a record of
 * params (`{ view: enumParam(VIEWS, "tasks"), project: textParam() }`), no schema is needed, and `write` keeps each
 * param where the URL had it.
 */
declare function defineUrlState<const Params extends UrlParams>(
  params: Params,
  options?: UrlParamsStateOptions,
): UrlState<UrlParamValues<Params>>
declare function defineUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options?: UrlStateOptions<NoInfer<Values>>,
): UrlState<Values>
```

<!-- /reference -->

### 6.3 Commands and search: `defineCommand` and `defineSearch`

A palette offers more than pages: commands of the app's own and the records a search finds. `defineCommand` and `defineSearch` describe them; the one palette, `NavShell`'s or a `NavCommand` of your own (17.2), shows them with the pages and global actions.

```ts
import { defineCommand, defineSearch } from "@eskais/app-sdk/features"
import { Permission } from "./permissions"

export const clearCache = defineCommand({
  id: "cache.clear",
  label: "Clear the cache",
  group: "Maintenance",
  shortcut: "mod+shift+x",
  can: ({ has }) => has(Permission.cacheClear),
  confirm: {
    title: "Clear the cache for everyone?",
    description: "Pages load slower until it fills again.",
    tone: "destructive",
  },
  run: ({ signal }) => api.post("/api/cache/clear", {}, { signal }),
})

export const search = defineSearch({
  resources: [{ resource: customers, fields: ["name", "email"], weight: 1.2 }, orders],
  limit: 20,
})
```

- A command is a global action (`scope: ActionScope.global`) with a palette entry: `palette.keywords` and its `group`. Everything an action has, it has: `check({ kind: TargetKind.none }, { session })`, `visibleFor`, `in(locale)`, and it runs like any action, `app.as(user).run(clearCache)`, with its `can` and the app's audit. List it in `defineApp({ actions })` for an agent or a test to run it there.
- `label`, `group` and a `confirm`'s texts are `Text`: a string, a sentence of `defineWords` or a `msg(…)` of a catalog. `can({ has, user })` answers as an action's: `true`, `false`, `{ allowed: false, reason }` or `Hidden`. The palette shows a refused command turned off with its reason, and a run refuses with the decision that says why; one that answers `Hidden` isn't listed.
- `confirm: true` asks before running, with the label as the title; `confirm: { tone: "destructive", … }` asks in the destructive tone. Either way an agent needs a person's say-so. Its texts may be functions of the row: a row action's gets the row (`title: (order) => msg("orders.cancelOne", { number: order.number })`), and one that also runs on rows or none gets the row or `undefined`.
- `defineSearch` asks each resource's own search (`list` with `search` and a small page, `perResource`, 5 by default) under the session, so the service scopes it to the tenant, and leaves out a resource or a row the session can't `get`. A resource that fails is in `failed` while the others answer; an aborted signal rejects the whole search.
- A hit scores 1 when a field equals the text, 0.8 when it starts with it, 0.6 when a word does, 0.4 when it holds it and 0.2 when only the server matched, times the source's `weight`; `rank(hit, text)` replaces the score. Groups follow their best hit, and `limit` caps the hits across them.
- `useSearch(search, text)` waits `debounce` (200 ms) after the last key, cancels the request a newer text replaces, keeps the previous results while the next load and clears them below `minLength` (2) characters. It reads through the `DataLayer`'s query cache, keyed by the session and the language.

<!-- reference /features palette -->

```ts
type CommandContext = {
  readonly session: Session | undefined
  /** The app's router when the command runs from its screens: the palette, a shortcut, an agent's step. */
  readonly router: RouterAdapter | undefined
  readonly signal: AbortSignal
}

/** As an action's `confirm`. */
type CommandConfirm = {
  /** The command's label by default, as the button's. */
  title?: Text
  description?: Text
  /** `destructive`: an agent's run waits for a person's approval (`data-agent-confirm`). */
  tone?: ToneName
  confirmLabel?: Text
  cancelLabel?: Text
}

type CommandOptions = {
  /** Stable: the palette's value, the agents' `run` id and the shortcut's id. */
  id: string
  /** `msg("commands.archiveDone")`. */
  label: Text
  /** The palette's group; the catalog's `palette.commands` by default. */
  group?: Text
  keywords?: readonly string[]
  icon?: RegisteredIcon
  /** `"mod+shift+a"`: runs it while the palette is mounted, never while typing in a field. */
  shortcut?: Shortcut
  /** As an action's: a refused command shows off with the reason, and `Hidden` leaves it out of the palette. */
  can?: (context: CanContext) => CanAnswer
  /** A person confirms first; `true` asks with the label. */
  confirm?: boolean | CommandConfirm
  run: (context: CommandContext) => unknown
}

/** What the palette shows a command with, besides an action's label, icon and shortcut. */
type CommandPalette = {
  readonly group: Text | undefined
  readonly keywords: readonly string[]
}

/**
 * A global action with a place in the palette: it checks, confirms, runs through the app's audit, and an
 * agent runs it, like any action. `group` is the palette's group in the command's language.
 */
type Command = Omit<Action<undefined, void, unknown>, "in"> & {
  readonly palette: CommandPalette
  readonly group: string
  in(locale: Locale | undefined): Command
}

/**
 * An app-wide command: a preset over a global action (`scope: global`) that the palette lists under its `group`, with
 * the same rule, confirmation, shortcut and run path as an action's. `app.as(user).run(command)` runs it from a script.
 */
declare function defineCommand(options: CommandOptions): Command

/** One thing the palette offers, as an agent reads it. */
type PaletteEntry = {
  readonly value: string
  readonly kind: PaletteEntryKind
  readonly label: string
  readonly group: string
  /** Why it can't run now; it shows off with this reason. */
  readonly reason?: string
  /** A person approves it before it runs for an agent. */
  readonly confirm?: boolean
}

type PaletteTarget =
  | {
      readonly kind: typeof PaletteEntryKind.page
      readonly item: NavItem
    }
  | {
      readonly kind: typeof PaletteEntryKind.action
      readonly action: AnyAction
    }
  | {
      readonly kind: typeof PaletteEntryKind.command
      readonly command: Command
    }
  | {
      readonly kind: typeof PaletteEntryKind.shortcut
      readonly shortcut: ShortcutDef
    }
  | {
      readonly kind: typeof PaletteEntryKind.record
      readonly hit: SearchHit
    }

/** What the palette reads of a `defineNav`. */
type PaletteNav = {
  visibleItems(context?: CheckContext): readonly NavItem[]
  checkNavigate(id: string, context?: CheckContext): Decision
  shortcuts(): Shortcuts
}

type PaletteOptions = {
  nav: PaletteNav
  /** Global actions: `defineAction` with no target. */
  actions?: readonly AnyAction[] | undefined
  commands?: readonly Command[] | undefined
  search?: Search | undefined
  /** The records found, by `SearchHit.key`, for a palette made again over the same ones. Its own by default. */
  records?: Map<string, SearchHit> | undefined
}

/** The session asking and the language the entries are worded in (the app's by default). */
type PaletteContext = CheckContext & {
  locale?: Locale | undefined
}

type PaletteSearchOptions = RunOptions & PaletteContext

type Palette = {
  readonly options: PaletteOptions
  /** Its pages, actions, commands and shortcuts whose label matches `text`; all of them without one. */
  entries(text?: string, context?: PaletteContext): readonly PaletteEntry[]
  /** `entries`, then the records the search finds, which `find` and `check` know from then on. */
  search(text: string, options?: PaletteSearchOptions): Promise<readonly PaletteEntry[]>
  /** The records someone else's search found, so their values run too. */
  remember(results: SearchResults | undefined): void
  /** What `value` runs; `undefined` for a value the session isn't offered. */
  find(value: string, context?: PaletteContext): PaletteTarget | undefined
  check(value: string, context?: PaletteContext): Decision
}

type SearchSource = {
  resource: AnyResource
  /** The fields a hit is ranked by, best first. Default the resource's title field. */
  fields?: readonly string[] | undefined
  /** Multiplies its hits' scores. Default 1. */
  weight?: number | undefined
  /** Hits read from it. Default the search's `perResource`. */
  limit?: number | undefined
}

type SearchHit = {
  /** `<resource key>:<id>`: unique across the results. */
  key: string
  resource: string
  id: string
  title: string
  description: string | undefined
  /** The record's own page. */
  path: string
  /** Higher ranks first: 1 for a field equal to the text, down to 0.2 for a match the server found elsewhere. */
  score: number
  /** The record as the session sees it: without its `data` and what `can` hides. `rank` gets it whole. */
  row: unknown
}

type SearchGroup = {
  resource: string
  label: string
  hits: readonly SearchHit[]
}

type SearchResults = {
  text: string
  /** Best group first, each with its best hit first. */
  groups: readonly SearchGroup[]
  /** Every hit, best first. */
  hits: readonly SearchHit[]
  /** The resources whose search failed; the others still answer. */
  failed: readonly {
    resource: string
    error: unknown
  }[]
}

type SearchOptions = {
  /** Default `search`. */
  id?: string
  resources: readonly (AnyResource | SearchSource)[]
  /** Hits across every resource. Default 20. */
  limit?: number
  /** Default 5. */
  perResource?: number
  /** Shorter text searches nothing. Default 2. */
  minLength?: number
  /** How long typing pauses before a search, in ms. Default 200. */
  debounce?: number
  /** A hit's score from its default one. */
  rank?: (hit: SearchHit, text: string) => number
}

type SearchQueryOptions = RunOptions & {
  locale?: Locale | undefined
}

type Search = {
  readonly id: string
  readonly options: SearchOptions
  readonly limit: number
  readonly minLength: number
  readonly debounce: number
  /** The sources the session may list. */
  sources(context?: CheckContext): readonly SearchSource[]
  /**
   * Each source's search (`q`) in parallel, as the session (its tenant included), cancelled with `signal`. Rows the
   * session can't read are left out; a source that fails is listed in `failed`.
   */
  query(text: string, options?: SearchQueryOptions): Promise<SearchResults>
}

/** Global search over resources' own search endpoints, ranked and grouped by resource, for the palette. */
declare function defineSearch(options: SearchOptions): Search
```

<!-- /reference -->

<!-- reference /features/react use-search -->

```ts
type UseSearchOptions = {
  /** Default true. */
  enabled?: boolean | undefined
}

type SearchState = {
  /** The last answer, kept while the next one loads. */
  results: SearchResults | undefined
  /** Typing hasn't paused yet, or the search is reading; `results.text` is the text it answered. */
  isFetching: boolean
  error: ServiceError | undefined
}

/**
 * Searches as the `DataLayer`'s session once typing pauses for the search's `debounce`. A newer text cancels the
 * request before it; the answer is cached per session and tenant.
 */
declare function useSearch(search: Search, text: string, options?: UseSearchOptions): SearchState
```

<!-- /reference -->

## 7. Languages and formatting

The language is the app's. Give `defineApp` its languages once, the default first: the `DataLayer` given the app reads them, the `LocaleProvider` takes `app.locales`, and every definition, method and block then speaks the current one, and you never pass a locale. On the server each request has its own ([7.7](#77-the-apps-language-locales-switching-and-the-request)).

```ts
// i18n/locales.ts: shared by the server and the browser
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { defineApp, defineLocale } from "@eskais/app-sdk"

export const app = defineApp({
  locales: [defineLocale("en", { base: en }), defineLocale("es", { base: es })],
  localeChoice: { persist: { cookie: "locale" } },
})
export const appLocales = app.locales
```

```ts
errors.text(error) // in the current language
cancelOrder.label // follows a switch
cancelOrder.in(english).label // an override: one call in another language, an English log line
```

### 7.1 Catalogs and `defineLocale`

`@eskais/app-sdk/locales/en.json`, `es.json`, `fr.json`, `de.json` and `pt.json` are ICU MessageFormat catalogs of every generic text: the `DataLabels`, the controls the blocks render (`controls.*`) and the schema issues (`issues.*`), with plurals and a `select` on the resource's gender. The French, German and Portuguese catalogs are beta: no native speaker has reviewed them yet, so their wording may change; their keys are stable. English and Spanish aren't beta.

```json
{
  "create": "{gender, select, f {Nueva {one}} other {Nuevo {one}}}",
  "importRows": "Importar {count} {count, plural, one {fila} other {filas}}"
}
```

`defineLocale(code, { base, messages, timeZone })` merges a catalog of yours over a base, key by key, so a key a release adds never breaks the app.

```tsx
import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import mine from "./messages/es.json"

export const locale = defineLocale("es", { base: es, messages: mine, timeZone: "Europe/Madrid" })

<DataLayer locale={locale}>{children}</DataLayer>
```

- Every message is checked when the locale is made: an invalid one throws a `SyntaxError` that says where.
- `defineLocale.strict(code, { resources, messages, base })` requires every key by type: each generic message, and each resource's name, fields and enum values.
- A key no catalog has translates to the key itself; `lookup` returns `undefined` instead.
- The formatter does arguments, `number` (`integer`, `percent`), `date` and `time`, `plural` (with `offset:`), `selectordinal` and `select`, with ICU quoting.
- `{one}` and `{other}` are a resource's name in lower case, `{One}` and `{Other}` as written; `gender` is the resource's (`Gender.feminine`). The German catalog uses `{One}` and `{Other}`, since German capitalizes nouns, and has a neuter (`Gender.neuter`); Spanish, French and Portuguese have a feminine and use the masculine for any other gender.
- `pt.json` is European Portuguese. Its plurals and dates follow the code you give it: `defineLocale("pt-PT", { base: pt })` formats dates as in Portugal, while `"pt"` alone formats them as in Brazil.

### 7.2 Texts: `defineWords` and `translate`

A word goes where its thing is declared: a resource's `one` and `other`, a field's or an action's `label`, a value's text. A sentence with values in it, or one a screen of yours shows, is in `defineWords`:

```ts
import { defineWords } from "@eskais/app-sdk"

export const words = defineWords("orders-screen", {
  title: "Orders",
  late: "{count, plural, one {# late order} other {# late orders}}",
})

words.title // a text
words.late({ count: 3 }) // a text; a misspelt placeholder doesn't compile
```

In a component, `const t = useText()` words them: `t(words.late({ count }))`.

An app in one language is done there. Another one is a module of translations, loaded with the first screen that shows them:

```ts
// admin/es/orders.ts
import { translate } from "@eskais/app-sdk"

export default [
  translate(orders, "es", {
    one: "Pedido",
    other: "Pedidos",
    fields: { number: "Número", total: "Total", status: "Estado", placedAt: "Fecha" },
  }),
  translate(orderStatus, "es", { pending: "Pendiente", paid: "Pagado", cancelled: "Cancelado" }),
  translate(refundOrder, "es", { label: "Reembolsar", fields: { amount: "Importe", reason: "Motivo" } }),
  translate(words, "es", {
    title: "Pedidos",
    late: "{count, plural, one {# pedido con retraso} other {# pedidos con retraso}}",
  }),
]

// admin/locales.ts
export const spanish = defineLocale("es", { base: es, words: { orders: () => import("./es/orders") } })
```

- `translate` asks for every label, and a sentence's translation for the source's own placeholders: what is missing doesn't compile.
- `words` has a loader per scope, a resource's key or a `defineWords`' name. While one loads, the nearest `Suspense` waits, so the first render is in the reader's language.

The package's own words are in its catalog. Under `resources.<key>` in a locale's `messages`, any of them is worded for that resource's blocks, with the same values:

| Key under `resources.<key>`                                     | Words                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `create`                                                        | the New button, when "New {one}" doesn't fit                            |
| `notFound`, `forbidden`                                         | a record that doesn't exist or the session can't see: "Task not found." |
| `confirmRemove`, `confirmRemoveDescription`, `remove`, `cancel` | the delete confirmation: "Delete task?" (`{target}`, `{count}`)         |
| `editConflict.changed`, `editConflict.changedDescription`       | the alert over a stale save (`ResourceConflictAlert`)                   |
| `editConflict.title`, `editConflict.description`                | the conflict dialog (`ResourceConflictDialog`)                          |
| `errors.<field>.<code>`                                         | a backend code worded for that field, with the error's `params`         |
| `gender`                                                        | the gender branch that agrees with the resource's name                  |

`std` names the package's common words (`std.save`, `std.cancel`, `std.remove`…), for `msg(std.save)` in a definition and `t(std.cancel)` in a component. `msg("key", values)` names any message of a catalog, so an app with its words in JSON (`defineLocale("en", { base: en, messages })`) keeps them.

A `Text` is a string, a sentence of `defineWords`, `msg("key", values)` or a function `(t, locale) => string`, worded when it shows, in the app's language.

`resolveText(text)` words a `Text` yourself, in the app's language (a second argument overrides it).

### 7.3 Your app's i18n library

The adapters come from `@eskais/app-sdk/i18n` and are structural: none depends on the library.

| Adapter                             | For                      | Notes                                                                                         |
| ----------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------- |
| `fromNextIntl(t, { locale, base })` | next-intl                | `useTranslations("eskais")` in the browser or `await getTranslations("eskais")` on the server |
| `fromI18next(i18n, { namespace })`  | i18next with i18next-icu | `namespace` is `eskais` by default, the code `i18n.language`                                  |
| `fromIntl(intl, { prefix })`        | FormatJS (react-intl)    | flat keys prefixed `eskais.`                                                                  |

With next-intl, put the shipped catalog under a namespace and your own messages over it in `i18n/request.ts`, then adapt `t` where the `DataLayer` renders:

```tsx
import { fromNextIntl } from "@eskais/app-sdk/i18n"
import { useLocale, useTimeZone, useTranslations } from "next-intl"

const t = useTranslations("eskais")
const locale = useMemo(() => fromNextIntl(t, { locale: useLocale(), timeZone: useTimeZone() }), [t])
```

`locale` is required for next-intl: without it `Intl` would format in the process's language, and the server and the browser would disagree.

### 7.4 Time zone

`defineLocale(code, { timeZone })`, the adapters' `timeZone` and `DataLayer timeZone` set the IANA zone dates show in. Without one it's `UTC`, never the runtime's, which differs between the server and the browser. Messages' `{d, date}` and `{d, time}` use it too.

### 7.5 `format` and `useFormat`

`format(locale)` formats dates, times, relative times, durations, numbers, currencies, percents, file sizes and lists on `Intl`, with the formats cached, the same on the server and in the browser. `useFormat()` is `format` in the `DataLayer`'s language and time zone.

```tsx
import { DateLength, ListJoin } from "@eskais/app-sdk"
import { useFormat } from "@eskais/app-sdk/react"

function OrderSummary({ order }: { order: Order }) {
  const fmt = useFormat({ currency: "EUR" })
  return (
    <p>
      {fmt.currency(order.total)} · {fmt.relative(order.placedAt)} · {fmt.date(order.placedAt, DateLength.long)} ·{" "}
      {fmt.list(order.tags, ListJoin.and)}
    </p>
  )
}
```

- `currency(value)` without a code and without `currency` in the options throws a `TypeError`. `{ minorUnits: true }` reads the value as whole cents ([8.10](#810-money-currencies-and-minor-units)).
- `relative` picks the largest unit that fits; `RelativeNumeric.auto` (the default) says "yesterday" and "now", `always` says "1 day ago".
- `date` and `day` print a `YYYY-MM-DD` string as that calendar day in every zone: `"2026-12-06"` is Dec 6 in Los Angeles and Auckland alike, where an instant at midnight UTC would print the 5th west of UTC. `day(value, length)` takes the day itself, or an instant and prints the day it falls on in the formatter's zone. `plainDate` works on such days without a zone: `today(timeZone)` (pass `fmt.timeZone`), `of(instant, timeZone)`, `add(day, n)`, `weekday`, `daysBetween`, `compare`, `is` and `parse`.
- `duration(ms, { style, maxUnits, smallestUnit })` writes a length of time, its sign ignored, in its largest units: "1h 29m" (`DurationStyle.narrow`, the default), "1 hr, 29 min" (`short`) or "1 hour, 29 minutes" (`long`). It shows at most `maxUnits` (2) from the largest that isn't zero, drops zeros and what's below `smallestUnit` (`DurationUnit.second`), and never rounds up, so a countdown never shows more than is left. It goes through `Intl.DurationFormat` where the runtime has it and joins the same CLDR units with `Intl.ListFormat` otherwise; both read the same, so the server and the browser agree. For a countdown, compute `dueAt - now` from `useNow` ([The clock](#121-the-clock-usenow-and-usecooldown)).
- A relative time depends on when it renders: until the page has hydrated, `useFormat`'s `relative` prints the date instead (unless given `now`), so the server and the browser agree. After that, a component whose render calls `relative` renders again once a minute on the shared clock (see [Background work](#12-background-work)), so its relative times stay current; one that only formats numbers or dates never renders again for the clock.

### 7.6 Rich text

A message with tags keeps a link inside each language's sentence instead of concatenating it.

```tsx
import { RichText } from "@eskais/app-sdk/react"

;<RichText text={locale.t("consent.accept", { document: "terms" })} tags={{ link: <a href="/terms" /> }} />
```

Only the tags named in `tags` become elements, each wrapping what the tag wraps; any other `<`, and an unclosed tag, stay text, so a value can't add markup.

### 7.7 The app's language: `locales`, switching and the request

`defineApp({ locales, localeChoice: { detect, persist, onChange } })` names the languages the app ships (each a `Locale`, or a code the package's English words), the first the default, and `app.locales` is what they give:

| Member                     | Does                                                                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `current()`                | the request's language on the server; in the browser the one chosen, saved (`persist`) or detected (`navigator.languages`), else the first                                                                                   |
| `set(code)`                | switches the whole app without a reload, saves it, sets `<html lang>` and calls `onChange`; refused with why for a code it doesn't ship                                                                                      |
| `available()`, `get(code)` | the app's `Locale`s; the one for a code, or the closest (`es-MX` gets `es`)                                                                                                                                                  |
| `subscribe(listener)`      | after every switch                                                                                                                                                                                                           |
| `fromRequest(request)`     | a request's language: `{ profile }`, then the `persist` cookie, then `Accept-Language` (with `detect`, the default), then the first; takes a `Request`, `Headers`, Next.js's `cookies()`, or `{ headers, cookies, profile }` |

`persist` is `{ cookie: "locale" }` (a cookie the server reads too) or `{ store }`, any `PreferencesStore`. Every method that words text without being given a locale reads `appLocale.get()`: on a server the request's scope (`nextLocale`, `withLocale`), in the browser the mounted `LocaleProvider`'s or `DataLayer`'s, then `app.locales.current()`, then the package's English.

```tsx
// app/layout.tsx (server)
const locale = await requestLocale()
<html lang={locale}>
  <Providers locale={locale}>{children}</Providers>
</html>

// providers.tsx ("use client")
<LocaleProvider locale={locale} locales={app.locales} onLocaleChange={() => router.refresh()}>
  <DataLayer app={app} user={user}>
    {children}
  </DataLayer>
</LocaleProvider>
```

- `LocaleProvider` gives `useFormat`, `useText`, `useLocale`, `useLocales` and `msg()` the language without a session or data client (a page outside the signed-in area, an app that uses App SDK only for its words); a `DataLayer` inside it takes the provider's. A `DataLayer` reads its app's `locales` itself too.
- `locale` is the code the server resolved, so the server and the browser render the same text and hydrate cleanly. Without it the server renders the first of the app's languages (or the provider's above), the browser hydrates in the same and then takes the saved or detected choice. A `Locale` holds functions, so a server component passes the code.
- `useLocales()` returns `{ current, available, set }`, for a switcher; [`NavLocale`](#172-navigation-blocks) is one. `useLocale()` returns `{ code, locale, timeZone, locales, setLocale }`, and `onLocaleChange` runs after a switch, where the app saves it to the profile or refreshes server components.
- `useText()` returns `t(key, values)`, which also takes a `msg(...)`. It reads a `DataLayer` as well as a `LocaleProvider`, so it's the one hook for an app's own words on every page: don't write a `use-text.ts` over `resolveText(msg(…))`.
- Inside a client component, word text through the hooks or pass their locale: `useLocalized(action).label`, `useLocalized(resource).label(2)`, `useErrorText()(error)` or `errors.text(error, useLocale().locale)`, `resolveText(text, locale)`. The server render of a client component has no request scope, so a bare form (`action.label`, `errors.text(error)`) would word in the app's fallback there and in the provider's language in the browser, and the page wouldn't hydrate. The bare forms are for server code (a request scope through `nextLocale` or `withLocale`) and for code outside React in the browser. Every App SDK hook and block passes its locale.

The request's language: `nextLocale({ locales, profile })` from `@eskais/app-sdk/next/server` resolves it once per request with `appLocales.fromRequest` (`profile` reads the signed-in person's saved language from the session), and makes it the language of everything the request's server components word without a locale. Await it before those words, in the layout; pass the code to `LocaleProvider`, your i18n library's request config and `<html lang>`. A route handler or a server action runs its work in one with `withLocale(appLocales.fromRequest(request), () => …)`, kept per call in an `AsyncLocalStorage`, never shared by concurrent requests; `resourceHandler` does it itself. Another server runtime installs its own with `appLocale.resolveWith(() => store.getStore())`.

```ts
// i18n/request-locale.ts
import { nextLocale } from "@eskais/app-sdk/next/server"
import { appLocales } from "./locales"

export const requestLocale = nextLocale({
  locales: appLocales,
  profile: async () => (await getSession())?.user.locale,
})
```

To word one text in another language, give it the locale: `errors.text(error, english)`, `job.label(english)`, `action.in(english).label`. That's an override, never the way the app's language arrives.

<!-- reference /i18n i18n -->

```ts
type AdapterOptions = {
  /** The BCP 47 code `Intl` formats with. */
  locale: string
  /** Where a key the library lacks comes from. */
  base?: Locale
  /** The IANA zone dates show in; `UTC` without one. */
  timeZone?: string
}

type NextIntlValue = string | number | boolean | Date | null | undefined

type NextIntlTranslator = Bivariant<(key: string, values?: Record<string, NextIntlValue>) => string> & {
  has?: Bivariant<(key: string) => boolean>
  raw?: Bivariant<(key: string) => unknown>
}

/** Works in a client component and on the server. Merge the shipped catalog under `t`'s namespace. */
declare function fromNextIntl(t: NextIntlTranslator, options: AdapterOptions): Locale

type I18nextLike = {
  readonly language: string
  t(key: string, options?: Record<string, unknown>): unknown
  exists(key: string, options?: Record<string, unknown>): boolean
}

/** Needs `i18next-icu`. `namespace` defaults to `eskais`, and the code to `i18n.language`. */
declare function fromI18next(
  i18n: I18nextLike,
  options?: Partial<AdapterOptions> & {
    namespace?: string
  },
): Locale

type IntlShapeLike = {
  readonly locale: string
  readonly messages: Readonly<Record<string, unknown>>
  formatMessage(
    descriptor: {
      id: string
    },
    values?: Record<string, unknown>,
  ): string
}

/** Keys are flat and prefixed: `eskais.create` by default, `prefix: ""` for none. */
declare function fromIntl(
  intl: IntlShapeLike,
  options?: Partial<AdapterOptions> & {
    prefix?: string
  },
): Locale
```

<!-- /reference -->

<!-- reference . i18n -->

```ts
/**
 * The app's language for whatever words text without a locale: a server's request (through `resolveWith`, which reads
 * an `AsyncLocalStorage`, never a module variable), the browser's `LocaleProvider` or `DataLayer`, the app's
 * `locales` choice, then English. The last resolver installed asks first. A client component's server render has no request
 * scope: it words through the hooks (`useLocale`, `useLocalized`) or passes the locale.
 */
declare const appLocale: {
  get: typeof current
  subscribe(listener: () => void): () => void
  resolveWith(resolve: LocaleResolver): () => void
}

/** `AppearanceScreenLabels` in a locale; `useLabels(appearanceScreenLabelsOf)` reads it in the layer's. */
declare const appearanceScreenLabelsOf: LabelsOf<AppearanceScreenLabels>

/** `SettingsScreenLabels` in a locale; `useLabels(settingsScreenLabelsOf)` reads it in the layer's. */
declare const settingsScreenLabelsOf: LabelsOf<SettingsScreenLabels>

/** `BoardLabels` in a locale; `useLabels(boardLabelsOf)` reads it in the layer's. */
declare const boardLabelsOf: LabelsOf<BoardLabels>

/** `DashboardLabels` in a locale; `useLabels(dashboardLabelsOf)` reads it in the layer's. */
declare const dashboardLabelsOf: LabelsOf<DashboardLabels>

/** The language of the call in progress, on a server: the request's. `undefined` outside one. */
type LocaleResolver = () => Locale | undefined

/**
 * One feature's labels in a language: `dataLabelsOf` for records and lists, `actionLabelsOf` for actions,
 * `boardLabelsOf`, `historyLabelsOf`… for the rest, each shipped with what uses it. Messages about a resource get its
 * `gender`; given the resource's key, a text under `resources.<key>` in the catalog words it for that resource. A text
 * the locale lacks comes from the feature's English.
 */
type LabelsOf<Labels> = (locale: Locale, gender?: string, resource?: string) => Labels

/** The key itself when no catalog has it. */
type Translate = (key: string, values?: MessageValues) => string

type Locale = {
  readonly code: string
  readonly t: Translate
  readonly has: (key: string) => boolean
  /** The ICU message `t` formats for `key`, as written; `undefined` when no catalog has it. */
  readonly source?: ((key: string) => string | undefined) | undefined
  /** `UTC` when left out. */
  readonly timeZone?: string | undefined
  /** The words that load with what shows them; `undefined` for a language that has them all from the start. */
  readonly scopes?: LocaleScopes | undefined
}

type Catalog = {
  readonly [key: string]: string | Catalog
}

type LocaleOptions = {
  /** Where a key `messages` leaves out comes from. */
  base?: Locale | Catalog
  messages?: MessagesInput
  /** `UTC` when neither this nor `base` has one. */
  timeZone?: string
  /**
   * The translations of each scope (a resource's key, a `defineWords`' name), loaded when something of it first shows,
   * so a screen's words come with the screen: `{ customers: () => import("./es/customers.ts") }`.
   */
  words?: Readonly<Record<string, ScopeLoader>>
}

/**
 * `messages` override `base` key by key and are checked here; an invalid one throws. `defineLocale.strict` requires
 * every key by type: each message, and each name, field and enum value of its `resources`.
 */
declare const defineLocale: typeof defineLocaleLoose & {
  strict: typeof defineLocaleStrict
}

/** Where a choice outlives the page: a cookie the server reads too, or a preferences store. */
type LocalePersist =
  | {
      cookie: string /** In seconds. Default a year. */
      maxAge?: number
      path?: string
    }
  | {
      store: PreferencesStore /** Default `locale`. */
      key?: string
    }

/** How a person's language is chosen and kept, beside the languages the app ships. */
type LocaleChoice = {
  /** Read `Accept-Language` (`fromRequest`) and the browser's languages before falling back to the default. Default `true`. */
  detect?: boolean
  persist?: LocalePersist
  /** After `set` switches: save it to the profile, or refresh server components. */
  onChange?: (locale: Locale) => void
}

/** What a server knows of the request: its headers, its cookies (Next.js's `await cookies()`), the profile's language. */
type LocaleRequest =
  | HeaderReader
  | CookieReader
  | {
      headers?: HeaderReader | undefined
      cookies?: CookieReader | undefined
      /** The signed-in person's saved language: it wins over the cookie and `Accept-Language`. */
      profile?: string | null | undefined
    }

type AppLocales = {
  /** The request's language on a server; in the browser, the one chosen, saved or detected, else `default`. */
  current(): Locale
  /**
   * Switches the app's language without a reload, saves it and calls `onChange`; refused with why otherwise. A language
   * whose words load by scope (`defineLocale`'s `words`) shows once it has those of what's on the page.
   */
  set(code: string): Decision
  available(): readonly Locale[]
  /** The locale for `code`, or the closest of the app's (`es-MX` gets `es`); `undefined` when none fits. */
  get(code: string): Locale | undefined
  readonly default: Locale
  /** The codes the app ships, for `negotiateLocale`. */
  readonly codes: readonly string[]
  subscribe(listener: () => void): () => void
  /** The language for a request: the profile's, the saved cookie, `Accept-Language` (with `detect`), then `default`. */
  fromRequest(request: LocaleRequest): Locale
  /** The language the server rendered with, so the browser starts in it; it doesn't save or call `onChange`. */
  adopt(code: string): void
}

/** `EditConflictLabels` in a locale; `useLabels(editConflictLabelsOf)` reads it in the layer's. */
declare const editConflictLabelsOf: LabelsOf<EditConflictLabels>

/** `FlowLabels` in a locale; `useLabels(flowLabelsOf)` reads it in the layer's. */
declare const flowLabelsOf: LabelsOf<FlowLabels>

/** `ConsentLabels` in a locale; `useLabels(consentLabelsOf)` reads it in the layer's. */
declare const consentLabelsOf: LabelsOf<ConsentLabels>

declare const ListJoin: {
  readonly and: "conjunction"
  readonly or: "disjunction"
  readonly unit: "unit"
}
type ListJoin = (typeof ListJoin)[keyof typeof ListJoin]

/** `auto` says "yesterday" and "now", `always` says "1 day ago". */
declare const RelativeNumeric: {
  readonly auto: "auto"
  readonly always: "always"
}
type RelativeNumeric = (typeof RelativeNumeric)[keyof typeof RelativeNumeric]

/** How a duration's units are written: "1 hour, 29 minutes", "1 hr, 29 min" or "1h 29m". */
declare const DurationStyle: {
  readonly long: "long"
  readonly short: "short"
  readonly narrow: "narrow"
}
type DurationStyle = (typeof DurationStyle)[keyof typeof DurationStyle]

declare const DurationUnit: {
  readonly day: "day"
  readonly hour: "hour"
  readonly minute: "minute"
  readonly second: "second"
}
type DurationUnit = (typeof DurationUnit)[keyof typeof DurationUnit]

type DurationOptions = {
  /** Default `DurationStyle.narrow`: "1h 29m". */
  style?: DurationStyle
  /** How many units it shows at most, from the largest that isn't zero. Default 2. */
  maxUnits?: number
  /** The smallest unit it shows; what's below it is dropped, never rounded up. Default `DurationUnit.second`. */
  smallestUnit?: DurationUnit
  /** The largest unit it shows; what's above it counts in it: `DurationUnit.hour` prints two days as "48h". */
  largestUnit?: DurationUnit
}

type FormatOptions = {
  /** IANA zone. Default the locale's, else `UTC`, never the runtime's. */
  timeZone?: string
  /** The ISO 4217 code `currency` uses when given none. Default the app's, `defineApp({ money })`. */
  currency?: string
}

type DateInput = Date | number | string

type RelativeOptions = {
  /** Default `Date.now()`. */
  now?: DateInput
  /** Default `RelativeNumeric.auto`. */
  numeric?: RelativeNumeric
}

/**
 * `minorUnits` reads the value as whole minor units (cents) and prints every decimal of the currency. Default what the
 * app keeps, `defineApp({ money })`; `false` is for an amount that isn't kept so.
 */
type CurrencyOptions = Intl.NumberFormatOptions & {
  minorUnits?: boolean
}

type Formatter = {
  readonly locale: string
  readonly timeZone: string
  /** A `YYYY-MM-DD` string is a calendar day, printed as `day` prints it; anything else in the zone. */
  date(value: DateInput, length?: DateLength): string
  /**
   * A calendar day that never moves with a zone: `"2026-12-06"` is Dec 6 everywhere. An instant (a `Date`, a number,
   * a date-time) prints the day it falls on in the formatter's zone.
   */
  day(value: PlainDate | Date | number, length?: DateLength): string
  time(value: DateInput, length?: DateLength): string
  dateTime(value: DateInput, length?: DateLength): string
  /** In the largest unit that fits. */
  relative(value: DateInput, options?: RelativeOptions): string
  number(value: number, options?: Intl.NumberFormatOptions): string
  /**
   * An amount as the app keeps it, in its currency: `currency(1234)` is "€12.34" in an app of cents in euros. The second
   * argument is the record's own currency, and one it doesn't say (`undefined`, `null`, empty) never takes the app's: the
   * number says that its currency is unknown.
   */
  currency(value: number): string
  currency(value: number, options: CurrencyOptions): string
  currency(value: number, currency: string | null | undefined, options?: CurrencyOptions): string
  /** `0.42` as "42%". */
  percent(value: number, fractionDigits?: number): string
  /** In the largest decimal unit under 1000 of it: "1.5 MB". */
  fileSize(bytes: number): string
  /**
   * A length of time in milliseconds, its sign ignored: "1h 29m". Through `Intl.DurationFormat` where the runtime has
   * it, else the same CLDR units joined by `Intl.ListFormat`.
   */
  duration(milliseconds: number, options?: DurationOptions): string
  list(items: readonly string[], join?: ListJoin): string
}

/** Takes a `Locale`'s `timeZone`. Prints the same on the server and in the browser. */
declare function format(locale: string | Locale, options?: FormatOptions): Formatter

declare const DateLength: {
  readonly short: "short"
  readonly medium: "medium"
  readonly long: "long"
  readonly full: "full"
}
type DateLength = (typeof DateLength)[keyof typeof DateLength]

type MessageValues = Readonly<Record<string, unknown>>

/** `HandlerLabels` in a locale; `useLabels(handlerLabelsOf)` reads it in the layer's. */
declare const handlerLabelsOf: LabelsOf<HandlerLabels>

/** `HistoryLabels` in a locale; `useLabels(historyLabelsOf)` reads it in the layer's. */
declare const historyLabelsOf: LabelsOf<HistoryLabels>

/** What importing records from a file says; `useLabels(importLabelsOf)` reads it in the layer's language. */
declare const importLabelsOf: LabelsOf<ImportLabels>

/** What running an action, asking first and telling how it went say: the part of `dataLabelsOf` an action needs. */
declare const actionLabelsOf: LabelsOf<ActionLabels>

/**
 * The records' texts: lists, tables, forms, exports and drafts, with `actionLabelsOf`'s. `{one}` and
 * `{other}` are the resource's name in lower case, `{One}` and `{Other}` as written; a text under
 * `resources.<key>` in the catalog words it for that resource (`resources.tasks.notFound`), with the same values.
 */
declare const dataLabelsOf: LabelsOf<DataLabels>

/** `LinesLabels` in a locale; `useLabels(linesLabelsOf)` reads it in the layer's. */
declare const linesLabelsOf: LabelsOf<LinesLabels>

/** A scope's words in one language, as its module exports them: `export default [translate(customers, "es", {…})]`. */
type ScopeLoader = () => Promise<{
  readonly default: readonly Translation[]
}>

/** The words a language loads with what shows them, by scope: a resource's key, or a `defineWords`' name. */
type LocaleScopes = {
  readonly names: readonly string[]
  /** Every scope, or these, for a server or a test that words text before it renders; one that failed loads again. */
  load(names?: readonly string[]): Promise<void>
  /** Starts loading `name`; `undefined` when it has nothing left to wait for. */
  pending(name: string): Promise<void> | undefined
  /** Whether `name`'s words are here, so one the language lacks isn't on its way. */
  loaded(name: string): boolean
  /** Starts loading what's left when nothing is on its way: for words that don't know their scope. */
  loadRest(): void
  /** The language with every word loaded so far: a new object after each load, so what's kept per locale is made again. */
  latest(): Locale
  subscribe(listener: () => void): () => void
}

/** A `defineWords` sentence in the source language, for a language whose catalog lacks its key. */
type MessageSource = {
  readonly scope: string
  readonly in: (locale: Locale, values: MessageValues) => string
}

/** Resolved with the app's language, or the locale it's given. */
type MessageRef = {
  readonly [messageRef]: true
  readonly key: string
  readonly values?: MessageValues
  readonly source?: MessageSource
}

/** A message's value that words itself in the language the message shows in. */
type Formatted = {
  readonly [formattedValue]: true
  in(locale: Locale): string
}

/** A value for a message's placeholder, worded in the language it shows in: `formatted(({ code }) => list(code))`. */
declare function formatted(format: (locale: Locale) => string): Formatted

/** A function is called when the text shows, with the app's language or the locale it's given. */
type Text = string | MessageRef | ((t: Translate, locale: Locale | undefined) => string)

declare function msg(key: string, values?: MessageValues): MessageRef

/** In the app's language unless given a `locale`. */
declare function resolveText(text: Text, locale?: Locale): string
declare function resolveText(text: Text | undefined, locale?: Locale): string | undefined

type TextRefusal = {
  allowed: false
  reason: Text
  key?: string | undefined
}

/** For a message's `{gender, select, …}`. */
declare const Gender: {
  readonly feminine: "f"
  readonly masculine: "m"
  readonly neuter: "n"
}
type Gender = (typeof Gender)[keyof typeof Gender]

/** One ICU message per text of `DataLabels` and of each feature's labels. */
type Messages = Words<Omit<DataLabels, "issues" | "errors"> & ViewLabels & ImportLabels & FeatureLabels> & {
  readonly issues: Readonly<Record<IssueCode, string>>
  /** `codes` words a backend's error codes, with `{field}` for a field's: `errors.codes.unknown_email`. */
  readonly errors: Words<DataLabels["errors"]> & {
    readonly codes?: Readonly<Record<string, string>>
  }
}

/**
 * Under `resources.<key>`. Any of the package's own texts there words it for this resource's blocks, with the same
 * values: `notFound: "Task not found."`, `editConflict: { changed: "…" }`, `confirmRemove: "Delete task?"`.
 */
type ResourceMessages = DeepPartial<Omit<Messages, keyof ResourceOwnMessages>> & ResourceOwnMessages

type MessagesInput = DeepPartial<Messages> & {
  /** A field's word for every resource that doesn't word it under `resources.<key>.fields` (`stdField`). */
  readonly fields?: Readonly<Record<string, string>>
  /** A state's word where it differs from the action's (`stdState`). */
  readonly states?: Readonly<Record<string, string>>
  readonly resources?: Readonly<Record<string, ResourceMessages>>
  readonly [key: string]: unknown
}

type StrictMessages<Resources extends readonly unknown[]> = Messages & {
  readonly resources: ResourcesCatalog<Resources>
  readonly [key: string]: unknown
}

type PickLocaleOptions = {
  supported: readonly string[]
  /** When nothing else fits. */
  fallback: string
  /** The signed-in person's saved language; `undefined` before sign-in. */
  profile?: string | null | undefined
  /** A choice made in this browser before sign-in, as a cookie keeps it. */
  chosen?: string | null | undefined
  acceptLanguage?: string | null | undefined
}

/** `NotificationsScreenLabels` in a locale; `useLabels(notificationsScreenLabelsOf)` reads it in the layer's. */
declare const notificationsScreenLabelsOf: LabelsOf<NotificationsScreenLabels>

/** `PaletteLabels` in a locale; `useLabels(paletteLabelsOf)` reads it in the layer's. */
declare const paletteLabelsOf: LabelsOf<PaletteLabels>

/** A calendar day as `YYYY-MM-DD`, with no time and no zone: a due date, a birthday, a booking's day. */
type PlainDate = string

type PlainDates = {
  /** A real day of the calendar written as `YYYY-MM-DD`: `"2026-02-30"` isn't one. */
  is(value: unknown): value is PlainDate
  /** The day itself, or the day of an ISO date-time (`2026-12-06T10:00:00Z`) as written; `undefined` otherwise. */
  parse(raw: unknown): PlainDate | undefined
  /** The day an instant falls on in `timeZone` (an IANA zone, default `UTC`). */
  of(value: Date | number | string, timeZone?: string): PlainDate
  /** Today in `timeZone` (default `UTC`); `now` is the instant to read, `Date.now()` by default. */
  today(timeZone?: string, now?: Date | number): PlainDate
  /** `days` later, or earlier when negative. */
  add(day: PlainDate, days: number): PlainDate
  /** 0 for Sunday to 6 for Saturday, as `Date.getDay`. */
  weekday(day: PlainDate): number
  /** Negative when `to` comes first. */
  daysBetween(from: PlainDate, to: PlainDate): number
  /** For `sort`: earlier days first. */
  compare(a: PlainDate, b: PlainDate): number
  /** Midnight UTC of the day, to format with `Intl` in `UTC`. */
  toUtc(day: PlainDate): number
}

/**
 * Calendar days as `YYYY-MM-DD` strings, computed in UTC so they never move a day with the runtime's or the viewer's
 * zone. Pair with `fmt.day` to show one.
 */
declare const plainDate: PlainDates

type RichPart =
  | string
  | {
      readonly tag: string
      readonly children: readonly RichPart[]
    }

/** `ScheduleLabels` in a locale; `useLabels(scheduleLabelsOf)` reads it in the layer's. */
declare const scheduleLabelsOf: LabelsOf<ScheduleLabels>

/** `SeriesLabels` in a locale; `useLabels(seriesLabelsOf)` reads it in the layer's. */
declare const seriesLabelsOf: LabelsOf<SeriesLabels>

/** `SessionLabels` in a locale; `useLabels(sessionLabelsOf)` reads it in the layer's. */
declare const sessionLabelsOf: LabelsOf<SessionLabels>

/** `LanguageLabels` in a locale; `useLabels(languageLabelsOf)` reads it in the layer's. */
declare const languageLabelsOf: LabelsOf<LanguageLabels>

/**
 * The shipped catalog's words for common actions and answers, by meaning: `msg(std.save)`, `t(std.cancel)`. Every
 * shipped locale has them, so an app reuses these keys instead of adding its own "Save" or "Cancel".
 */
declare const std: Readonly<{
  save: "save"
  cancel: "cancel"
  edit: "edit"
  remove: "remove"
  delete: "remove"
  restore: "restore"
  undo: "undo"
  open: "open"
  close: "close"
  back: "back"
  next: "next"
  retry: "retry"
  confirm: "confirm"
  ok: "ok"
  stop: "stop"
  discard: "discard"
  yes: "yes"
  no: "no"
  loading: "loading"
  notSet: "notSet"
  actions: "actions"
  columns: "columns"
  export: "exportFile"
  import: "importFile"
  loadMore: "loadMore"
  clearSelection: "clearSelection"
  signIn: "session.signIn"
  signOut: "session.signOut"
}>

type StdKey = (typeof std)[keyof typeof std]

/**
 * The shipped catalog's words for fields most resources have, under `fields.<field>`. A resource's column, field and
 * filter take `resources.<key>.fields.<field>`, then its schema's title, then this, so a resource sets only the
 * fields whose word differs.
 */
declare const stdField: Readonly<{
  name: "fields.name"
  title: "fields.title"
  description: "fields.description"
  email: "fields.email"
  phone: "fields.phone"
  address: "fields.address"
  city: "fields.city"
  country: "fields.country"
  status: "fields.status"
  type: "fields.type"
  category: "fields.category"
  tags: "fields.tags"
  notes: "fields.notes"
  owner: "fields.owner"
  code: "fields.code"
  date: "fields.date"
  amount: "fields.amount"
  price: "fields.price"
  quantity: "fields.quantity"
  total: "fields.total"
  currency: "fields.currency"
  createdAt: "fields.createdAt"
  createdBy: "fields.createdBy"
  updatedAt: "fields.updatedAt"
  updatedBy: "fields.updatedBy"
}>

type StdFieldKey = (typeof stdField)[keyof typeof stdField]

/** A state whose word differs from the action's in some language: "Open" is `std.open` (Abrir) or this (Abierto). */
declare const stdState: Readonly<{
  open: "states.open"
  closed: "states.closed"
}>

type StdStateKey = (typeof stdState)[keyof typeof stdState]

/** `TenantLabels` in a locale; `useLabels(tenantLabelsOf)` reads it in the layer's. */
declare const tenantLabelsOf: LabelsOf<TenantLabels>

type OverrideIssue = {
  readonly tenant: string
  /** The locale's code. */
  readonly locale: string
  /** Empty for `loadFailed`. */
  readonly key: string
  readonly code: OverrideIssueCode
  /** The base message's arguments, sorted. */
  readonly expected: readonly string[]
  /** The override's arguments, sorted; empty when it couldn't be read. */
  readonly found: readonly string[]
  readonly message: string
}

/** A tenant's or app's overrides: `MessagesInput` nesting (`{ resources: { orders: { one: "Pedido" } } }`) or flat keys. */
type TenantCatalog = MessagesInput | Catalog | Readonly<Record<string, unknown>>

type TenantMessagesLoader = (
  tenant: string,
  locale: string,
) => TenantCatalog | undefined | Promise<TenantCatalog | undefined>

/** A `Locale` with a tenant's overrides over its base. */
type TenantLocale = Locale & {
  readonly tenant: string
  /** The overrides it took, by flat key: plain data a server render passes to `useTenantLocale`'s `initial`. */
  readonly overrides: Readonly<Record<string, string>>
  /** The overrides it left out, and why. */
  readonly issues: readonly OverrideIssue[]
}

type TenantMessagesOptions = {
  /** A tenant's overrides in a locale: from a table, a CMS, a file per tenant. `undefined` for none. */
  load: TenantMessagesLoader
  /** In ms, how long a loaded catalog serves before the next `locale` loads it again. Default: until `invalidate`. */
  ttl?: number | undefined
  /** Throw an `OverrideError` on the first invalid override instead of leaving it out. */
  strict?: boolean | undefined
  /** Each override left out; a development build also warns in the console. */
  onReject?: ((issue: OverrideIssue) => void) | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

type TenantMessages = {
  /** `base` with `tenant`'s overrides in `base.code`, loaded once per tenant and code and shared by concurrent calls. */
  locale(tenant: string, base: Locale): Promise<TenantLocale>
  /** What `locale` resolves to, when the catalog is already loaded; `undefined` before. */
  peek(tenant: string, base: Locale): TenantLocale | undefined
  /** Uses `overrides` (a server render's `TenantLocale.overrides`) for `tenant` in locale `code` until it's loaded or invalidated. */
  prime(tenant: string, code: string, overrides: TenantCatalog): void
  /** Forgets the loaded catalogs: all of them, a tenant's, or a tenant's in one locale. */
  invalidate(tenant?: string, code?: string): void
  /** Called after a load, a prime or an invalidation. */
  subscribe(listener: () => void): () => void
}

/** `ThreadLabels` in a locale; `useLabels(threadLabelsOf)` reads it in the layer's. */
declare const threadLabelsOf: LabelsOf<ThreadLabels>

/** Where a definition's words go in a catalog. */
type CatalogPlace = {
  /** What a language loads its words with: `defineLocale(…, { words: { customers: () => import(…) } })`. */
  readonly scope: string | undefined
  /** The catalog key of one of its words: `resources.customers.fields.name` for `fields.name`. */
  key(path: string): string
}

/** What carries words a catalog can translate: a resource, a `defineValues`, a `defineWords`, an action. */
type Worded = {
  /** Its words in the source language, whose shape a translation has. */
  readonly "~words": unknown
  readonly "~catalog": CatalogPlace
}

/**
 * The words a translation of `W` gives: every label its definition has, its other words where it says them, and no
 * other. An action without input has no `fields`.
 */
type WordsOf<W> = W extends {
  readonly "~words": infer Shape
}
  ? Needed<Shape>
  : never

/** One definition's words in another language, for `defineLocale`'s `words`. */
type Translation = {
  readonly language: string
  /** By catalog key. */
  readonly words: ReadonlyMap<string, string>
}

/**
 * A definition's words in another language, in the definition's own shape: a resource's, an action's, settings', a
 * `defineValues`' values, or the sentences of a `defineWords`, each with the source's placeholders. A field takes its
 * label, or `{ label, description, placeholder… }` and, for lines or a group, its `fields`. A missing label, or a word
 * the definition doesn't have, fails in the compiler; `app-sdk check` warns of any other word a language lacks.
 */
declare function translate<W extends Worded, const T extends WordsOf<W>>(
  of: W,
  language: string,
  words: T & Checked<W, T>,
): Translation

/** `UploadLabels` in a locale; `useLabels(uploadLabelsOf)` reads it in the layer's. */
declare const uploadLabelsOf: LabelsOf<UploadLabels>

/** What a list's saved views say; `useLabels(viewLabelsOf)` reads it in the layer's language. */
declare const viewLabelsOf: LabelsOf<ViewLabels>

/** `ViewSharingLabels` in a locale; `useLabels(viewSharingLabelsOf)` reads it in the layer's. */
declare const viewSharingLabelsOf: LabelsOf<ViewSharingLabels>

/** The placeholders of an ICU sentence, inside its plurals and selects too: `"Refunded {amount}"` is `"amount"`. */
type Holes<S extends string> = string extends S ? string : Read<S, [true], never>

/** What a placeholder takes: text, a number, another message, or a value that formats itself (`amount(cents)`). */
type WordValue = string | number | MessageRef | Formatted

/** A `defineWords`: each sentence is a message, or a function of its placeholders. */
type Words<S extends Source> = {
  readonly [K in keyof S]: Sentence<S[K]>
} & {
  readonly "~source": S
  readonly "~words": {
    readonly [K in keyof S]: string
  }
  readonly "~catalog": CatalogPlace
}

/** The same sentences in another language, each with the source's placeholders. */
type TranslationOf<S extends Source, T> = {
  readonly [K in keyof T]: K extends keyof S
    ? T[K] extends string
      ? SameHoles<S[K], T[K]>
      : string
    : Mistake<`The definition has no word "${K & string}"`>
}

/**
 * The sentences of a screen or a module, in the app's source language, under a scope: `words.refunded({ amount })`.
 * Each is a message any text takes, or a function of its ICU placeholders. Another language gives them with
 * `translate(words, "es", {…})`.
 */
declare function defineWords<const S extends Source>(scope: string, source: S): Words<S>

/** `WorkLabels` in a locale; `useLabels(workLabelsOf)` reads it in the layer's. */
declare const workLabelsOf: LabelsOf<WorkLabels>

/** `WorkflowLabels` in a locale; `useLabels(workflowLabelsOf)` reads it in the layer's. */
declare const workflowLabelsOf: LabelsOf<WorkflowLabels>

/** `AssigneeLabels` in a locale; `useLabels(assigneeLabelsOf)` reads it in the layer's. */
declare const assigneeLabelsOf: LabelsOf<AssigneeLabels>
```

<!-- /reference -->

<!-- reference /react use-format -->

```ts
/**
 * `format` in the nearest `DataLayer`'s or `LocaleProvider`'s language and time zone, the same on the server and in the
 * browser: until the page has hydrated a relative time prints the date, unless given `now`. A render that calls
 * `relative` renders again once a minute on the shared clock; one that never calls it never does.
 */
declare function useFormat(options?: FormatOptions): Formatter
```

<!-- /reference -->

<!-- reference /react rich-text -->

```ts
type RichTextProps = {
  /** A formatted message with tags: `I accept the <link>terms</link>`. */
  text: string
  /** The element each tag becomes, with what it wraps as its children: `{ link: <a href="/terms" /> }`. */
  tags: Readonly<
    Record<
      string,
      ReactElement<{
        children?: ReactNode
      }>
    >
  >
}

/** Only the tags in `tags` become elements; any other `<` stays text. */
declare function RichText({
  text,
  tags,
}: RichTextProps): import("react").FunctionComponentElement<import("react").FragmentProps>
```

<!-- /reference -->

<!-- reference /react locale -->

```ts
type LocaleState = {
  /** A BCP 47 code. */
  code: string
  /** Always a `Locale`: given only a code, the package's English words it and the code formats numbers and dates. */
  locale: Locale
  /** `locale`, or the language `setLocale` just switched to while the next render is pending: for an event handler. */
  current(): Locale
  timeZone: string | undefined
  /** The languages the app ships, for a switcher; the current one alone when it gave none. */
  locales: readonly Locale[]
  /** Switches to another of the app's `locales` without a reload; refused with why for a code it doesn't ship. */
  setLocale(code: string): Decision
}

type LocaleProviderProps = {
  /** The code the server resolved for the request (`nextLocale`), or a `Locale`. Default `locales`' current one. */
  locale?: Locale | string
  /** The app's `locales` (`app.locales`): the languages `setLocale` switches between. */
  locales?: AppLocales
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** After `setLocale` switches: save the choice to the profile or a cookie, or refresh server components. */
  onLocaleChange?: (code: string) => void
  children: ReactNode
}

/**
 * The language for `useFormat`, `useText`, `msg()` and every method that words text: the app's. Give it
 * `app.locales` as `locales`, and the code the server resolved as `locale`, so the server and the browser render the
 * same text. A `DataLayer` inside takes this one.
 */
declare function LocaleProvider({
  locale: given,
  locales,
  timeZone,
  onLocaleChange,
  children,
}: LocaleProviderProps): import("react").JSX.Element

declare function useLocale(): LocaleState

type LocalesState = {
  current: Locale
  /** The app's languages, each worded by itself in a switcher (`Intl.DisplayNames`). */
  available: readonly Locale[]
  /** Refused with why for a language the app doesn't ship. */
  set: (code: string) => Decision
}

/** The app's language and the others it ships, for a language switcher. */
declare function useLocales(): LocalesState

/**
 * The app's own words in the nearest language: `t("orders.title")`, `t(msg("orders.count", { count }))`. A key no
 * catalog has prints as the key. Called in an event handler right after `setLocale`, it speaks the new language.
 */
declare function useText(): (key: string | MessageRef, values?: MessageValues) => string
```

<!-- /reference -->

### 7.8 Checking the catalogs: `app-sdk i18n check`

`npx app-sdk i18n check` reads the app's catalogs (one `<code>.json` per language in every `messages/`, `locales/` or `i18n/` folder of the project, or the `--messages` folders) and the literal `msg("…")` and `t("…")` keys of its sources (`--src`, the project by default, without tests). It is deterministic and offline, for CI. Errors exit with 1:

| Code              | Means                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `missing`         | a key the default language (`--default`, `en` when there is one) has and another lacks   |
| `orphan`          | a key another language has and the default lacks (`gender` may be in some languages)     |
| `unknown-key`     | a key the code uses that no catalog has, the shipped ones included                       |
| `syntax`          | a message that isn't valid ICU MessageFormat                                             |
| `placeholders`    | a message whose arguments differ from the default language's                             |
| `invalid-catalog` | a file that isn't JSON, or a value that isn't a message or a group of them               |
| `long-action`     | with `--max-action-words <n>`, a `resources.<key>.actions.*` or `.submit.*` label longer |

Warnings exit with 0, or 1 with `--strict`:

| Code                  | Means                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `standard-duplicate`  | a key of the app whose words are, in every language, the package's for a `std`, `stdField` or `stdState` key: use that key                  |
| `repeated`            | a short text (three words or fewer) worded the same in every language under two or more namespaces: keep one key for it                     |
| `machine-translation` | a language's machine translations (`app-sdk i18n translate`) still listed in its `<code>.meta.json`: review them, then delete their entries |

```sh
npx app-sdk i18n check
npx app-sdk i18n check --messages src/messages --src src --max-action-words 3 --strict --json
```

`--json` prints `{ ok, errors, warnings, keysInCode, catalogs, problems }`, each problem with its `severity`, `code`, `message`, `key` (or `keys`), `locale`, `file`, `line` and `suggestion`.

### 7.9 Machine translations: `app-sdk i18n translate` and `audit`

`app-sdk i18n translate` fills the keys the default language has and other languages lack, by asking a provider you name. The package bundles no AI SDK, sends nothing without `--provider` and holds no API key: the provider is a command you run (it reads its own keys from its environment) or an `http(s)://` endpoint.

```sh
npx app-sdk i18n translate --to fr,de --provider "node scripts/translate.mjs"
npx app-sdk i18n translate --to pt --provider https://translate.internal/v1 --dry-run --json
```

A command gets the request as JSON on its standard input and prints the answer on its standard output; an endpoint gets the same JSON as a `POST` body and answers with it. A non-zero exit, a failed status or an answer that isn't JSON leaves the keys missing and exits with 1. Requests go one at a time, `--batch` messages each (40 by default), with a `--timeout` in milliseconds (120 000):

```json
{
  "task": "translate-messages",
  "from": "en",
  "to": "fr",
  "messages": [
    { "key": "orders.count", "text": "{count, plural, one {# order} other {# orders}}", "placeholders": ["count"] }
  ]
}
```

```json
{ "translations": { "orders.count": "{count, plural, one {# commande} other {# commandes}}" } }
```

Each translation must be valid ICU MessageFormat with the default language's placeholders and rich-text tags; one that isn't is rejected with why, nothing is written for it, and the command exits with 1. A key the answer leaves out is reported as unanswered. Accepted translations go into `<code>.json` in its groups (flat when its keys are dotted at the top level), with its indentation, and each is listed in a sidecar beside it, `<code>.meta.json`:

```json
{ "machine": { "orders.count": { "source": "{count, plural, one {# order} other {# orders}}", "provider": "node" } } }
```

`source` is the default language's text it was translated from; `provider` is the command's program or the endpoint's origin, never its arguments or query. The catalog itself stays plain messages, so loaders and `i18n check` read it as before: a sidecar rather than a `"$machine": true` entry, which would be a value that isn't a message. `i18n check` warns with `machine-translation` while a language has entries, and names the ones whose default-language text changed since. A person reviews each translation, then deletes its entry (or the file).

`app-sdk i18n audit` prints suggestions and never writes. Without `--ai` it reports short labels (three words or fewer) whose translation is half again as long as the default language's, where a button or a menu may cut it. With `--ai --provider <command|url>` it also sends each language's pairs to the provider, which answers what it finds in tone, register or length:

```json
{
  "task": "review-translations",
  "from": "en",
  "to": "fr",
  "messages": [{ "key": "orders.title", "text": "Orders", "translation": "Liste des commandes" }]
}
```

```json
{ "suggestions": [{ "key": "orders.title", "issue": "longer than the tab it names", "suggestion": "Commandes" }] }
```

A suggested text that breaks the placeholders or tags is printed with why. `--to` limits both commands to some languages, `--messages` and `--default` work as in `i18n check`, and `--json` prints `{ ok, dryRun, results }` (each result with `written`, `rejected`, `unanswered` and `errors`) or `{ ok, suggestions, errors }`. `audit` exits with 1 only when the provider failed.

### 7.10 A tenant's own words: `tenantMessages`

A tenant can word the app its own way: "Ticket" where the app says "Order", its own "Save". `defineTenant`'s `messages` loads a tenant's overrides for a locale (from a table, a CMS, a file per tenant), and they are merged over the app's catalog (the shipped one and the app's `messages`), cached per tenant and locale code, with concurrent loads shared. `tenantMessages({ load, ttl, strict, onReject })` does the same without a tenant model.

Every override is checked against the base message: its key must exist there, it must be valid ICU MessageFormat, and it must take exactly the base message's arguments. One that drops or adds a placeholder (`"Delete {target} from {place}?"` over `"Delete {target}?"`), names no base message, isn't text or doesn't parse is left out and the base message shows: it lands in the locale's `issues` (`{ tenant, locale, key, code, expected, found, message }`, `code` an `OverrideIssueCode`), goes to `onReject`, and a development build warns in the console. A loader that throws serves the base catalog (an `OverrideIssueCode.loadFailed` issue) and is asked again on the next call. `strict: true` throws an `OverrideError` instead. Keys are never renamed: an override uses the catalog's own keys, nested or flat.

```ts
import { defineTenant, TenantLocation } from "@eskais/app-sdk/settings"

export const tenant = defineTenant({
  location: { kind: TenantLocation.path },
  list: ({ session }) => listTenants(session),
  // { save: "Store", resources: { orders: { one: "ticket", other: "tickets" } } }, or undefined for none
  messages: (id, locale) => db.tenantMessages(id, locale),
})

const words = await tenant.locale("acme", locales.get("en")!)
words.t("resources.orders.one") // "ticket"
words.issues // what was left out, and why
tenant.messages?.invalidate("acme") // after the tenant edits its words
```

On Next, `nextTenantLocale({ locales, locale, messages: tenant, tenant: id })` resolves the request's language with its tenant's overrides and makes it the language of the request's server components; `resourceHandler({ tenant })` answers in it when the tenant has `messages`. In the browser, `useTenantLocale(tenant, id, base, { initial })` starts from the overrides the server rendered with (`TenantLocale.overrides`, plain data) and follows a load or an `invalidate`; pass it to `DataLayer` as `locale`, inside the `LocaleProvider` that holds the app's languages.

```tsx
// app/t/[tenant]/layout.tsx
const id = await requestTenant(tenant, { params: await params })
const words = await nextTenantLocale({ locales, locale: await requestLocale(), messages: tenant, tenant: id })
return (
  <TenantWords id={id} initial={"overrides" in words ? words.overrides : undefined}>
    {children}
  </TenantWords>
)

// TenantWords, a client component
const { locale } = useLocale()
const worded = useTenantLocale(tenant, id, locale, { initial })
return (
  <DataLayer app={app} user={user} locale={worded}>
    {children}
  </DataLayer>
)
```

`Locale.source(key)` returns the ICU message a key formats, as written: what the check compares against. `defineLocale` locales have it; a locale from `fromI18next`, `fromIntl` or `fromNextIntl` doesn't, and over one only the key and the syntax are checked.

<!-- reference /settings/react use-tenant-locale -->

```ts
type UseTenantLocaleOptions = {
  /** The overrides the server rendered with (`nextTenantLocale(…).overrides`), so hydration matches. */
  initial?: TenantCatalog | undefined
}

/**
 * `base` with `tenant`'s overrides: `base` until they load, then the merged `Locale`; an `invalidate` loads them again.
 * Pass it to `DataLayer` as `locale`, inside the `LocaleProvider` that holds the app's languages.
 */
declare function useTenantLocale(
  source: AnyTenant | TenantMessages | undefined,
  tenant: string | undefined,
  base: Locale,
  options?: UseTenantLocaleOptions,
): Locale
```

<!-- /reference -->

## 8. Resources and relations

### 8.1 `defineResource`

A resource is one kind of record the app shows and edits: its service, its fields and its rules. The list, the forms, the record's page, the filters, the types and the bodies it sends come from the fields. Every block, hook, route and agent tool reads it.

```tsx
import { data, defineResource, defineValues, Filter, Idempotency, restService, SortDirection } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { choice, datetime, money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.success },
  cancelled: "Cancelled",
})

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders", { batch: true }),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true }),
    total: money({ label: "Total", required: true, sortable: true }),
    status: choice(orderStatus, { label: "Status", filter: Filter.multiple }),
    placedAt: datetime({ label: "Placed", relative: true, readOnly: true, sortable: true }),
    updatedAt: data(z.string()),
  },
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  refresh: { interval: 20_000, onFocus: true },
  concurrency: { version: (row) => row.updatedAt },
})
```

- The first argument is the resource's key. It's stable: it names the cache entries, the agents' tools, the saved views, the path and the scope its translations load by.
- The row, its bodies and its filter are inferred: `Row<typeof orders>`, `CreateInput<typeof orders>`, `UpdateInput<typeof orders>` and `ListFilter<typeof orders>`. `fields` needs an `id`. `defineResource<Order>()("orders", { … })` checks the fields against a type the project already generates, or takes `schema`, a Standard Schema of the row.
- The fields say what the service promises; a read doesn't check it, and `app-sdk contract` compares a running backend with them. A value that may be `null` says `nullable: true`, and one only the record's own read brings, `loaded: Loaded.detail`.
- `recordSchema(fields)` and `bodySchema(fields, stage)` are the Standard Schemas of a row and of a body, for a server or `memoryService`.

**Fields.** Import them from `@/components/ui/fields` (item `fields`): each brings its cell, its control and its filter, and a form's control loads with the first form that shows it.

| Function                   | The record holds                  | Its own options                                                                                                                       |
| -------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                     | a string                          | `format: TextFormat.multiline`, `markdown`, `email`, `phone`, `url`, `password`; `minLength`, `maxLength`                             |
| `number`                   | a number that isn't money         | `min`, `max`, `integer`, `step`                                                                                                       |
| `money`                    | a number in the app's units       | `currency`, `units`, `currencyField` (the row's own currency, or a related record's), `min`, `max`                                    |
| `date`, `datetime`, `time` | `2026-12-22`, an instant, `09:30` | `min`, `max`; `datetime({ relative: true })` reads "3 hours ago"                                                                      |
| `duration`, `color`        | `PT1H30M`, `#0a7cff`              |                                                                                                                                       |
| `choice(values)`           | one of a `defineValues`           | `look: ChoiceLook.status`, `badge`, `text`; `control: ChoiceControl.radio`, `select`; `multiple`; `offered`, the values a form offers |
| `flag`                     | `true` or `false`                 | `control: FlagControl.switch`, `checkbox`                                                                                             |
| `tags`                     | a list of free words              | `suggestions`                                                                                                                         |
| `relation(() => other)`    | `{ id, name }`                    | `show`, `input`, `multiple`, `load`, `create`, `denied`                                                                               |
| `file`, `image`            | the stored file's reference       | `upload`, `multiple`; `image` takes `look: ImageLook.avatar` and `altField`                                                           |
| `lines(fields)`            | a list of records of its own      | `total`, `layout`, `locked: { price: (line) => line.invoiced === true }`                                                              |
| `group(fields)`            | one record inside the record      |                                                                                                                                       |
| `recurrence`               | how often it repeats              | `series`                                                                                                                              |
| `data<Type>()`             | the type, which nothing checks    | none: it is read and never shown                                                                                                      |
| `data(schema)`             | what the schema says              | none: it is read and never shown                                                                                                      |

Every one but `data` also takes:

| Option                                | What it does                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `label`, `description`, `placeholder` | its words                                                                                                                 |
| `required`                            | a create must bring it, and a form won't save it empty, while it shows                                                    |
| `readOnly`                            | shown, never written                                                                                                      |
| `only: Stage.create`                  | written in a create only (an SKU), or `Stage.update`, in an edit only                                                     |
| `sortable`, `filter`                  | `sortable: "placed_at"` gives the server's name; `filter: { by, allLabel, tokens, initial }` says the rest                |
| `column`                              | `false` keeps it out of the list, not of the record; `Column.optional`; `{ width, align, mobile, link, editable, empty }` |
| `form`                                | `false` keeps it out of the form; `{ colSpan: 2 }` gives it the full width                                                |
| `nullable`, `loaded`                  | what the backend may leave empty, or send only with the record                                                            |
| `can`                                 | who sees it: `({ has }) => has(…) \|\| Hidden`; anything but `true` hides it, and `locked` shows it without editing       |
| `validate`                            | a rule over its value: the sentence, or nothing                                                                           |
| `schema`                              | a check of your schema library, for what no option says                                                                   |
| `display`                             | the text shown in place of the value                                                                                      |
| `transient`                           | only in the form, never sent: a repeated password                                                                         |

**The rest of a resource**

- `computed` adds columns worked out from the row: `{ balance: { field: money({ label: "Balance" }), value: (row) => row.total - row.paid } }`. They show, export and sort the loaded page, and never reach the server.
- `filters` adds filters with no column: `{ overdue: flag({ label: "Overdue only" }) }`. A `flag` is one checkbox, which filters by `true`; a codec's `flagParam({ on: "overdue" })` writes it as a word. One with no `label`, `customerId: number()`, has no control: a link or the app's code gives it, as one value.
- `check(values, { row })` holds the rules that read several fields or the row, and answers `{ field: sentence }`. `hidden: { reason: (values) => … }` leaves a field out of the form: it isn't asked for even if it's `required`, isn't sent, and keeps what the record had. `locked: { total: (row) => … }` turns it off with a reason.
- `groups: [{ id, label, fields }]` are the form's groups, `defaults` what a create opens with, `submit: { create, update }` its button and `messages: { created, saved, removed, conflict }` its notices, each a text or a function of the row.
- `related` adds other resources' records to the record's page ([8.3](#83-relations)), and `heading` its title when it isn't `title`.
- Texts are strings in the definition; `translate(orders, "es", { … })` gives them in another language ([7.2](#72-texts-definewords-and-translate)). `resource.in(locale)` is the resource worded in one, cached per locale.
- `can` has an answer or a function per verb (`list`, `get`, `create`, `update`, `remove`, `restore`, `export`, `import`, `history`), `({ row, has, user })`, that answers as an action's `can` does: `true`, `false`, `{ allowed: false, reason }` or `Hidden` ([5.3](#53-who-may-permissions-me-and-can)). The blocks turn the control off with it and an agent's step fails with it. `Hidden` leaves the verb's button out, and `resource.visibleFor(verb, row, { session })` answers it. `resource.check(verb, row, { session })` answers the `Decision`.
- `staleTime` (ms, default 30 000), `exportLimit` (rows a browser export reads, default 10 000), `softDelete` (default the service's `capabilities.restore`) and `searchable` (default true).
- `idempotency` declares, per `ResourceAction`, which writes may run again after a failure: none by default. `Idempotency.key` sends one `idempotencyKey` per submit, the same on every retry. See [Errors and retries](#4-errors-and-retries).
- `concurrency.version` reads a record's version; updates and deletes send it, and a newer record on the server rejects them with an `EditConflict` ([8.4](#84-edit-conflicts)). Without it, the service's `versionOf`.
- `routes` names the paths (`base`, a `create` or `edit` segment such as `"nuevo"`) and may replace a screen with a component; `detail` adds `tabs`, `sections` and an `aside` to the record page. `shortcuts` gives the keys that go to the list (`"g o"`) and open a new record (`"n"`).
- `actions` lists the resource's own actions ([Actions](#9-actions)); a function when they refer back to the resource.
- A field's `transient: true` is only in the form: shown and checked, and dropped before the save. A repeat is compared in `check`: `check: (values) => ({ repeat: values.repeat === values.password ? undefined : msg("issues.mismatch") })`, with the catalog's sentence.
- The column that shows the record's title is a link to its own page (`paths.record(row)`) in a table; `column: { link: true }` does it for another field. It's followed on mouse press and named by the value.
- A field's `filter` may say more: `filter: { by, allLabel, tokens, initial }`. A number, money or a date filters by range, and `Filter.multiple` takes several values. `allLabel` names the choice that clears a filter ("All statuses", "Anyone"); `tokens` are fixed choices before its options, for values the query reads as words (Me and Unassigned, written `me` and `none` with a `tokenParam`), and a resource filter with `tokens` offers every row of the target as an option after them.
- `scope: { parent, key }` lists the resource under a parent record. `resource.at(id)` is the resource bound to that parent, cached per id: its lists filter by `key`, its creates send it, the parent's column, field and filter go, and its paths start at the parent's record (`/projects/7/tasks`, `/projects/7/tasks/12/edit`). `match` reads those nested paths with the parent's id (`parent` on the match), `paths.record(row)` is a row's page under its own parent, and `nav.resources()` serves the scoped resources of the manifest's resources before them, so `NavScreen` and `navPage` open `/projects/7/tasks` bound to project 7. `parent` is a function when the two modules import each other.

```ts
export const tasks = defineResource("tasks", {
  one: "Task",
  other: "Tasks",
  service: taskService,
  title: (row) => row.title,
  scope: { parent: () => projects, key: "projectId" },
  fields: {
    id: number(),
    projectId: data(z.number()),
    title: text({ label: "Title", required: true }),
    status: choice(taskStatus, { label: "Status", filter: { allLabel: "Any status" } }),
    dueDate: date({ label: "Due" }),
    assignee: relation(() => members, {
      label: "Assignee",
      show: "name",
      input: "assigneeId",
      nullable: true,
      column: { empty: unassigned },
      filter: { tokens: assigneeTokens },
    }),
  },
  filters: { overdue: flag({ label: "Overdue only" }) },
})

tasks.at(7).paths.list() // "/projects/7/tasks"
```

### 8.2 Refresh policy

`refresh` says when a resource's lists and records reload on their own. A list may override it (`useResourceList(resource, { refresh })`, the blocks' `refresh` prop).

| Option        | Default                | Meaning                                                                                      |
| ------------- | ---------------------- | -------------------------------------------------------------------------------------------- |
| `onFocus`     | `false`                | reload stale data when the window gets focus again                                           |
| `onReconnect` | `true`                 | reload stale data when the browser is back online                                            |
| `interval`    | `false`                | reload a shown list every so many ms while the page shows; a 429 waits for its `Retry-After` |
| `staleTime`   | the resource's, 30 000 | how long data counts as fresh, in ms                                                         |
| `newRows`     | `NewRows.hold`         | what a background reload does with rows the list didn't show                                 |

With `NewRows.hold`, a background reload never moves the table under the person: shown rows update in place, rows that are gone leave, and new rows wait behind a "Show N new rows" button. A reload after a change made in this browser shows them at once. `"show"` puts them in as read. `useResourceList` and the blocks do this.

A poll the server rate limits (429, `ErrorReason.rateLimited`) keeps the rows on screen with no error, waits until the error's `retryAt` (its `Retry-After`), at least `interval`, and then polls at `interval` again. The hooks do this for every resource read; `usePollUntil` (`@eskais/app-sdk/live/react`) does it for a poll of your own.

### 8.3 Relations

A field says what a record points at or holds. The list, the form, the filter and the record's page read it, and lists read related records in batches.

```tsx
import { defineResource, hasMany } from "@eskais/app-sdk"

import { group, lines, number, relation, text } from "@/components/ui/fields"

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: orderService,
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true }),
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", required: true }),
    tags: relation(() => tags, { label: "Tags", show: "name", input: "tagIds", multiple: true }),
    shipping: group({ city: text({ label: "City" }), street: text({ label: "Street" }) }, { label: "Shipping" }),
    lines: lines(
      { product: text({ label: "Product" }), units: number({ label: "Units", min: 1 }) },
      { label: "Lines" },
    ),
  },
  related: { invoices: hasMany("invoices", { foreignKey: "orderId" }) },
})
```

| Declared as                       | The row holds                                  | Shows as                                                                                |
| --------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| `relation(() => other, { show })` | `{ id, name }`; a body sends the id as `input` | the related record's title, a combobox, a filter (`create: true` offers to add one)     |
| `relation(…, { load: true })`     | the id alone                                   | the same: the list reads the names in batches                                           |
| `relation(…, { multiple: true })` | a list of them                                 | chips; a multiple combobox                                                              |
| `group(fields)`                   | one record inside the record                   | its fields, as `shipping.city`                                                          |
| `lines(fields)`                   | a list of records of its own, saved with it    | `ResourceLines` in the form, a table on the record's page                               |
| `hasMany`, in `related`           | nothing: the children name it in `foreignKey`  | a tab on the record page (`/orders/12/invoices`), or a sub-table with `RowsMode.inline` |

- Two resources that name each other can't both be inferred. One keeps `relation`; the other takes `relationTo("customers", schema, options)`, with the key and the schema of what the row carries.
- `target` is a function, so two resources can point at each other. `hasMany` also takes the target's key as a string when TypeScript can't infer both.
- A path through a relation (`customer.country.name`) works wherever a column key does. Each page asks the server to embed the relations its visible columns reach (`Query.include`); what the server doesn't embed is read in batches with `getMany`, or one `get` each, through the cache. Either way a related record that no longer exists is left out (a `get` that answers `notFound`), and any other failure fails the read. `resource.listWith` does the same outside the hooks.
- `denied` says what a column shows when the session can't read the target: `RelationDenied.showId` (the default) or `RelationDenied.hide`.
- An inline `hasMany` saves its rows with the parent: the form splits them into the creates, updates and removes to send.
- A line's fields take a field's options. A field that one line lets change and another doesn't is the `locked` of `lines`; one hidden or locked for every line is the resource's `hidden` or `locked`.
- A write also refreshes the resources that show this one's records through a relation.

A value that is another API's code (a role, a country): make that API a resource and point a `relation` at it, with `load: true`; the column shows its label, the form picks it with a combobox, and a page reads the codes it shows with one `getMany`. A code stays text even when it looks like a number (`"007"`).

```tsx
export const roles = defineResource("roles", {
  one: "Role",
  other: "Roles",
  service: roleService,
  title: (row) => row.name,
  fields: { id: text(), name: text({ label: "Name" }) },
})

export const users = defineResource("users", {
  one: "User",
  other: "Users",
  service: userService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    roleCode: relation(() => roles, { label: "Role", show: "name", load: true, required: true }),
  },
})
```

The same definitions work over SQL (foreign keys, joins for `include`), document stores (`group` and `lines` for subdocuments, `relation` for denormalised names, `getMany` with `in`) and REST (`?include=` and `?ids=`).

### 8.4 Edit conflicts

With a version (`concurrency.version`, or a service's `versionOf`), an update or delete sends what the record was when the edit began: `restService` and `springService` send it as `If-Match`, and `memoryService` with `versioned: true` checks it. The version is read from the copy the edit began from, never from the server afterwards: a field of the row, the `ETag` of the response it came in, or, for `memoryService`, its content. `ResourceForm` keeps the version of the record it opened with, even when a reload brings a newer one. A newer record on the server rejects the write with an `EditConflict`, a `ServiceFailure` that also carries:

- `current`: the server's record now;
- `base`: the record the edit started from, when it was known (the cached one by default);
- `mine`: the edit.

Only a real conflict counts (`isEditConflictError`): `ErrorReason.editConflict`, or a versioned write that got a 412 or a conflict carrying the server's record. A backend that takes the version in the body and answers a 409 with `current` works the same with `bodyVersion()` (see [Version transport](#36-version-transport)); without the record, the form reads it again. Any other 409, a taken slug for example, stays a plain `conflict`.

```tsx
import { ConflictChoice, conflictFields, isEditConflict, mergeConflict } from "@eskais/app-sdk"

try {
  await mutations.update(order.id, patch, { version: order.updatedAt })
} catch (error) {
  if (!isEditConflict<Order>(error)) throw error
  const fields = conflictFields(error)
  const merged = mergeConflict(error, { total: ConflictChoice.theirs })
  await mutations.update(order.id, merged, { version: error.current.updatedAt })
}
```

- `conflictFields(records, keys?)` lists the fields the edit sent, each with `base`, `mine`, `theirs` and who changed it (`ConflictChange.mine`, `theirs` or `both`). A `base` that isn't known counts as both sides changing; fields only the server changed aren't listed.
- The conflict dialog starts on the side that changed each field, and the edit's when both did. `mergeConflict(records, choices)` gives the edit with the server's value wherever the choice is `ConflictChoice.theirs`.
- `ResourceForm` shows the conflict dialog with these pieces, and `resourceHandler` (`@eskais/app-sdk/next/server`) answers 412 with the record when `If-Match` is behind, whatever service is behind it.

When the screen should only say what happened, `concurrency: { version, mode: ConflictMode.alert, saveAnyway: true }` (or `ResourceForm`'s `conflict={ConflictMode.alert}` and `saveAnyway`) shows one alert instead of the dialog: "This product was changed by someone else.", with **Reload**, which drops the edit and shows the server's record, and **Save anyway**, which sends the edit again over the newer version. `ConflictMode.dialog` stays the default.

The same works for any versioned write, not only a form: a status change, a toggle. `useEditConflict(resource, id)` from `@eskais/app-sdk/react` holds the conflict instead of rejecting:

```tsx
import { useEditConflict } from "@eskais/app-sdk/react"

import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"

function TicketStatus({ ticket }: { ticket: Ticket }) {
  const conflict = useEditConflict(tickets, ticket.id)
  return (
    <>
      <NativeSelect value={ticket.status} onChange={(event) => void conflict.save({ status: event.target.value })} />
      <ResourceConflictAlert resource={tickets} conflict={conflict} saveAnyway />
    </>
  )
}
```

- `save(change, version?)` updates with the version the record was read at (the cached copy's by default); a newer one on the server becomes `conflict` and resolves `undefined`, and any other failure rejects.
- `reload()` writes the server's record into every cached copy and calls `onReload(row)`, where a form resets; `saveAnyway()` sends `conflict.mine` with the server's version and calls `onSaved(row)`; it rejects, saying why, when there's no conflict. `hold(error)` takes the conflict a write made elsewhere rejected with.
- `ConflictAlert` (in `resource-conflict`) is the alert on its own, for settings or anything else with a version: `title`, and `description` over the catalog's.
- The alert's words are the catalog's `editConflict.changed` and `changedDescription`. Word them for one resource under `resources.<key>.editConflict` ("Someone else saved this task first."), or for one screen with `ResourceConflictAlert`'s `title` and `description`.

<!-- reference /react use-edit-conflict -->

```ts
type UseEditConflictOptions<T> = {
  /** The server's record after Reload: reset a form to it. */
  onReload?: (row: T) => void
  /** The record a save or Save anyway wrote. */
  onSaved?: (row: T) => void
}

type EditConflictState<T> = {
  /** A save that found a newer version, until Reload, Save anyway or `dismiss`. */
  conflict: EditConflict<T> | undefined
  isPending: boolean
  /**
   * Updates the record with the version it was read at (the cached one by default). A newer version on the server is
   * held as `conflict` and resolves `undefined`; any other failure rejects.
   */
  save: (change: Partial<T>, version?: Version) => Promise<T | undefined>
  /** Holds the conflict a write made elsewhere rejected with; `false` for any other error. */
  hold: (error: unknown) => boolean
  /** Drops the edit and shows the server's record in every cached copy and in `onReload`. */
  reload: () => void
  /** Sends the edit again over the newer version. Rejects, saying why, without a conflict. */
  saveAnyway: () => Promise<T | undefined>
  dismiss: () => void
}

/**
 * "This record was changed by someone else", with Reload and Save anyway, for any versioned write: a form's save, a
 * status change, a toggle. Needs the resource's `concurrency`, or a versioned service.
 */
declare function useEditConflict<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options?: UseEditConflictOptions<T>,
): EditConflictState<T>
```

<!-- /reference -->

### 8.5 Create and update bodies

A resource's `create` and `update` bodies come from its fields: a `readOnly` field is in none, `only: Stage.create` keeps one out of updates, and a relation is sent under its `input`. `CreateInput<typeof orders>` and `UpdateInput<typeof orders>` are their types, and `useResourceMutations` and `ResourceForm` take them.

```ts
import { defineResource, restService } from "@eskais/app-sdk"

import { lines, number, text } from "@/components/ui/fields"

export const purchaseOrders = defineResource("purchase-orders", {
  one: "Purchase order",
  other: "Purchase orders",
  service: restService("/api/purchase-orders"),
  title: (row) => row.supplier,
  fields: {
    id: number(),
    supplier: text({ label: "Supplier", required: true }),
    lines: lines({
      productId: number({ label: "Product", required: true }),
      quantity: number({ label: "Quantity", required: true, min: 1 }),
    }),
  },
})

const { create } = useResourceMutations(purchaseOrders)
await create({ supplier: "Greenhill", lines: [{ productId: 4, quantity: 300 }] })
```

- `restService` and `springService` take `Create` and `Update` after `F`; a service of your own types them in `ResourceService<T, Id, F, Create, Update>`. `defineResource` infers them from it and returns the resource with `ResourceInputs<Create, Update>`, a type-only mark.
- A resource whose service doesn't say keeps `Partial<T>`, so nothing changes for it. Blocks that take a `Resource<T>` take this one too.
- `ResourceForm defaults` takes a partial row or a partial body.

<!-- reference . field -->

```ts
/** What a rule of a line's or a group's field is asked besides its own values. */
type ChildContext = {
  /** The values of the form it's in as they are now, over the saved record. */
  readonly record: Readonly<Record<string, unknown>>
  readonly session: Session | undefined
} & CanContext

/** The rules of a line's or a group's fields, as a resource's own `hidden` and `locked` say its fields'. */
type ChildRules<Fs> = {
  /** Leaves a field out as the values change: `{ reason: (line) => line.discount === 0 }`. */
  readonly hidden?: {
    readonly [K in keyof Fs]?: ChildRule<Fs>
  }
  /** Shows a field without letting it change: `{ price: (line, { record }) => record.status === "paid" }`. */
  readonly locked?: {
    readonly [K in keyof Fs]?: ChildRule<Fs>
  }
}

type LinesOptions = Omit<FieldOptions<readonly Readonly<Record<string, unknown>>[]>, "computed"> &
  ListLimits & {
    /** A running total under them. */
    total?: LinesTotal
    /** `LinesLayout.table` by default, `groups` (a group of labelled fields per line) on a narrow screen. */
    layout?: LinesLayout
  }

/** A record's own lines: an order's. Each line's fields are field functions, as the record's are. */
declare function linesField<const Fs extends Fields, const O extends LinesOptions>(
  fields: Fs,
  options?: O & ChildRules<Fs> & ChildComputed<Fs> & RulesOf<O, Fs>,
): Field<
  typeof FieldType.lines,
  Stored<ChildRow<Fs>[], O>,
  Written<ChildInput<Fs, HiddenIn<O>>[], O>,
  O & {
    readonly fields: Fs
  },
  NoUi
>

type GroupOptions = Omit<FieldOptions<Readonly<Record<string, unknown>>>, "computed">

/** A record inside the record: an address. Its fields are field functions, as the record's are. */
declare function groupField<const Fs extends Fields, const O extends GroupOptions>(
  fields: Fs,
  options?: O & ChildRules<Fs> & ChildComputed<Fs> & RulesOf<O, Fs>,
): Field<
  typeof FieldType.group,
  Stored<ChildRow<Fs>, O>,
  Written<ChildInput<Fs, HiddenIn<O>>, O>,
  O & {
    readonly fields: Fs
  },
  NoUi
>

/** What a field holds. One function makes each: `textField`, `moneyField`, `choiceField`… */
declare const FieldType: {
  readonly text: "text"
  readonly number: "number"
  readonly money: "money"
  readonly date: "date"
  readonly datetime: "datetime"
  readonly time: "time"
  readonly duration: "duration"
  readonly color: "color"
  readonly tags: "tags"
  readonly recurrence: "recurrence"
  readonly choice: "choice"
  readonly flag: "flag"
  readonly file: "file"
  readonly image: "image"
  readonly relation: "relation"
  readonly lines: "lines"
  readonly group: "group"
  readonly data: "data"
}
type FieldType = (typeof FieldType)[keyof typeof FieldType]

/** Where a field is written, when it isn't both: in a create only (an SKU), or in an edit only. */
declare const Stage: {
  readonly create: "create"
  readonly update: "update"
}
type Stage = (typeof Stage)[keyof typeof Stage]

/** How a field filters the list, when it isn't by one value. Numbers, money and dates always go from one to another. */
declare const Filter: {
  readonly multiple: "multiple"
}
type Filter = (typeof Filter)[keyof typeof Filter]

/** How a range of numbers compares; `between` takes both ends. */
declare const NumberOp: {
  readonly eq: "eq"
  readonly neq: "neq"
  readonly lt: "lt"
  readonly lte: "lte"
  readonly gt: "gt"
  readonly gte: "gte"
  readonly between: "between"
}
type NumberOp = (typeof NumberOp)[keyof typeof NumberOp]

/** A column the person turns on from the table's columns menu. */
declare const Column: {
  readonly optional: "optional"
}
type Column = (typeof Column)[keyof typeof Column]

/** A value the list leaves out and the record's own read has: an order's lines. */
declare const Loaded: {
  readonly detail: "detail"
}
type Loaded = (typeof Loaded)[keyof typeof Loaded]

/** Money as the backend keeps it: whole minor units (1234 is 12.34 €), or the amount (12.34). */
declare const MoneyUnits: {
  readonly minor: "minor"
  readonly major: "major"
}
type MoneyUnits = (typeof MoneyUnits)[keyof typeof MoneyUnits]

/** What a text is: it picks its control, its check and how it reads. */
declare const TextFormat: {
  readonly plain: "plain"
  readonly multiline: "multiline"
  readonly markdown: "markdown"
  readonly email: "email"
  readonly phone: "phone"
  readonly url: "url"
  readonly password: "password"
}
type TextFormat = (typeof TextFormat)[keyof typeof TextFormat]

/** How a choice reads: a pill with its tone (the default when its values have tones), a badge, or plain text. */
declare const ChoiceLook: {
  readonly status: "status"
  readonly badge: "badge"
  readonly text: "text"
}
type ChoiceLook = (typeof ChoiceLook)[keyof typeof ChoiceLook]

/** What a form picks a choice with: radios for up to three and a select for more, by default. */
declare const ChoiceControl: {
  readonly select: "select"
  readonly radio: "radio"
}
type ChoiceControl = (typeof ChoiceControl)[keyof typeof ChoiceControl]

/** What a form turns a flag with: a switch by default. A `checkbox` filters with one too: checked, only the `true` ones. */
declare const FlagControl: {
  readonly switch: "switch"
  readonly checkbox: "checkbox"
}
type FlagControl = (typeof FlagControl)[keyof typeof FlagControl]

/** How an image reads: a thumbnail by default, or a person's or company's avatar. */
declare const ImageLook: {
  readonly thumbnail: "thumbnail"
  readonly avatar: "avatar"
}
type ImageLook = (typeof ImageLook)[keyof typeof ImageLook]

/** The field beside this one it must equal, and what it says when it doesn't: the catalog's `issues.mismatch` by default. */
type Matches =
  | string
  | {
      readonly field: string
      readonly message: Text
    }

type TextOptions = FieldOptions<string> & {
  format?: TextFormat
  minLength?: number
  maxLength?: number
  /** `false` sends the spaces at its ends too, which a text leaves out and a password never does. */
  trim?: boolean
  /** Typed twice: it must equal the field named, and it's never sent. `matches: "password"`. */
  matches?: Matches
}

type NumberOptions = FieldOptions<number> & {
  min?: number
  max?: number
  integer?: boolean
  /** Its multiples only; the arrows move by it. */
  step?: number
}

type MoneyOptions = FieldOptions<number> & {
  /** Over the app's `money.units`. */
  units?: MoneyUnits
  /** An ISO 4217 code, over the app's `money.currency`. */
  currency?: string
  /**
   * The field with the row's currency: `"currency"`, a line's in its own record, else in the one it's in. Through a
   * relation, `"invoice.currency"`, the related record's.
   */
  currencyField?: string
  min?: number
  max?: number
  /** Its multiples only, in the units it's stored in: 500 for steps of 5 €. */
  step?: number
}

type DateOptions = FieldOptions<string> & {
  min?: string
  max?: string
}

type DatetimeOptions = DateOptions & {
  /** Reads as the time since: "3 hours ago". */
  relative?: boolean
}

type TagsOptions = FieldOptions<readonly string[]> &
  ListLimits & {
    /** The tags offered: a list, or its loader. */
    suggestions?: readonly OptionDef[] | OptionsLoader<string>
  }

type RecurrenceOptions = FieldOptions<Recurrence> & {
  /** The field with the series' first day, and how a retry skips the taken dates. */
  series?: SeriesFieldOptions
}

/** What a choice picks from: a `defineValues`, a list only the app knows, or a loader of the backend's. */
type Choices<V extends string | number> = Values<V & string> | readonly ChoiceOption<V>[] | OptionsLoader<V>

type ChoiceOptions<V extends string | number> = FieldOptions<V> &
  ListLimits & {
    look?: ChoiceLook
    control?: ChoiceControl
    /** Several at once: the record holds a list. */
    multiple?: boolean
    /** The values a form offers; the record and the filter keep them all. */
    offered?: readonly V[]
  }

type FlagOptions = FieldOptions<boolean> & {
  control?: FlagControl
}

type FileOptions<Ref> = FieldOptions<Ref> &
  ListLimits & {
    /** Where its bytes go: the record keeps the reference the upload answers with. */
    upload?: Upload<Ref>
    multiple?: boolean
  }

type ImageOptions<Ref> = FileOptions<Ref> & {
  look?: ImageLook
  /** The field of the same record with the image's text alternative. */
  altField?: string
}

/** Text; `format` says which: an email, several lines, Markdown… */
declare function textField<const O extends TextOptions>(options?: O): Bare<typeof FieldType.text, string, O>

/** A number that isn't money. */
declare function numberField<const O extends NumberOptions>(options?: O): Bare<typeof FieldType.number, number, O>

/** Money, in the units and the currency the app's `money` says. */
declare function moneyField<const O extends MoneyOptions>(options?: O): Bare<typeof FieldType.money, number, O>

/** An ISO date, `2026-12-22`. */
declare function dateField<const O extends DateOptions>(options?: O): Bare<typeof FieldType.date, string, O>

/** An ISO instant, shown in the reader's time zone. */
declare function datetimeField<const O extends DatetimeOptions>(options?: O): Bare<typeof FieldType.datetime, string, O>

/** A time of day, `09:30`. */
declare function timeField<const O extends DateOptions>(options?: O): Bare<typeof FieldType.time, string, O>

/** An ISO 8601 duration, `PT1H30M`. */
declare function durationField<const O extends FieldOptions<string>>(
  options?: O,
): Bare<typeof FieldType.duration, string, O>

/** A colour, `#0a7cff`. */
declare function colorField<const O extends FieldOptions<string>>(options?: O): Bare<typeof FieldType.color, string, O>

/** Free words, a list of them. For several of an enum, `choiceField(values, { multiple: true })`. */
declare function tagsField<const O extends TagsOptions>(options?: O): Bare<typeof FieldType.tags, string[], O>

/** How often something repeats, and until when: `{ frequency: Frequency.weekly, count: 10 }`. */
declare function recurrenceField<const O extends RecurrenceOptions>(
  options?: O,
): Bare<typeof FieldType.recurrence, Recurrence, O>

/** One of a `defineValues`: its labels, tones and order serve the cell, the control and the filter. */
declare function choiceField<V extends string | number = string, const O extends ChoiceOptions<V> = ChoiceOptions<V>>(
  values: Choices<V>,
  options?: O,
): Field<
  typeof FieldType.choice,
  Stored<V, O>,
  Written<V, O>,
  O & {
    readonly values: Choices<V>
  },
  NoUi
>

/** Yes or no. */
declare function flagField<const O extends FlagOptions>(options?: O): Bare<typeof FieldType.flag, boolean, O>

/** A stored file: the record holds its reference, never its bytes. */
declare function fileField<Ref = string, const O extends FileOptions<Ref> = FileOptions<Ref>>(
  options?: O & {
    readonly upload?: Upload<Ref>
  },
): Bare<typeof FieldType.file, Ref, O>

/** A stored image, shown as a thumbnail or an avatar. */
declare function imageField<Ref = string, const O extends ImageOptions<Ref> = ImageOptions<Ref>>(
  options?: O & {
    readonly upload?: Upload<Ref>
  },
): Bare<typeof FieldType.image, Ref, O>

/** What `data` says of itself: read, and in no column, form or input. */
type DataOptions<V> = {
  /** What checks it; without one it's typed and unchecked. */
  readonly schema?: StandardSchema<unknown, V>
  readonly readOnly: true
  readonly column: false
  readonly form: false
}

/**
 * A value the app reads and never shows: a version, a currency, the backend's reasons. `data<Reasons>()` says its type
 * and checks nothing while the app runs: the value is what the backend sent, and the contract and the OpenAPI document
 * say it's unknown. `data(schema)` checks it, with a schema of the app's library. It has no component, so there's one
 * function, exported from here and from the registry's fields.
 */
declare function data<V = unknown>(
  schema?: StandardSchema<unknown, V>,
  _options?: DataTakesNothing,
): Field<
  typeof FieldType.data,
  V,
  never,
  DataOptions<V>,
  {
    cell: undefined
    control: undefined
    "~kit": true
  }
>

/**
 * The paths a definition's fields reach through relations and groups, three deep: `"customer.country.name"`. `Hidden`
 * takes in the `data` fields, which nothing shows and a currency can be read from.
 */
type FieldPath<Fs, Hidden = false, Deep extends 0[] = []> = Deep["length"] extends 4
  ? never
  : {
      [K in Exclude<keyof Fs, ComputedKey<Fs>> & string]: Fs[K] extends {
        readonly type: typeof FieldType.relation
      }
        ? PathThrough<K, Fs[K], Fs, Hidden, Deep>
        : Fs[K] extends {
              readonly type: typeof FieldType.group
              readonly options: {
                readonly fields: infer Children
              }
            }
          ? `${K}.${FieldPath<Children, Hidden, [...Deep, 0]>}`
          : Fs[K] extends {
                readonly type: typeof FieldType.lines
              }
            ? never
            : Fs[K] extends {
                  readonly type: typeof FieldType.data
                }
              ? Hidden extends true
                ? K
                : never
              : K
    }[Exclude<keyof Fs, ComputedKey<Fs>> & string]

type RelationOptions = Omit<FieldOptions<never>, "validate" | "schema" | "display" | "transient" | "computed"> &
  ListLimits & {
    /** The key a create or an edit sends the chosen id under, when it isn't the field's: `"customer_id"`. */
    input?: string
    /** Several records: the field holds a list. */
    multiple?: boolean
    /**
     * The record holds the bare id (`customer_id: 7`) and App SDK reads what `show` names, in batches. Without it the
     * backend sends `{ id, [show] }`.
     */
    load?: boolean
    /**
     * More of the related record in the list, each a column after this one: `["email", "country.name"]`. Each shows as its
     * own resource declares it, and what the row doesn't bring is read in batches.
     */
    columns?: readonly string[]
    /** Creates what's typed when no record matches, from the text or in a form. */
    create?: boolean | CreateMode
    /** What shows when the person can't read the other resource: the id by default. */
    denied?: RelationDenied
  }

/**
 * Another resource's record: the row carries its id and `show` (`customer: { id, name }`), the column links to it, and
 * the form picks it by name and sends its id. The resource comes as a function, so modules load in any order.
 */
declare function relationField<
  R extends AnyResource,
  const Show extends keyof RowIn<R> & string,
  const O extends RelationOptions,
>(
  resource: () => R,
  options: O & {
    readonly show: Show
    readonly columns?: readonly FieldPath<FieldsIn<R>>[]
  },
): Field<
  typeof FieldType.relation,
  HeldRelation<Snapshot<R, Show>, IdIn<R>, O>,
  Nullable<Many<IdIn<R>, O>, O>,
  O & RelationPart<Show, RowIn<R>, R>,
  NoUi
>

/** The app's resources by key, for `relationTo`, registered by declaration merging as the permissions are. */
interface Resources {}

/**
 * `relationField` for the second of two resources that name each other: by its key, with the schema of what the record
 * carries of it, since TypeScript can't infer two resources from each other. With `load`, the record holds its `id`.
 */
declare function relationToField<
  Snap extends {
    readonly id: unknown
  },
  const Show extends Exclude<keyof Snap, "id"> & string,
  const O extends RelationOptions,
>(
  key: ResourceKey,
  carries: StandardSchema<unknown, Snap>,
  options: O & {
    readonly show: Show
    readonly columns?: readonly CarriedPath<Snap>[]
  },
): Field<
  typeof FieldType.relation,
  HeldRelation<Snap, Snap["id"], O>,
  Nullable<Many<Snap["id"], O>, O>,
  O &
    RelationPart<Show, Snap> & {
      readonly carries: StandardSchema<unknown, Snap>
    },
  NoUi
>

/** The record its backend answers, from its fields: `memoryService(recordSchema(fields))`, before the resource exists. */
declare function recordSchema<const Fs extends Fields>(fields: Fs): StandardSchema<unknown, FieldsRow<Fs>>

/**
 * What a create or an edit sends, from its fields: what's required is there, each value within its field's limits, its
 * own `schema` and `validate`. A relation goes under its `input`. An action's input is a create's. A field with a rule
 * in `hidden` is optional: whoever sends the body asks for it while it shows.
 */
declare function bodySchema(fields: Fields, stage: Stage, hidden?: HiddenRules): StandardSchema<unknown, Values>

/**
 * The record, from its fields: each one's value under its key, optional where the backend may leave it out. A relation
 * with `load` adds the record App SDK reads, under the key without its `_id`: `customer_id` and `customer`.
 */
type FieldsRow<Fs> = Flat<
  {
    -readonly [K in keyof Fs as MayBeAbsent<Fs[K]> extends true ? never : RowKey<K, Fs[K]>]: FieldValue<Fs[K]>
  } & {
    -readonly [K in keyof Fs as MayBeAbsent<Fs[K]> extends true ? RowKey<K, Fs[K]> : never]?: FieldValue<Fs[K]>
  } & {
    -readonly [K in keyof Fs as LoadedKey<K, Fs[K], Fs>]?: LoadedRecord<Fs[K]>
  }
>

/**
 * A create's body: what's written in a create, needed where the field says `required`. `H` are the fields a rule can
 * hide, which are only asked for while they show.
 */
type FieldsCreate<Fs, H extends PropertyKey = never, IdKey extends PropertyKey = "id"> = {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.create, IdKey> extends true
      ? IsAsked<K, Fs[K], H> extends true
        ? InputKey<K, Fs[K]>
        : never
      : never
  ]: FieldInput<Fs[K]>
} & {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.create, IdKey> extends true
      ? IsAsked<K, Fs[K], H> extends true
        ? never
        : InputKey<K, Fs[K]>
      : never
  ]?: FieldInput<Fs[K]>
}

/** An edit's body: what's written in an edit, each optional. */
type FieldsUpdate<Fs, IdKey extends PropertyKey = "id"> = {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.update, IdKey> extends true ? InputKey<K, Fs[K]> : never
  ]?: FieldInput<Fs[K]>
}

/** What a form holds while it's typed: a create's values, those only an edit asks, and the fields that are only in the form. */
type FieldsForm<Fs, H extends PropertyKey = never, IdKey extends PropertyKey = "id"> = FieldsCreate<Fs, H, IdKey> & {
  -readonly [K in keyof Fs as IsTransient<Fs[K]> extends true ? K : OnlyUpdated<K, Fs[K], IdKey>]?: FieldInput<Fs[K]>
}

/** What a range of numbers holds: a comparison, or both ends. */
type NumberRange =
  | {
      op: Exclude<NumberOp, typeof NumberOp.between>
      value: number
    }
  | {
      op: typeof NumberOp.between
      min: number
      max: number
    }

/** What a range filter holds. */
type Range<V> = [V] extends [number]
  ? NumberRange
  : {
      from?: V
      to?: V
    }

/** The list's filter: the fields that say `filter`, and the filters that aren't fields. */
type FieldsFilter<Fs, Xs> = {
  -readonly [K in keyof Fs as FilterBy<Fs[K]> extends false ? never : InputKey<K, Fs[K]>]?: FilterValue<Fs[K]>
} & {
  -readonly [K in keyof Xs]?: ApartFilterValue<Xs[K]>
}

/** A resource's fields, and its filters that aren't. */
type Definition = {
  readonly fields: Fields
  readonly filterFields: Fields
  /** By type only: the keys of the fields a rule can hide. */
  readonly "~hidden"?: PropertyKey
  /** By type only: the key of the record's id, `"id"` unless `id: "code"` names another. */
  readonly "~idKey"?: PropertyKey
  /** Carried by type only. */
  readonly names?: DefinitionNames
}

/** A resource's record: `Row<typeof orders>`. */
type Row<R extends Typed> = R["~types"]["row"]

/** The body of a resource's create. */
type CreateInput<
  R extends {
    readonly "~types": {
      readonly create: unknown
    }
  },
> = R["~types"]["create"]

/** The body of a resource's edit. */
type UpdateInput<
  R extends {
    readonly "~types": {
      readonly update: unknown
    }
  },
> = R["~types"]["update"]

/** What a resource's list filters by. */
type ListFilter<
  R extends {
    readonly "~types": {
      readonly filter: unknown
    }
  },
> = R["~types"]["filter"]

/** How a field's column reads in a list, past what its type and its label say. */
type ColumnOptions = {
  /** Off until the person turns it on from the columns menu, as `Column.optional`. */
  optional?: boolean
  width?: string
  align?: Align
  /** Its place in a list's card on a narrow screen; `false` leaves it out there. */
  mobile?: MobileSlot | false
  /** `true` links the value to the row's own page; `false` takes a relation's or the title's link away. */
  link?: boolean
  /** Edited in place, with the form's control. */
  editable?: boolean
  /** What an empty value reads as: "Unassigned". The catalog's "not set" by default. */
  empty?: Text
}

/** How a field filters, when `true` or a `Filter` doesn't say it all. */
type FilterOptions = {
  by?: Filter
  /** The choice that clears it: "All statuses". */
  allLabel?: Text
  /** Choices before the values, for what the backend reads as a word: Me and Unassigned. */
  tokens?: readonly OptionDef[]
  /** What the list opens filtered by. */
  initial?: unknown
}

/** How a field sits in a form. */
type FormOptions = {
  colSpan?: 1 | 2
}

/** What every field function takes. */
type FieldOptions<V> = {
  /** In the app's source language; `translate` words it in another. */
  label?: Text
  description?: Text
  placeholder?: Text
  /** A create must give it, and a form won't save it empty. */
  required?: boolean
  /** Read, never written: shown in the list and the record, left out of the forms and the inputs. */
  readOnly?: boolean
  /** Written only in a create, or only in an edit. */
  only?: Stage
  /** `true` sorts by it on the server; a string is the server's name for that sort (`"created"`). */
  sortable?: boolean | string
  /** `true` filters by its value, a number, money or a date from one to another; `Filter.multiple` by several. */
  filter?: boolean | Filter | FilterOptions
  /** `false` leaves it out of the list, not of the record or the forms; `Column.optional` starts it off. */
  column?: boolean | Column | ColumnOptions
  /** `false` leaves it out of the forms. */
  form?: boolean | FormOptions
  /** The value can be `null`: an unassigned owner. */
  nullable?: boolean
  /** `Loaded.detail`: the list's rows lack it and the record's own read has it. */
  loaded?: Loaded
  /**
   * Who sees it, in the list, the record, the forms, the files and what an agent reads: `({ has }) => has(…) || Hidden`.
   * Someone who sees it and can't change it is the definition's `locked`, or `readOnly: true`.
   */
  can?: FieldCan
  /** A rule over the value alone. One that reads the row or other fields is the definition's `check`. */
  validate?: (value: V) => Text | false | undefined
  /** A check of the app's schema library, for what no option says: `z.string().check(z.regex(…))`. */
  schema?: StandardSchema<unknown, V>
  /**
   * The text shown in place of the value: `(name) => name || "—"`. The row comes second, with the fields of it that
   * you say: `(name, row: { email: string }) => name || row.email`. The definition checks the row has them.
   */
  display?: (value: V, row: never) => Text
  /** Only in the form, checked and never sent. It's in no record and no body. */
  transient?: boolean
  /**
   * Worked out from the loaded row by the definition's `computed`, under the same key: a column where it's written,
   * exported, in no form and no body. `sortable: true` sorts the loaded page; a string, the server.
   */
  computed?: true
}

/**
 * The `ui` of a field straight from `@eskais/app-sdk`, which has logic and no component. It names the fix, so a table
 * or a form given one says it in the compiler's message.
 */
type NoUi = {
  readonly cell: unknown
  readonly control: unknown
  readonly "~kit": "Import the field from @/components/ui/fields: it brings its cell, control and filter"
}

/** A field's components, as the registry gives them. App SDK only carries them: their types are the registry's. */
type FieldUi = {
  readonly cell: unknown
  readonly control: unknown
  readonly filter?: unknown
  readonly "~kit": true
}

/**
 * One field, declared once: its value `V` in the record, its value `In` in a create or an edit, its options `O`, kept
 * literally so the list, the forms and the filter are typed from them, and its components `U`.
 */
type Field<K extends FieldType = FieldType, V = unknown, In = V, O = unknown, U = FieldUi | NoUi> = {
  readonly type: K
  readonly options: O
  readonly ui: U
  /** Carried by type only. */
  readonly "~types": {
    readonly value: V
    readonly input: In
  }
}

/** Any field, with components or without. */
type AnyField = Field<FieldType, unknown, unknown, FieldSaid, unknown>

/** A field with its components: what a table, a record, a form and a filter bar take. */
type ShownField = Field<FieldType, unknown, unknown, FieldSaid, FieldUi>

/** Fields by their key in the record. */
type Fields = Readonly<Record<string, AnyField>>

/** Fields that all have their components. */
type ShownFields = Readonly<Record<string, ShownField>>

/** A field's value in the record. */
type FieldValue<F> = F extends {
  readonly "~types": {
    readonly value: infer V
  }
}
  ? V
  : never

/** A field's value in a create or an edit; `never` for one that is only read. */
type FieldInput<F> = F extends {
  readonly "~types": {
    readonly input: infer In
  }
}
  ? In
  : never

/**
 * A field function with its components, in one module per type:
 * `export const money = withUi(moneyField, { cell: MoneyCell, control: MoneyControl, filter: MoneyFilter })`.
 *
 * Over one that has them, it changes only those it names: `withUi(money, { cell: Margin })` keeps the control and the
 * filter of the registry's `money`.
 */
declare function withUi<A extends unknown[], K extends FieldType, V, In, O, const Ui extends Components>(
  field: (...args: A) => Field<K, V, In, O, NoUi>,
  ui: Ui & NoOtherPart<Ui>,
): (...args: A) => Field<
  K,
  V,
  In,
  O,
  Ui & {
    readonly "~kit": true
  }
>
declare function withUi<
  A extends unknown[],
  K extends FieldType,
  V,
  In,
  O,
  U extends FieldUi,
  const Ui extends Partial<Components>,
>(
  field: (...args: A) => Field<K, V, In, O, U>,
  ui: Ui & NoOtherPart<Ui>,
): (...args: A) => Field<
  K,
  V,
  In,
  O,
  Omit<U, keyof Ui> &
    Ui & {
      readonly "~kit": true
    }
>
```

<!-- /reference -->

<!-- reference . resource -->

```ts
/** What `shownValues` and `storedValues` read of a field or a column: its key, its money and its children's. */
type AmountField = Amount & {
  readonly key: string
  readonly fields?: readonly AmountField[] | undefined
}

/** An amount in minor units found in a record: where it is, the stored value and the currency it's in. */
type FoundAmount = {
  readonly path: readonly PropertyKey[]
  readonly value: unknown
  readonly currency: string | undefined
  /** Where its currency should be, for one nothing says it of. */
  readonly missing?: string
}

type AmountsSchemaOptions = {
  /** The saved record under the values, for a currency they leave out. */
  record?: unknown
  /** For lines checked apart from it: the record they're in. */
  parent?: unknown
  /** What an edit leaves as it was: an amount equal to its saved one passes in an unknown currency too. */
  saved?: unknown
  /** The label of the field that should say a currency, by its path. */
  labelOf?: ((path: string) => string | undefined) | undefined
  locale?: Locale | undefined
}

/** Per verb: `true`, off, off with a reason, or `Hidden`; a function gets the row for a verb about one. */
type ResourceCan<T> = {
  readonly [V in ResourceAction]?:
    | Exclude<CanAnswer, undefined>
    | ((
        context: CanContext & {
          readonly row: T | undefined
        },
      ) => CanAnswer)
}

/** What works out the `computed` fields, each under its key, from the loaded row. */
type ComputedValues<T, Fs> = {
  readonly [K in keyof Fs]?: K extends ComputedKey<Fs>
    ? (row: T) => FieldValue<Fs[K]>
    : "Say `computed: true` in this field: its value comes from the row"
}

/** The rules that read several fields, or the record being edited (`undefined` in a create); each answer by its field. */
type FormCheck<T, Values> = (
  values: Values,
  context: {
    readonly row: T | undefined
  },
) =>
  | {
      readonly [K in keyof Values]?: Text | undefined
    }
  | undefined

/** What a form's rule about one field is asked with: `locked: { fee: (_values, { has }) => !has(…) }`. */
type FormContext<T> = CanContext & {
  readonly row: T | undefined
  readonly session: Session | undefined
}

/** The sentences a resource's screens say, over the catalog's; each gets the record. */
type ResourceSentences<T> = {
  created?: (row: T) => Text
  saved?: (row: T) => Text
  /** "{title} deleted" by default. */
  removed?: (row: T) => Text
  /** A conflict's: this, else the backend's own, else the catalog's. */
  conflict?: (row: T, current: T | undefined) => Text
}

/** Fields under one legend, in the forms and the record: its `id` names it in the catalog. */
type FieldsGroup<Fs, Id extends string = string> = {
  id: Id
  label?: Text
  description?: Text
  fields: readonly (keyof Fs & string)[]
}

/** What `defineResource` takes after its key. */
type DefineOptions<
  Fs extends Fields,
  Xs extends Fields,
  T,
  Id,
  F,
  Key extends string,
  Service,
  S,
  A,
  H extends PropertyKey = never,
  IdKey extends PropertyKey = "id",
  Group extends string = string,
  Tab extends string = string,
  Section extends string = string,
  Related extends string = string,
  Stat extends Path<S> = Path<S>,
> = OptionsWhateverTheFields<T, Id, F, Key> &
  ResourceNames & {
    /** Each declared once, in the order the list, the forms and the record show them. */
    fields: Fs
    /** What each field that says `computed: true` shows of the loaded row: `{ balance: (row) => row.total - row.paid }`. */
    computed?: ComputedValues<T, Fs>
    /** Filters that aren't fields: "In stock only", a customer's id. Each is a field function too. */
    filters?: Xs
    /** Reads and writes the records the fields say: one written here takes its parameters from them. */
    service:
      | NoInfer<ResourceService<OnceKnown<Fs, T>, Id, F, FieldsCreate<Fs, H, IdKey>, FieldsUpdate<Fs, IdKey>>>
      | Service
    /** The record's name in lists, links and notices. */
    title: (row: T) => string
    /** The record page's heading when it isn't the title: "Order SO-10240". */
    heading?: (row: T) => Text
    /** Per verb; all allowed by default, as far as the service writes. */
    can?: ResourceCan<T>
    /** Any field the server sorts by, also one whose column offers no sort: only `sortable` adds that. */
    defaultSort?: readonly {
      readonly field: SortKey<Fs> & string
      readonly direction: SortDirection
    }[]
    check?: FormCheck<T, FieldsForm<Fs, H>>
    /** Leaves a field out of the form as its values change: `{ paid_on: (values) => values.status !== "paid" }`. */
    hidden?: {
      readonly [K in keyof Fs]?: (values: Partial<FieldsForm<Fs>>, context: FormContext<T>) => boolean
    } & HidesNothing<Fs, H>
    /** Shows a field in the form without letting it change. */
    locked?: {
      readonly [K in keyof Fs]?: (values: Partial<FieldsForm<Fs>>, context: FormContext<T>) => boolean
    }
    groups?: readonly FieldsGroup<Fs, Group>[]
    /** What its record page adds after the fields and beside them: tabs, sections. */
    detail?: DetailOptions<T, Tab, Section>
    messages?: ResourceSentences<T>
    /** What a new record's form opens with. */
    defaults?: Partial<FieldsForm<Fs>>
    /** The form's submit buttons: "Create {one}" and "Save changes" by default. */
    submit?: {
      readonly create?: Text
      readonly update?: Text
    }
    idempotency?: {
      readonly create?: Idempotency
      readonly update?: Idempotency
      readonly remove?: Idempotency
    }
    /** How the list's changes reach the browser's history: `ListHistory.push` by default, so Back undoes one. */
    history?: ListHistory
    /** Other resources whose records point at this one, listed on its record page or edited in its form: `hasMany`. */
    related?: {
      readonly [K in Related]: HasMany
    }
    summary?: ResourceSummaryOptions<S, Stat>
    /** What its record page, row menus, palette and agents offer; a function when they name the resource in turn. */
    actions?: A
  }

/** What `defineResource` gives: a resource of the record, the bodies and the filter its fields say. */
type DefinedResource<
  Key extends string,
  Fs extends Fields,
  Xs extends Fields,
  T,
  Service = unknown,
  S = undefined,
  A = undefined,
  H extends PropertyKey = never,
  IdKey extends PropertyKey = never,
  Made = never,
  Names extends DefinitionNames = DefinitionNames,
> = Resource<
  T,
  FieldsId<Fs, IdKey, Made>,
  FieldsFilter<Fs, Xs>,
  Key,
  {
    fields: Fs
    filterFields: Xs
    "~hidden": H
    "~idKey": IdKeyOf<IdKey>
    names: Names
  }
> &
  ResourceInputs<BodiesOf<Fs, H, IdKeyOf<IdKey>>["create"], BodiesOf<Fs, H, IdKeyOf<IdKey>>["update"]> &
  ResourceSummarized<S> &
  ResourceListed<A> &
  ResourceServed<
    ServiceGiven<Service, T, FieldsId<Fs, IdKey, Made>, Fs, Xs, BodiesOf<Fs, H, IdKeyOf<IdKey>>>,
    T,
    FieldsId<Fs, IdKey, Made>,
    FieldsFilter<Fs, Xs>,
    Key
  > & {
    /** By type only: the key a relation to it holds its id under. */
    readonly "~idField"?: [Made] extends [never] ? IdKeyOf<IdKey> : never
    /** What checks a record: its fields' own, or the one the app gave. */
    readonly schema: StandardSchema<unknown, T>
  }

/**
 * A resource from its fields, each declared once: the record, the create and edit bodies, the filter, the sorts and
 * the catalog's shape are inferred from them.
 *
 * `defineResource<Customer>()("customers", { … })` describes a type the app already has: a field whose value isn't
 * `Customer`'s fails, and the keys without a field stay in the row, typed and shown nowhere.
 */
declare function defineResource<
  const Key extends string,
  const Fs extends Fields,
  const Xs extends Fields = NoFields,
  Service extends object = never,
  S = undefined,
  A = undefined,
  const H extends PropertyKey = never,
  const IdKey extends keyof Fs & string = never,
  Made extends string | number = never,
  Group extends string = never,
  Tab extends string = never,
  Section extends string = never,
  Related extends string = never,
  Stat extends Path<S> = never,
>(
  key: Key,
  options: DefineOptions<
    Fs,
    Xs,
    FieldsRow<Fs>,
    FieldsId<Fs, IdKey, Made>,
    FieldsFilter<Fs, Xs>,
    Key,
    Service,
    S,
    A,
    H,
    IdKeyOf<IdKey>,
    Group,
    Tab,
    Section,
    Related,
    Stat
  > &
    Hiding<H> &
    IdOption<FieldsRow<Fs>, IdKey, Made> &
    NeedsId<Fs> &
    NeedsComputed<Fs> &
    NeedsMatch<Fs> &
    NeedsCurrency<Fs, Xs> &
    NeedsRow<Fs, FieldsRow<Fs>> &
    ServesFields<Service, FieldsRow<Fs>>,
): DefinedResource<
  Key,
  Fs,
  Xs,
  FieldsRow<Fs>,
  Service,
  S,
  A,
  H,
  IdKey,
  Made,
  NamesGiven<Group, Tab, Section, Related, Stat>
>
declare function defineResource<T>(): DefineOverKnownRecord<T>

type FormSchemaOptions = {
  /** The form's fields, when it changes the resource's own. */
  fields?:
    | readonly (AmountField &
        AskedField & {
          readonly relation?: ResolvedRelation
        })[]
    | undefined
  /** Who fills it, for the rules that hide a field. */
  session?: Session | undefined
} & Omit<AmountsSchemaOptions, "locale">

type ListAllOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** The most rows it reads; past it, `truncated` is true. Default `listAllLimit`. */
  limit?: number | undefined
  /** Default the service's `maxPageSize`, else 100. */
  pageSize?: number
  /** The columns shown, as `listWith` takes them: each row brings the related records they read. */
  paths?: readonly string[]
}

type ListAll<T> = {
  rows: T[]
  truncated: boolean
}

type BelongsTo = {
  readonly kind: typeof RelationKind.belongsTo
  readonly target: () => AnyResource
  /** The record's field with the related id. */
  readonly key: string
  /** When the session can't read the related resource; by default the id shows. */
  readonly denied?: RelationDenied
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  readonly from?: string
  /** The field of the related record that names it; its resource's title by default. */
  readonly show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  readonly carried?: true
}

type HasMany = {
  readonly kind: typeof RelationKind.hasMany
  readonly target: () => AnyResource
  /** The related records' field with this record's id. */
  readonly foreignKey: string
  /**
   * On the record page: `RowsMode.tab` (default) a tab with its own table and path, `RowsMode.section` its table under
   * the record's values, always in view, and `RowsMode.list` there as a read-only list, for a short log.
   * `RowsMode.inline`: rows edited in the form.
   */
  readonly mode?: RowsMode
  /** Default the related resource's label. */
  readonly label?: Text
  /**
   * For `RowsMode.inline`: the fields each row is edited with, as `lines` takes them, over its resource's own:
   * `{ title: tickets.fields.title, note: text() }`.
   */
  readonly fields?: Fields
  /** Leaves a field out of a row as its values change. */
  readonly hidden?: FieldSaid["hidden"]
  /** Shows a field of a row without letting it change. */
  readonly locked?: FieldSaid["locked"]
}

type ManyToMany = {
  readonly kind: typeof RelationKind.manyToMany
  readonly target: () => AnyResource
  /** The record's field with the related ids. */
  readonly key: string
  readonly denied?: RelationDenied
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  readonly from?: string
  /** The field of the related record that names it; its resource's title by default. */
  readonly show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  readonly carried?: true
}

/** The lines or the group a record holds: read with it, never apart. */
type Embeds = {
  readonly kind: typeof RelationKind.embeds
  /** A list schema stores a list. */
  readonly schema: StandardSchema
}

type Relation = BelongsTo | HasMany | ManyToMany | Embeds

type Relations = Readonly<Record<string, Relation>>

/**
 * The records that point back at this one, by their `foreignKey`. Name the target by its key (`hasMany("orders", …)`)
 * when two resources point at each other: TypeScript can't infer both.
 */
declare function hasMany<const Fs extends Fields = Fields>(
  target: (() => AnyResource) | string,
  options: Omit<HasMany, "kind" | "target" | "fields" | "hidden" | "locked"> & {
    readonly fields?: Fs
  } & ChildRules<Fs>,
): HasMany

type RelationContext = CallContext & {
  /** A record already at hand is never fetched again. */
  known?: (resource: AnyResource, id: string) => unknown
  /** Called with every record fetched. */
  seed?: (resource: AnyResource, record: unknown) => void
  /** Called once per resource read one id at a time, for lack of `getMany`. */
  warn?: (message: string) => void
  /** A refused resource is never fetched. */
  canRead?: (resource: AnyResource) => boolean
  /** A refused record is left out, as if it were missing. */
  canReadRow?: (resource: AnyResource, record: unknown) => boolean
  /** On a server, the service that answers there rather than its HTTP client. */
  serviceOf?: (resource: AnyResource) => AnyResource["service"]
}

type ChildChanges = {
  create: Record<string, unknown>[]
  update: Record<string, unknown>[]
  remove: unknown[]
}

/**
 * What a resource's service can do, carried by type: `ListableResource` and `EditableResource` read it, so a block
 * that lists or writes doesn't compile over a resource whose service can't (`readOnlyService`, one without `list`). A
 * service with every write keeps them callable on `resource.service`; with some, check the resource first.
 */
type ResourceServed<Service, Row, Id, F, Key extends string = string> = {
  readonly "~lists"?: Service extends {
    readonly unlisted: true
  }
    ? false
    : true
  readonly "~writes"?: Service extends {
    capabilities: unknown
    create?: undefined
    update?: undefined
    remove?: undefined
  }
    ? false
    : true
} & (Service extends Required<Pick<AnyService, ServiceWrite>>
  ? {
      readonly service: Required<Pick<ResourceService<Row, Id, F>, ServiceWrite>>
      in(locale: Locale | undefined): Resource<Row, Id, F, Key> & ResourceServed<Service, Row, Id, F, Key>
    }
  : unknown)

/** A resource whose service lists: `ResourceTable`, `ResourceList`, `ResourceBoard` take one. */
type ListableResource<T, Id = string, F = Record<string, unknown>> = Resource<T, Id, F> & {
  readonly "~lists"?: true
}

/** A resource whose service creates, updates and removes: `ResourceForm` and `ResourceImport` take one. */
type EditableResource<T, Id = string, F = Record<string, unknown>> = Resource<T, Id, F> & {
  readonly "~writes"?: true
}

/** A resource's own words around its form; the catalog's `resources.<key>.submit` and `.success` otherwise. */
type ResourceFormTexts = {
  /** The submit button, by stage: "Create project", "Save changes". */
  submit?: Partial<Readonly<Record<FormStage, Text>>>
  /** The sentence after a save, by stage, with `{title}` and the record's plain fields: "Invite sent to {email}". */
  success?: Partial<Readonly<Record<FormStage, Text>>>
}

/** What words a conflict: the `DataLayer`'s errors, language and catalog. */
type ConflictWords = {
  errors: Pick<Errors, "text" | "classify">
  locale: Locale
  labels: {
    errors: Readonly<Record<ErrorReason, string>>
  }
}

/**
 * A conflict's sentence, from the most specific: the resource's `messages.conflict`, the app's words for the error or the
 * backend's (`serverMessage`), then `fallback`, the catalog's "Someone saved a newer version…" by default.
 */
declare function conflictText<T, Id, F>(
  resource: Resource<T, Id, F>,
  conflict: EditConflict<T>,
  { errors, locale, labels }: ConflictWords,
  fallback?: string,
): string

type ResolvedColumn<T> = Amount & {
  key: string
  label: string
  kind: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  empty?: string
  cell?: (row: T) => unknown
  sortField?: string
  hidden: boolean
  width?: string
  align?: Align
  mobile?: MobileSlot | false
  options?: readonly Option[]
  field?: FieldKind
  relation?: ResolvedRelation
  /** `name` in `customer.name`. */
  relationPath?: string
  /** The relation a path ends at: what the column shows names its record, by the related resource's own `can`. */
  named?: ResolvedRelation
  /** What it reads of the row past its own value: a currency through a relation, `invoice.currency`. */
  reads?: readonly string[]
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  link?: boolean
  editable?: boolean
  /** On the state's column: the field with the instant the record entered it. */
  since?: string
  /** A computed column's value. */
  value?: (row: T) => unknown
  /** Whether a computed column sorts the loaded page, which the server can't sort by it. */
  sortsLoaded?: boolean
  /** Its cell and filter, from the field it was declared with. */
  ui?: FieldUi
  /** The text in place of the value, worded; `undefined` for a total, which has no row, where it reads one. */
  display?: (value: unknown, row: T | undefined) => string | undefined
  /** For lines and a group: each child, as the cell of its own field shows it. */
  columns?: readonly ResolvedColumn<Record<string, unknown>>[]
}

/** `currencyOf(field, values, record)` reads its currency, and `shownField` its limits as people see them. */
type ResolvedField<T> = Amount & {
  /** What a body sends it under. */
  key: string
  /** The field's own key, when `key` is its `input`: `customer` for `customer_id`. */
  field?: string
  label: string
  kind: FieldKind
  description?: string
  placeholder?: string
  required: boolean
  /** A list a create sends even when it holds nothing; `required` is one that may not be empty. */
  asked?: boolean
  resource?: () => AnyResource
  create?: boolean | CreateMode
  multiple: boolean
  options?: readonly Option[] | OptionsLoader
  /** Without `context`, the field's own function is asked with no session. */
  readOnly: (row: T | undefined, context?: ResourceFieldContext<T>) => boolean
  hidden: (values: Partial<T>, context?: ResourceFieldContext<T>) => boolean
  /** Whether a rule says when it shows: then `required` is while it does, and what's hidden isn't sent. */
  ruled?: boolean
  /** For a text, whether it's sent without the spaces at its ends. */
  trim?: boolean
  colSpan: 1 | 2
  min?: number
  max?: number
  /** The schema's, for a number: `numberStep(field)` says how far the arrows move. */
  multipleOf?: number
  valueType?: JsonType
  /** An array's item type: a multiple choice over numbers gives back numbers. */
  itemType?: JsonType
  relation?: ResolvedRelation
  /** What its amounts read of the record through a relation: `invoice.currency`. */
  reads?: readonly string[]
  /** For `FieldKind.rows` and `FieldKind.object`. */
  fields?: readonly ResolvedField<Record<string, unknown>>[]
  group?: string
  groupDescription?: string
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  upload?: Upload<unknown>
  altField?: string
  total?: LinesTotal
  layout?: LinesLayout
  transient?: boolean
  validate?: FieldCheck
  series?: SeriesFieldOptions
  /** Its control, from the field it was declared with. */
  ui?: FieldUi
}

type ResolvedFilter = Amount & {
  key: string
  label: string
  kind: FilterKind
  /** Several values at once. */
  multiple?: boolean
  options?: readonly Option[]
  tokens?: readonly Option[]
  allLabel?: string
  resource?: () => AnyResource
  relation?: ResolvedRelation
  default?: unknown
  /** Whether the person sees it. */
  can?: ((context: CanContext) => boolean) | undefined
  /** Its filter control, from the field it was declared with. */
  ui?: FieldUi
}

type ScreenComponent<Props> = (props: Props) => unknown

type RoutedScreen<Props> =
  | string
  | ScreenComponent<Props>
  | {
      segment?: string
      screen?: ScreenComponent<Props>
    }

/** What a component in place of a resource's list or create page gets. */
type ListScreenProps<T, Id = string, F = Record<string, unknown>> = {
  /** In the app's language, and bound to the parent record in the path for a resource with a `scope`. */
  resource: Resource<T, Id, F>
}

/** What a component in place of a resource's record or edit page gets: the record, read and permitted. */
type RecordScreenProps<T, Id = string, F = Record<string, unknown>> = ListScreenProps<T, Id, F> & {
  id: Id
  row: T
}

/** `create` and `edit` take a path segment (`"nuevo"`), a component that replaces the screen, or both. */
type ResourceRoutes<T, Id = string, F = Record<string, unknown>> = {
  base?: string
  list?: ScreenComponent<ListScreenProps<T, Id, F>>
  create?: RoutedScreen<ListScreenProps<T, Id, F>>
  detail?: ScreenComponent<RecordScreenProps<T, Id, F>>
  edit?: RoutedScreen<RecordScreenProps<T, Id, F>>
}

/**
 * Components in place of a resource's screens. The app keeps the rest: the session's permission, the title and the
 * breadcrumb, and, for a record, its loading, missing and forbidden states.
 */
type ResourceScreens<T, Id = string, F = Record<string, unknown>> = {
  list?: ScreenComponent<ListScreenProps<T, Id, F>>
  create?: ScreenComponent<ListScreenProps<T, Id, F>>
  detail?: ScreenComponent<RecordScreenProps<T, Id, F>>
  edit?: ScreenComponent<RecordScreenProps<T, Id, F>>
}

/**
 * What a list's answer says beside its rows, over every row that matches: slots in use, a total, a count per status.
 * It is read, cached and refreshed with its page.
 */
type ResourceSummaryOptions<S, Stat extends Path<S> = Path<S>> = {
  /** Checks and types it; an answer that doesn't match keeps its rows and has no summary. */
  schema: StandardSchema<unknown, S>
  /** The sentence above the list, with the summary's plain fields: "{inUse} of {slots} slots in use". Default `resources.<key>.summary`. */
  line?: Text
  /**
   * The figures above the list, in their order, each as its field shows it: `{ owed: money({ label: "To collect" }) }`.
   * A catalog words them under `resources.<key>.fields.summary.<key>`.
   */
  stats?: {
    readonly [K in Stat]?: AnyField
  }
  /** The figure under a column, in the column's own format: `{ total: "amount" }` puts `amount` under `total`. */
  totals?: Readonly<Record<string, Path<S>>>
}

/** The summary a resource's list reads, carried by type only: `useResourceList` and `useResourceFeed` read it. */
type ResourceSummarized<S> = {
  readonly "~summary"?: S
}

type SummaryRecord = Readonly<Record<string, unknown>>

type ResolvedSummary = {
  /** Its amounts in minor units as people see them, for the sentence and for agents: 1234 is 12.34. */
  shown(summary: SummaryRecord): SummaryRecord
  line(summary: SummaryRecord): string | undefined
  stats: readonly ResolvedColumn<SummaryRecord>[]
  /** The summary's field by the column it goes under. */
  totals: Readonly<Record<string, string>>
}

/** Three levels deep: `"customer.country.name"`. */
type Path<T, Depth extends unknown[] = []> = Depth["length"] extends 3
  ? never
  : T extends Primitive | readonly unknown[]
    ? never
    : {
        [Key in keyof T & string]:
          | Key
          | (NonNullable<T[Key]> extends Primitive | readonly unknown[]
              ? never
              : `${Key}.${Path<NonNullable<T[Key]>, [...Depth, unknown]>}`)
      }[keyof T & string]

type AnyResource = Resource<any, any, any>

/** The row a resource holds, its relations included: `ScreenProps<RowOf<typeof orders>>`. */
type RowOf<R> = R extends Resource<infer T, any, any, any> ? T : never

type ToneName = string

type Option = {
  value: string
  label: string
}

type OptionDef = {
  value: string
  label: Text
}

/** Reads the choices from the backend: the values as the record keeps them, numbers too. */
type OptionsLoader<V extends string | number = string | number> = (context: CallContext) => Promise<
  readonly {
    value: V
    label: string
  }[]
>

type ColumnDef<T, Key extends string = Path<T> | (string & {})> = MoneyDef<T> & {
  /** Through relations too (`"customer.country.name"`); `defineResource` checks it. */
  key: Key
  /** Default `resources.<key>.fields.<column>` in the locale, the schema's title, the shared `fields.<column>`, or the key. */
  label?: Text
  as?: ColumnKind
  tones?: Partial<Record<string, ToneName>>
  /** Shown when the value, the relation or `cell`'s answer is empty: "Unassigned". Default the "not set" label. */
  empty?: Text
  /** What shows in place of the value: an element, text, or a message (`msg("…")`) worded in the app's language. */
  cell?: (row: T) => unknown
  /**
   * A value computed from the loaded row, its `belongsTo` snapshots included, under a key of its own: it shows, exports
   * and sorts on the loaded page; the server never sees it, so OpenAPI offers no parameter for it.
   */
  value?: (row: T) => unknown
  /** `true` sorts by the key on the server; a string names the server's sort field. */
  sortable?: boolean | string
  hidden?: boolean
  width?: string
  align?: Align
  /** `false` leaves it out of `ResourceList` and narrow screens. */
  mobile?: MobileSlot | false
  /** Whether the person sees the column: `({ has }) => has(Permission.ordersMargin) || Hidden`. Everyone by default. */
  can?: FieldCan | undefined
  /**
   * `true`: the value links to the row's own page (`paths.record`), followed on press, named by the value. `false`: no
   * link, for a relation that shows its record without going to it, or a title that isn't the way in. By default a
   * `belongsTo` links to its record and the title's column to the row's page.
   */
  link?: boolean
  /**
   * A table edits the cell in place with the editor of the form's field of the same key (for a relation, its id's
   * field), through the resource's update op: text, textarea, email, number, currency, select, radio, date and
   * `belongsTo` fields. The field's own `readOnly` and the session's `update` still apply.
   */
  editable?: boolean
}

/** A field of one form, over the resource's own: what this form calls it. */
type FieldDef = {
  key: string
  label?: Text
  description?: Text
  placeholder?: Text
}

/** What a resource field's `hidden` and `readOnly` are asked besides the form's values or the record. */
type ResourceFieldContext<T> = {
  /** The record the form edits; `undefined` in a create. */
  row: T | undefined
  /** The form's values as they are now. */
  values: Partial<T>
  session: Session | undefined
  /** For a line's or a group's field: the form's values it's in, over the saved record. */
  record?: Readonly<Record<string, unknown>>
}

type ResourceShortcuts = {
  list?: Shortcut
  create?: Shortcut
}

/** A resource listed under a parent record: `{ parent: projects, key: "projectId" }`. */
type ResourceScope = {
  /** A function when the two modules import each other. */
  parent: AnyResource | (() => AnyResource)
  /** The row's field that holds the parent's id, and the filter the service reads it from. */
  key: string
}

type ResolvedScope = {
  parent(): AnyResource
  key: string
}

/** The parent record a resource from `at(id)` is bound to. */
type ResourceParent = {
  resource: AnyResource
  key: string
  id: unknown
}

/** Before the `hasMany` tabs, on its own path: `/customers/7/<id>`. */
type DetailTabDef<T, Id extends string = string> = {
  id: Id
  /** Default `resources.<key>.tabs.<id>` in the locale, or the id. */
  label?: Text
  content: (row: T) => unknown
}

type DetailSectionDef<T, Id extends string = string> = {
  id: Id
  /** Default `resources.<key>.sections.<id>` in the locale. */
  title?: Text
} & (
  | {
      fields: readonly string[]
      content?: undefined
    }
  | {
      content: (row: T) => unknown
      fields?: undefined
    }
)

/** Added to the default record page, without replacing it. */
type DetailOptions<T, Tab extends string = string, Section extends string = string> = {
  tabs?: readonly DetailTabDef<T, Tab>[]
  /** After the record's fields. */
  sections?: readonly DetailSectionDef<T, Section>[]
  aside?: (row: T) => unknown
  /**
   * The record's page is its edit form, with its actions, delete, history and tabs around it, for a session that may
   * update it; one that can't sees its values. Default false: the values, and an Edit button.
   */
  editable?: boolean
}

type ResolvedDetail<T> = {
  tabs: readonly DetailTab<T>[]
  sections: readonly DetailSection<T>[]
  aside?: (row: T) => unknown
  editable: boolean
}

type ResourceAudit<T, Id = unknown> = {
  createdAt?: keyof T & string
  createdBy?: keyof T & string
  updatedAt?: keyof T & string
  updatedBy?: keyof T & string
  /**
   * Where a record's revisions come from (`restHistory(…)` or your own `list`); the backend records them. The record
   * page gets a History tab and rows a "View history" action, for a session `check(ResourceAction.history)` allows.
   */
  history?: HistorySource<T, Id>
}

/** For every screen of the resource; a list may override it. */
type RefreshPolicy = {
  /** Default false. */
  onFocus?: boolean
  /** Default true. */
  onReconnect?: boolean
  /** In ms, while the page is visible. Default false. */
  interval?: number | false
  /** In ms. Default the resource's `staleTime`. */
  staleTime?: number
  /** `NewRows.hold` (default) keeps unseen rows behind an "N new rows" banner; changed rows update either way. */
  newRows?: NewRows
  /**
   * Counts the new rows with a request of its own, like a `/tickets/new-count?since=` endpoint, while the list itself
   * doesn't reload: the notice shows its count, and pressing it reads the list again.
   */
  newRowsCount?: NewRowsCount
}

/** What a `NewRowsCount` reads with. */
type NewRowsCountContext = CountContext & {
  /** When this browser last read the rows the list shows. */
  since: Date
  /** The list's filter: its scope, the view's and its own. */
  filter: unknown
}

/** A count of the rows newer than the list's, from its own request. */
type NewRowsCount = {
  /** Names the count in the cache. */
  key: string
  count(context: NewRowsCountContext): Promise<number>
  /**
   * In ms, while the page is visible: the policy's `interval`, else 30 000. A rate-limited answer (429) keeps the last
   * count and waits as long as its `Retry-After`.
   */
  interval?: number
  /** The notice's text: a message gets `{count}`. The catalog's `newRows` by default. */
  label?: Text
}

type ResolvedRefresh = {
  readonly onFocus: boolean
  readonly onReconnect: boolean
  readonly interval: number | false
  readonly staleTime: number
  readonly newRows: NewRows
  readonly newRowsCount?: NewRowsCount | undefined
}

type ResourceOptions<T, Id, F, Key extends string = string> = {
  /** Stable: the cache key, the agents' tool names, saved views' URLs and the locale's `resources.<key>`. */
  key: Key
  service: ResourceService<T, Id, F>
  schema?: StandardSchema<unknown, T>
  createSchema?: StandardSchema
  updateSchema?: StandardSchema
  label: {
    readonly one: Text
    readonly other: Text
  }
  icon?: RegisteredIcon
  /** The field that names each record, `"id"` by default, or a function for an id made of several. */
  id?: string | ((row: T) => Id)
  title: (row: T) => string
  /** Its page's heading, when it isn't the title: "Order SO-10240". Lists and links keep the title. */
  heading?: (row: T) => Text
  description?: (row: T) => string
  columns: readonly KnownColumn[]
  searchable?: boolean
  defaultSort?: readonly SortSpec[]
  /**
   * Whether the person may use a verb (`list`, `create`, `update`, `remove`…), on the row for a verb about one:
   * `({ verb, has }) => verb === ResourceAction.list || has(Permission.ordersWrite)`. It answers as an action's `can`:
   * `Hidden` leaves the verb's buttons, menu items, pages and agent tools out.
   */
  can?: (context: ResourceCanContext<T>) => CanAnswer
  /** The state's column reads "Paid for 3 days". */
  states?: ResourceStates<T>
  actions?: readonly unknown[] | (() => readonly unknown[])
  routes?: ResourceRoutes<T, Id, F>
  detail?: DetailOptions<T>
  /** In ms. Default 30 000. */
  staleTime?: number
  /** None by default. `Idempotency.key` sends one `idempotencyKey` per submit, the same on each retry. */
  idempotency?: Partial<Readonly<Record<ResourceAction, Idempotency>>>
  refresh?: RefreshPolicy
  /**
   * Updates and deletes send `version(row)`; a newer server record fails them with an `EditConflict`. Default the
   * service's `versionOf`.
   */
  concurrency?: ConcurrencyOptions<T>
  /** Default the service's `capabilities.restore`. */
  softDelete?: boolean
  audit?: ResourceAudit<T, Id>
  /** The most rows a browser export reads. Default 10 000. */
  exportLimit?: number
  shortcuts?: ResourceShortcuts
  /** Default Zod 4. */
  introspect?: Introspect
  /** Lists read the related records in batches. */
  relations?: Relations
  /**
   * Lists it under a parent record, at `/projects/7/tasks`: `at(7)` gives the resource bound to that parent, whose
   * lists filter by `key`, whose creates send it, and whose paths start at the parent's record.
   */
  scope?: ResourceScope
  /** The submit button and the sentence after a save; the catalog's `resources.<key>.submit` and `.success` by default. */
  form?: ResourceFormTexts
  /**
   * The rules over several fields or the record being edited, each answer by its field's key. Forms, cells edited in
   * place, imports and agents run it once each value passes its own.
   */
  check?: (
    values: Readonly<Record<string, unknown>>,
    context: {
      readonly row: T | undefined
    },
  ) => Readonly<Record<string, Text | undefined>> | undefined
  /** What a new record's form opens with. */
  defaults?: Readonly<Record<string, unknown>>
  /** What its screens say after a write or a conflict, over the catalog's. */
  messages?: ResourceSentences<T>
  /**
   * What a view's changes do to the browser's history. `ListHistory.push` by default: Back undoes a page, a filter or a
   * sort; what's typed in the search replaces.
   */
  history?: ListHistory
  /** What the list's answer says beside its rows; its blocks show it above the list and under the columns. */
  summary?: ResourceSummaryOptions<SummaryRecord>
}

/** The actions `actions` gave, as `resource.actions()` returns them: each with its row, input and result. */
type ResourceListed<A> = {
  readonly "~actions"?: A
}

/**
 * The bodies a resource's service takes to create and update, carried by type only: `useResourceMutations` and
 * `ResourceForm` read them. Partial rows by default.
 */
type ResourceInputs<Create, Update> = {
  readonly "~inputs"?: {
    readonly create: Create
    readonly update: Update
  }
}

type ResolvedRelation = {
  name: string
  kind: RelationKind
  /** The id field of a `belongsTo` or `manyToMany`; the foreign key of a `hasMany`. */
  key: string
  target: () => AnyResource
  denied: RelationDenied
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  from?: string
  /** The field of the related record that names it; its resource's title by default. */
  show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  carried?: true
}

/** `parent` is the parent record's id, as written in the path, for a resource with a `scope`. */
type ResourceMatch = {
  screen: ScreenKind
  id?: string
  tab?: string
  parent?: string
}

/** The relations a source embeds, and what reading them takes besides the signal and the session. */
type SourceReading = {
  paths: readonly string[]
  context?: Omit<RelationContext, "signal" | "session"> | undefined
}

type SourceOptions = {
  session?: Session | undefined
  paths?: readonly string[] | undefined
  context?: SourceReading["context"]
}

type Resource<
  T,
  Id = string,
  F = Record<string, unknown>,
  Key extends string = string,
  D extends Definition = Definition,
> = {
  readonly key: Key
  /** Each field as it was declared, for an action's input to reuse: `products.fields.stock`. */
  readonly fields: D["fields"]
  /** The filters that aren't fields. */
  readonly filterFields: D["filterFields"]
  /** Carried by type only: `Row`, `CreateInput`, `UpdateInput` and `ListFilter` read it. */
  readonly "~types": DefinitionTypes<T, Id, F, D>
  /** Its words in the source language, whose shape a translation has. */
  readonly "~words": DefinitionWords<D>
  /** What `defineResource` was given, for the tools that read a definition: `checkApp`. */
  readonly "~given": GivenDefinition | undefined
  /** Where a language's catalog keeps its words. */
  readonly "~catalog": CatalogPlace
  readonly options: ResourceOptions<T, Id, F, Key>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Resource<T, Id, F, Key, D>
  readonly gender: string | undefined
  readonly service: ResourceService<T, Id, F>
  readonly schema: StandardSchema<unknown, T> | undefined
  readonly icon: RegisteredIcon | undefined
  readonly staleTime: number
  readonly refresh: ResolvedRefresh
  readonly exportLimit: number
  readonly shortcuts: ResourceShortcuts
  readonly searchable: boolean
  readonly softDelete: boolean
  readonly defaultSort: readonly SortSpec[]
  readonly queryKey: readonly unknown[]
  label(count?: number): string
  readonly createLabel: string | undefined
  /** The form's submit button for `stage`: `form.submit`, else `resources.<key>.submit.<stage>`. */
  submitLabel(stage: FormStage): string | undefined
  /** The sentence after saving `row`: `form.success`, else `resources.<key>.success.<stage>`, with `{title}`. */
  successText(stage: FormStage, row: T): string | undefined
  /** The sentence after deleting `row`: `messages.removed`, else `resources.<key>.success.remove`, with `{title}`. */
  removedText(row: T): string | undefined
  /** `messages.conflict`'s sentence; `conflictText` gives the backend's or the catalog's without one. */
  conflictMessage(row: T, current: T): string | undefined
  title(row: T): string
  /** `heading`, else the title. */
  heading(row: T): string
  /** The record's first text field, which a quick create fills. */
  readonly titleField: string | undefined
  /** `undefined` without a `titleField`. */
  inputFromText(text: string): Partial<T> | undefined
  description(row: T): string | undefined
  idOf(row: T): Id
  /** The field with the id; `undefined` for one a function makes of several. */
  readonly idField: string | undefined
  /** `concurrency.version`, or the service's `versionOf`. */
  versionOf(row: T): Version | undefined
  readonly versioned: boolean
  idKey(id: Id): string
  /** Takes the id as text, already decoded (`match`, a route param, `idKey`): `50%off` stays `50%off`. */
  parseId(raw: string): Id
  readonly source: PageSourceLike<
    T,
    F & {
      q?: string | undefined
    }
  >
  /** With `paths`, each page asks the server to embed their relations and reads the rest in batches. */
  sourceFor(options?: SourceOptions): PageSourceLike<
    T,
    F & {
      q?: string | undefined
    }
  >
  /** Relations the server didn't embed are read in batches. */
  listWith(query: Query<F>, context: RelationContext, paths?: readonly string[]): Promise<Page<T>>
  /**
   * The resource's columns, or `chosen`'s in their order: a key as the resource declares it, or a definition over its
   * own. A key the resource doesn't declare is resolved too, with its relation, kind and label.
   */
  columns(chosen?: readonly (string | ColumnDef<T>)[]): ResolvedColumn<T>[]
  /**
   * What the record's page shows, in order: every field but `data` and passwords, those the list leaves out too
   * (`column: false`, `Column.optional`).
   */
  recordColumns(): ResolvedColumn<T>[]
  /**
   * The fields of a record's lines or group as columns. Empty for any other field.
   */
  embeddedColumns(relation: string): ResolvedColumn<unknown>[]
  /** What the person of `session` sees of it; `undefined` without a `summary`. */
  summary(context?: { session?: Session | null | undefined }): ResolvedSummary | undefined
  fieldLabel(path: string): string | undefined
  /** The fields a form of `stage` shows, worded and with their limits. */
  formFields(stage: FormStage): ResolvedField<T>[]
  filters(): ResolvedFilter[]
  properties(): readonly SchemaProperty[]
  /** A record keeps its keys for the service to check; anything else is no filter. `q` stays, as the search text. */
  filterOf(value: unknown): F & {
    q?: string | undefined
  }
  inputOf(value: unknown): Partial<T>
  check(action: ResourceAction, row?: T, context?: CheckContext): Decision
  /**
   * Whether to offer `action` at all: `false` where `can` answers `Hidden` or the service can't do it. `check` says
   * whether it's on, and why not.
   */
  visibleFor(action: ResourceAction, row?: T, context?: CheckContext): boolean
  readonly routes: {
    base: string
    create: string
    edit: string
  }
  readonly screens: ResourceScreens<T, Id, F>
  readonly detail: ResolvedDetail<T>
  readonly paths: {
    list(): string
    create(): string
    detail(id: Id): string
    edit(id: Id): string
    /** `/orders/12/lines`. */
    tab(id: Id, relation: string): string
    /** The row's own page: under its parent (`/projects/7/tasks/12`) for a resource with a `scope`. */
    record(row: T): string
  }
  match(pathname: string): ResourceMatch | undefined
  readonly relations: Relations
  readonly scope: ResolvedScope | undefined
  /** Set on a resource from `at(id)`. */
  readonly parent: ResourceParent | undefined
  /**
   * Bound to one parent record (cached per id): lists filter by the scope's key, creates send it, the parent's column,
   * field and filter go, and paths start at the parent's record. Throws for a resource without a `scope`.
   */
  at(parentId: unknown): Resource<T, Id, F, Key, D>
  /** Its actions, each in the resource's locale, typed as its `actions` option gave them. */
  actions<A>(this: ResourceListed<A>): Listed<A>
  readonly audit: ResourceAudit<T, Id> | undefined
}

type WriteOptions = {
  signal?: AbortSignal | undefined
  idempotencyKey?: string | undefined
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`, which the audit log then names. */
  session?: Session | undefined
}

type ResourceWriterLayer = {
  session: Session | undefined
  errors: Errors
  audit: Audit | undefined
  labels: Pick<DataLabels, "notAllowed" | "refusal">
  /** Refreshes the rows the screen holds, after the server refused a write (403) or found them out of date (409). */
  stale?: (() => unknown) | undefined
}

type SchemaProperty = {
  key: string
  type?: JsonType
  format?: string
  enum?: readonly string[]
  title?: string
  description?: string
  required: boolean
  readOnly: boolean
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  multipleOf?: number
  pattern?: string
  items?: SchemaProperty
  properties?: readonly SchemaProperty[]
}

type Introspect = (schema: unknown) => readonly SchemaProperty[] | undefined

type StandardSchema<Input = unknown, Output = Input> = {
  readonly "~standard": {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>
    readonly types?:
      | {
          readonly input: Input
          readonly output: Output
        }
      | undefined
  }
}

type StandardIssue = {
  readonly message: string
  readonly path?:
    | readonly (
        | PropertyKey
        | {
            readonly key: PropertyKey
          }
      )[]
    | undefined
}

type StandardResult<Output> =
  | {
      readonly value: Output
      readonly issues?: undefined
    }
  | {
      readonly issues: readonly StandardIssue[]
    }

type InferOutput<Schema> = Schema extends StandardSchema<unknown, infer Output> ? Output : never
```

<!-- /reference -->

<!-- reference . concurrency -->

```ts
/**
 * How a form shows a save over a newer version: `dialog` settles it field by field; `alert` says the record changed
 * and offers Reload, and Save anyway when allowed.
 */
declare const ConflictMode: {
  readonly dialog: "dialog"
  readonly alert: "alert"
}
type ConflictMode = (typeof ConflictMode)[keyof typeof ConflictMode]

/**
 * Updates and deletes send `version(row)` (`If-Match`, or a version field); a newer server record fails them with an
 * `EditConflict`.
 */
type ConcurrencyOptions<T> = {
  version: (row: T) => Version | undefined
  /** Default `ConflictMode.dialog`. */
  mode?: ConflictMode
  /** `ConflictMode.alert` also offers Save anyway, which sends the edit again over the newer version. */
  saveAnyway?: boolean
}

declare const ConflictChoice: {
  readonly mine: "mine"
  readonly theirs: "theirs"
}
type ConflictChoice = (typeof ConflictChoice)[keyof typeof ConflictChoice]

/** Who changed a field since `base`. */
declare const ConflictChange: {
  readonly mine: "mine"
  readonly theirs: "theirs"
  readonly both: "both"
}
type ConflictChange = (typeof ConflictChange)[keyof typeof ConflictChange]

type ConflictRecords<T> = {
  /** The server's record now. */
  current: T
  /** The record the edit started from, when it was known. */
  base: T | undefined
  mine: Partial<T>
}

type ConflictField = {
  key: string
  base: unknown
  mine: unknown
  theirs: unknown
  changed: ConflictChange
}

declare class EditConflict<T = unknown> extends ServiceFailure implements ConflictRecords<T> {
  name: string
  readonly current: T
  readonly base: T | undefined
  readonly mine: Partial<T>
  constructor(error: ServiceError, records: ConflictRecords<T>)
}

declare function isEditConflict<T = unknown>(value: unknown): value is EditConflict<T>

/**
 * True for `ErrorReason.editConflict`, or a versioned write that got a 412 or a conflict carrying the server's record;
 * any other 409 is a plain `conflict`.
 */
declare function isEditConflictError(error: ServiceError, versioned: boolean): boolean

/**
 * Among the fields the edit sent; `base` unknown counts as both sides changing. Fields only the server changed aren't
 * listed.
 */
declare function conflictFields<T>(records: ConflictRecords<T>, keys?: readonly string[]): ConflictField[]

/**
 * The edit, with the server's value in every field whose choice is `theirs`. Fields without a choice take their
 * default.
 */
declare function mergeConflict<T>(
  records: ConflictRecords<T>,
  choices?: Readonly<Record<string, ConflictChoice>>,
): Partial<T>

type VersionTransport = {
  read: VersionRead
  send: VersionSend
  /** The row's version field, and the body field it goes back in with `VersionSend.field`. Default `version`. */
  field?: string
  /** Default: a 412, or a 409 that carries the record, is stale. */
  conflict?: VersionConflict
  /** The body field holding the server's record in a 409. Default `current`. */
  current?: string
  /** Sends `If-Match: "3"` rather than `3`, as Spring Data REST's `ETag` reads it. */
  quote?: boolean
}

/** `If-Match` with the `ETag` a read answered (or the row's `field`); a stale write gets a 412. */
declare function ifMatchVersion(
  options?: Omit<VersionTransport, "send" | "read"> & {
    read?: VersionRead
  },
): {
  field?: string
  current?: string
  quote?: boolean
  read: VersionRead
  conflict: VersionConflict
  send: "ifMatch"
}

/** The row's `field` goes back in the body; a stale write gets a 409 with the server's record in `current`. */
declare function bodyVersion(
  field?: string,
  options?: {
    conflict?: VersionConflict
    current?: string
  },
): {
  current?: string
  read: "field"
  conflict: VersionConflict
  field: string
  send: "field"
}
```

<!-- /reference -->

### 8.6 Enum values: `defineValues`

A field's values with their labels, tones and order, declared once. A column, a filter, a form's options, a badge and a workflow's states all read it, so the labels and tones stop being repeated in each screen.

```ts
import { defineValues } from "@eskais/app-sdk"

import { choice } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const ticketStatus = defineValues({
  open: { label: "Open", tone: Tone.info },
  pending: { label: "Pending", tone: Tone.warning },
  closed: "Closed",
})

// In the resource's fields
status: choice(ticketStatus, { label: "Status", filter: true })
```

- `ticketStatus.values.open` is the value in code; `list` has them all, in order. `label(value)` and `tone(value)` word one, and a value there isn't doesn't compile.
- It speaks the app's language: `translate(ticketStatus, "es", { open: "Abierto", … })`, and `values.in(locale)` words it in another one. `options({ only, except, all })` gives `{ value, label }` options for a select of your own; `all` puts a first option with the value `""`. `parse(raw)` narrows a URL or form value to one of the values, and `schema` validates one as a Standard Schema.
- A `choice` shows a status pill when its values have tones and plain text otherwise; `look: ChoiceLook.badge` or `text` says another. `control: ChoiceControl.radio` draws radios in the form.
- `column: { empty }` on any field is the text shown when it holds nothing; the catalog's "not set" by default.
- `ValueBadge` (in the `resource-status` block) shows one value as a pill with its label and tone.

<!-- reference . values -->

```ts
/** A value's words in the source language, or its words and its tone. */
type ValueEntry =
  | Text
  | {
      readonly label: Text
      readonly tone?: ToneName
    }

type ValueChoice<V extends string> = {
  only?: readonly V[]
  except?: readonly V[]
  /** A first option with the value `""`, for "any" in a filter or a native select. */
  all?: Text
}

type Values<V extends string = string> = {
  /** The values by name, for code: `orderStatus.values.paid` is `"paid"`. */
  readonly values: {
    readonly [K in V]: K
  }
  readonly list: readonly V[]
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Values<V>
  is(value: unknown): value is V
  /** A value from the URL or a form: one of the values, or `undefined`. */
  parse(raw: unknown): V | undefined
  /** Its translation, else its own words. */
  label(value: V): string
  /** `label` for a value the type doesn't know, from a record or the URL: `undefined` when it isn't one of them. */
  ownLabel(value: string): string | undefined
  /** `undefined` for a value with no tone, or that isn't one of them. */
  tone(value: string): ToneName | undefined
  readonly tones: Partial<Readonly<Record<V, ToneName>>> | undefined
  options(choice?: ValueChoice<V>): Option[]
  /** Accepts one of the values; the issue is the catalog's `issues.invalid`. */
  readonly schema: StandardSchema<unknown, V>
  readonly "~words": {
    readonly [K in V]: string
  }
  /** A value's word as it was declared. */
  readonly "~given": (value: string) => Text | undefined
  readonly "~catalog": CatalogPlace
}

type AnyValues = Values<any>

/**
 * An enum declared once: its values, as the backend sends them, with their words in the app's source language and
 * their tones. `{ retail: "Retail" }`, or `{ paid: { label: "Paid", tone: Tone.info } }`, in the order they show.
 * They serve the badge, the select, the filter, a board's columns and a workflow's states.
 */
declare function defineValues<const E extends Readonly<Record<string, ValueEntry>>>(
  entries: E,
): Values<keyof E & string>
```

<!-- /reference -->

### 8.7 Assignment: `assignee`

A record assigned to a person or nobody is a nullable `relation`. `assigneeTokens` puts **Me** and **Unassigned** in its filter, `unassigned` words its empty cell, and `defineAssignee` gives the "Assign to me" action, with the user taken from the session.

```tsx
import { defineResource, type AnyResource, type Row } from "@eskais/app-sdk"
import { assigneeTokens, defineAssignee, unassigned } from "@eskais/app-sdk/features"

import { number, relation, text } from "@/components/ui/fields"

export const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: ticketService,
  title: (row) => row.subject,
  fields: {
    id: number(),
    subject: text({ label: "Subject", required: true }),
    assignee: relation(() => agents, {
      label: "Assignee",
      show: "name",
      input: "assigneeId",
      nullable: true,
      column: { empty: unassigned },
      filter: { tokens: assigneeTokens },
    }),
  },
  actions: () => [ticketAssignee.assignToMe],
})

export const ticketAssignee = defineAssignee<Row<typeof tickets>>()({
  resource: (): AnyResource => tickets,
  key: "assignee",
  parse: Number,
})
```

- `key` is the field's. Keep the `: AnyResource` annotation: the resource and its assignee name each other. The filter and the write use the field's `input`; `tokenParam({ none: "unassigned" })` in the query's codec writes the tokens a backend expects.
- A backend that stores ids and doesn't know the tokens reads the filter through `filterFor(filter, session)`: `me` becomes the session's user and `none` becomes `null`. In a Next.js route handler, wrap the service's `list` and `count` with it; `context.session` is the request's.
- `fieldOptions(users, locale)` starts with "Unassigned" as `""`, and `value(raw)` reads `""`, `null` and the `none` token back as `null`, else as a user's id through `parse` (the text by default):

  ```tsx
  <NativeSelect
    aria-label={t("assignee")}
    options={orderAssignee.fieldOptions(teamOptions, locale)}
    value={String(order.assigneeId ?? "")}
    onValueChange={(raw) => void mutations.update(order.id, { assigneeId: orderAssignee.value(raw) })}
  />
  ```

- `isMine(row, user)` says whether a row is the user's, and `text(name, locale)` words an assignee on a screen of your own.
- `assignToMe` is a real `defineAction`, `<resource>.assignToMe`, that writes the session's user (`user.id`, or `me(user)`) with the row's version, after its `can`, or through `write`. It refuses "It's already assigned to you." on a row that is, and "Only a signed-in user can take it." without a user.
- The texts are the catalog's `assignee.*`.

<!-- reference /features assignee -->

```ts
/** A filter's values for the signed-in user and for nobody; `tokens` names them in the query. */
declare const AssigneeToken: {
  readonly me: "me"
  readonly none: "none"
}
type AssigneeToken = (typeof AssigneeToken)[keyof typeof AssigneeToken]

type AssigneeOptions<T, Key extends keyof T & string, UserId> = {
  /** Read when "Assign to me" runs, so the resource's columns and filters can use the helper. */
  resource: () => AnyResource
  /** The row's field holding the user's id, or `null`. */
  key: Key
  /** The signed-in user's id. Default `user.id`. */
  me?: (user: unknown) => UserId | undefined
  /** How a filter's or a form's text reads as a user's id. Default the text: then `UserId` is `string`. */
  parse?: (raw: string) => UserId
  /** What the query writes for each token. Default `me` and `none`. */
  tokens?: Partial<Readonly<Record<AssigneeToken, string>>>
  /** Who may "Assign to me", before it asks whether the row is already theirs: `({ has }) => has(Permission.x)`. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** Default the service's update of `key`, with the row's version. */
  write?: (row: T, user: UserId, context: CallContext) => Promise<unknown>
  /** Default `assignee.assigned`; `false` shows no toast. */
  success?: OutcomeReply<unknown, T, void, typeof ActionScope.row>
}

type Assignee<T, F, Key extends keyof T & keyof F & string, UserId> = {
  /** What `defineAssignee` was given. */
  readonly options: AssigneeOptions<T, Key, UserId>
  readonly resource: () => AnyResource
  readonly key: Key
  /** `<resource>.assignToMe`: refused without a signed-in user and when it's already theirs. */
  readonly assignToMe: Action<T, void, unknown>
  /** The tokens as the query writes them; other values pass through. */
  readonly param: ParamCodec<string>
  /** "Me", "Unassigned", then the users: a filter's options, in the app's language unless given a `locale`. */
  filterOptions(users: readonly Option[], locale?: Locale): Option[]
  /** "Unassigned" as `""`, then the users: a form's options; `value` reads `""` back as `null`. */
  fieldOptions(users: readonly Option[], locale?: Locale): Option[]
  /** A form's or a select's value: `""`, `null` and the `none` token are `null`; anything else a user's id. */
  value(raw: unknown): UserId | null
  /** A filter's value as the backend reads it: `me` is the session's user, `none` is `null`, absent is `undefined`. */
  resolve(raw: unknown, session: Session | undefined): UserId | null | undefined
  /** The filter with `key` resolved, for a backend that doesn't know the tokens. */
  filterFor<Filter>(filter: Filter, session: Session | undefined): Filter
  meOf(session: Session | undefined): UserId | undefined
  isMine(row: T, session: Session | undefined): boolean
  /** The user's name, or "Unassigned". */
  text(name: string | undefined | null, locale?: Locale): string
}

/** What a field to a user reads as when it's empty: `column: { empty: unassigned }`. */
declare const unassigned: Text

/** Me and Unassigned, for the filter of a field to a user: `filter: { tokens: assigneeTokens }`. */
declare const assigneeTokens: readonly OptionDef[]

/**
 * A nullable reference to a user, declared once: the filter's Me and Unassigned with the query's tokens, the form's
 * `null`, the "Unassigned" cell and an "Assign to me" action, with the current user from the session.
 */
declare function defineAssignee<T, F = Record<string, unknown>>(): <
  const Key extends keyof T & keyof F & string,
  UserId = string,
>(
  options: AssigneeOptions<T, Key, UserId>,
) => Assignee<T, F, Key, UserId>
```

<!-- /reference -->

### 8.8 Record history: `audit.history`

App SDK never records history: the backend does (an audit table, a revision log, a third-party service). `audit.history` tells the front where to read a record's revisions, newest first, and the blocks show them.

```tsx
import { defineResource } from "@eskais/app-sdk"
import { restHistory } from "@eskais/app-sdk/history"

import { Permission } from "./permissions"

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: orderService,
  title: (row) => row.number,
  fields,
  audit: {
    updatedAt: "updatedAt",
    updatedBy: "updatedBy",
    history: restHistory({ url: (id) => `/api/orders/${String(id)}/revisions` }),
  },
  // Who may read it: the resource's `can` for the `history` verb.
  can: { history: ({ has }) => has(Permission.ordersAudit) },
})
```

- A source is any `{ list(id, query, context) }` answering a `Page<Revision<T>>`; `query` is `{ size, position }`, by page or, with `cursor: true`, by cursor. `restHistory` reads `GET url(id)?page=&size=` (or `?cursor=`) with the session's token, or through a `backend` client. Its default shape is an array or `{ items, total, hasMore, nextCursor }` of `{ id, at, actor: { id, name } | "id", kind, reason, snapshot | changes: [{ path, before, after }] }`; `map` reads any other revision, and `read` any other page.
- A `Revision` holds either the whole record after it (`snapshot`, `null` once removed) or the fields it changed (`changes`). The feed turns them into `HistoryEntry`s: snapshots are compared with the next older one by `diffSnapshots` (nested paths, arrays of rows by `id`, a row added or removed as one change), without `id`, `version`, the audit stamps and the source's `ignore`. A `text` field with `TextFormat.password` or a `transient` one is `hidden`: changed, never its values, also when a change log sends them. The oldest snapshot waits for the next page before it shows.
- `useResourceHistory(resource, id, { row, size })` is the feed: `entries`, `allowed`, `hasMore`, `loadMore()`. It asks `resource.check(ResourceAction.history, row, { session })` first: a refusal, or a resource without `audit.history` ("this resource keeps no history"), reads nothing and leaves `allowed` false.
- `historyWords(resource.in(locale), { format, relationTitle })` words an entry in the resource's language: field labels, `defineValues` and options, dates and numbers, a related record's title when `relationTitle` finds it, rows as "Lines #7". `entry(entry)` is "Ana Ruiz changed Status and Total" and `change(change)` is "Status: Draft → Paid", from the catalog's `history.*`.
- With `audit.history`, `ResourceDetail` gets a History tab, and `ResourceTable` rows that open no page "View history" (a dialog; `ResourceAction.history` in `rowActions` adds it to any other), for a session the check allows; `history={false}` on `ResourcePage`, `ResourceTable`, `ResourceRowActions` or `ResourceDetail` leaves them out. `ResourceHistory resource id row` is the timeline on its own.

<!-- reference /history history -->

```ts
type HistoryWordsOptions = {
  /** Default the resource's locale's, in its gender. */
  labels?: HistoryLabels
  /** Default `format` in the resource's locale. */
  format?: Formatter
  /**
   * Who reads it: a related record is hidden from whoever may not see the field that names it, so without a session it
   * is too.
   */
  session?: RelatedReader["session"]
  /** A related record's title when it's at hand (a block reads the query cache); the id otherwise. */
  relationTitle?: (resource: AnyResource, id: unknown) => string | undefined
}

/**
 * What a sentence says of an entry. An entry of your own needs only who and what: a review the record carries is
 * `{ action: review.verdict, actor: review.by, reason: review.reason }`.
 */
type HistorySentence = Partial<Omit<HistoryEntry, "id" | "revision" | "at" | "snapshot">>

/** A record on each side of a change. */
type ChangeRecords = {
  readonly before?: unknown
  readonly after?: unknown
}

/** A history entry in words, with the resource's field labels and value formatting. */
type HistoryWords = {
  /** The field's label; inside a row, with the row: "Quantity (Lines #7)". */
  field(change: HistoryChange): string
  /** `records` is the record before and after the change (`changeRecords`), for an amount whose currency is in it. */
  value(change: HistoryChange, side: ChangeSide, records?: ChangeRecords): string
  /**
   * The value itself as agents read it: 12.34 for 1234 in minor units, any other as it's stored. An amount whose
   * currency nothing says is in words that say so.
   */
  shown(change: HistoryChange, side: ChangeSide, records?: ChangeRecords): unknown
  /** "Status: Draft → Paid", "Added Lines #7", "Password: changed (hidden)". */
  change(change: HistoryChange, records?: ChangeRecords): string
  kind(kind: RevisionKind): string
  /** The actor's name, else its id, else "Someone". */
  actor(entry: Pick<HistoryEntry, "actor">): string
  /** An action's name: the label of the resource's action, else the backend's name as words ("Approved"). */
  action(action: string): string
  /** `resources.<resource>.steps.<step>` in the locale, else the backend's name as words ("Finance"). */
  step(step: string): string
  /**
   * Who did what: "Ana Ruiz changed Status and Total", "Leo Gil created the record". An action reads with the
   * catalog's `resources.<resource>.did.<action>` after the name, "Ana Ruiz approved it"; without one, with the
   * backend's `message`, and with neither as "Approve · Ana Ruiz".
   */
  entry(entry: HistorySentence): string
  /** `entry` with its step and what the person wrote, on one line: "Leo Gil rejected it (Finance): no receipt". */
  summary(entry: HistorySentence): string
}

/**
 * Words a resource's history in its locale: `historyWords(resource.in(locale))`. Field labels are the resource's,
 * enum values read through their `defineValues` or options, dates and numbers through `format`, and a related id
 * through `relationTitle`.
 */
declare function historyWords(resource: AnyResource, options?: HistoryWordsOptions): HistoryWords

/** What a revision did to the record. */
declare const RevisionKind: {
  readonly created: "created"
  readonly updated: "updated"
  readonly removed: "removed"
}
type RevisionKind = (typeof RevisionKind)[keyof typeof RevisionKind]

/** Who made a revision: the backend's user id, and the name to show when it sends one. */
type RevisionActor = {
  id: string
  name?: string | undefined
}

/** One field a revision changed, as a change-log backend records it. `path` is dotted: `address.city`. */
type RevisionChange = {
  path: string
  before?: unknown
  after?: unknown
}

/**
 * One revision of a record, as a history source returns it: the whole record after it (`snapshot`) or the fields it
 * changed (`changes`). A `snapshot` of `null` is a record that was removed. One that says what was done (`action`)
 * needs neither, and may sit among the others.
 */
type Revision<T = unknown> = {
  /** The backend's revision id or number. */
  id?: string | number | undefined
  /** A `Date`, epoch milliseconds or an ISO string. */
  at: DateInput
  actor?: RevisionActor | undefined
  /** Default `created` for a record's first revision, `removed` for a `null` snapshot, `updated` otherwise. */
  kind?: RevisionKind | undefined
  /**
   * What was done, when it was an action: one of the resource's (`orders.approve` or `approve`) or the backend's own
   * name for it (`approved`). Worded by the catalog's `resources.<resource>.did.<action>`: "approved it".
   */
  action?: string | undefined
  /** The stage it was done in, when the backend has stages. Worded by the catalog's `resources.<resource>.steps.<step>`. */
  step?: string | undefined
  /** The backend's own words for it, said after the person's name ("cancelled shipment 7"), when the catalog has none. */
  message?: string | undefined
  /** What the person wrote with it: a rejection's comment, why a price changed. */
  reason?: string | undefined
  snapshot?: T | null | undefined
  changes?: readonly RevisionChange[] | undefined
}

/** How much of a record's history to read: a page or a cursor, as lists read. */
type HistoryQuery = Pick<Query, "size" | "position">

/**
 * Where a resource's revisions come from, newest first: `restHistory(…)`, or any object with `list`. App SDK never
 * records them; the backend does.
 */
type HistorySource<T = unknown, Id = unknown> = {
  list(id: Id, query: HistoryQuery, context: CallContext): Promise<Page<Revision<T>>>
  /** Paths never compared, besides `id`, `version` and the audit stamps. */
  ignore?: readonly string[] | undefined
  /** How the source pages: by page number (default) or by cursor. */
  cursor?: boolean | undefined
  /** Set by `restHistory`: how it calls the backend, for `app-sdk openapi`. */
  readonly wire?: RestFeedWire | undefined
}

/**
 * A field a revision changed, ready to show. `rows` holds the ids of the rows along the path, for a change inside an
 * array of rows (`lines.quantity` in the line with id 7 is `{ path: "lines.quantity", rows: ["7"] }`). A `hidden`
 * change (a password) carries no values.
 */
type HistoryChange = {
  path: string
  rows?: readonly string[] | undefined
  before?: unknown
  after?: unknown
  hidden: boolean
}

/** A revision with its changes worked out: from the backend's `changes`, or from two consecutive snapshots. */
type HistoryEntry<T = unknown> = {
  /** Stable while more pages load: the revision's id, else its time and place in the list. */
  id: string
  /** The backend's revision id, as it sent it. */
  revision?: string | number | undefined
  at: Date
  actor?: RevisionActor | undefined
  kind: RevisionKind
  action?: string | undefined
  step?: string | undefined
  message?: string | undefined
  reason?: string | undefined
  changes: readonly HistoryChange[]
  snapshot?: T | undefined
}

type DiffOptions = {
  /** Dotted paths never compared: a top-level key or a nested one. */
  ignore?: ReadonlySet<string> | readonly string[]
  /** Paths whose values never show (passwords): changed, with no values. */
  hidden?: ReadonlySet<string> | readonly string[]
}

/**
 * The fields that differ between two copies of a record, nested paths first-class: records compare key by key, arrays
 * of rows with an `id` compare row by row (an added or removed row is one change on the array's path), any other array
 * as a whole. `before` undefined is a record just created; `after` undefined one removed.
 */
declare function diffSnapshots(before: unknown, after: unknown, options?: DiffOptions): HistoryChange[]

/**
 * What `historyEntries` reads of a resource: its audit stamps, the source's `ignore`, and the fields and columns that
 * hide values.
 */
type HistoryResource = Pick<AnyResource, "audit" | "formFields" | "properties"> & {
  readonly key?: string
  readonly fields?: Fields
  recordColumns?(): readonly ColumnNode[]
}

/** Whose permissions hide values: a field or column whose `can` refuses the session shows as changed, with none. */
type HistoryPathsOptions = {
  session?: Session | undefined
}

type HistoryEntriesOptions = HistoryPathsOptions & {
  /** No older revision exists past the last one: its snapshot diffs against nothing, as a record just created. */
  complete: boolean
}

/** What `readHistory` checks with and runs with. `row` is the record the permission is asked about, when it's loaded. */
type ReadHistoryOptions<T> = RunOptions & {
  row?: T | undefined
  notAllowed?: string | undefined
}

type RestHistoryOptions<T, Id> = RestFeedOptions & {
  /** The record's revisions: `(id) => \`/api/orders/${id}/revisions\``. */
  url: (id: Id) => string
  /**
   * One revision of the backend's shape as a `Revision`, or `undefined` to drop it. Default `revisionOf`, which reads
   * `{ id, at, actor, kind, reason, snapshot | changes }`.
   */
  map?: (raw: unknown) => Revision<T> | undefined
  /**
   * The answer's revisions and paging. Default: an array, or `{ items | content | data | revisions, total |
   * totalElements | meta.total, hasMore, nextCursor }`.
   */
  read?: (raw: unknown) => Page<unknown>
  /** Paths never compared, besides `id`, `version` and the audit stamps. */
  ignore?: readonly string[]
}

/**
 * A history source over HTTP: `GET url(id)?page=&size=` (or `?cursor=`), newest first. `map` translates any
 * backend's revision (a revision log, a change-log table, a third-party service) into a `Revision`.
 * Without one its revisions are of any resource's record, so it goes in a definition as it is.
 */
declare function restHistory<T = never, Id = unknown>(options: RestHistoryOptions<T, Id>): HistorySource<T, Id>
```

<!-- /reference -->

<!-- reference /history/react use-resource-history -->

```ts
type UseResourceHistoryOptions<T> = {
  /** The record, for permission rules that read it. */
  row?: T | undefined
  /** Revisions per read. Default 20. */
  size?: number
  enabled?: boolean
}

type ResourceHistoryState<T> = {
  /** Newest first, each with its changes. */
  entries: HistoryEntry<T>[]
  /** `check(ResourceAction.history, row)`, its reason in the `DataLayer`'s locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * A record's revisions, newest first, read page by page from `audit.history` once the session may see them. Changes
 * come from the backend, or from two consecutive snapshots.
 */
declare function useResourceHistory<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  options?: UseResourceHistoryOptions<T>,
): ResourceHistoryState<T>
```

<!-- /reference -->

### 8.9 Conversations on a record: `defineThread`

A support ticket, an order or a claim often carries a conversation: public replies the requester sees and internal notes only the team sees, each with its author and time. `defineThread` declares it under the record's resource, and `ResourceThread` draws it with its composer. The `Conversation` block is a chat log for an AI agent; use this one for people writing on a record.

```tsx
import { defineThread, restThread, ThreadMessageKind } from "@eskais/app-sdk/features"

export const ticketMessages = defineThread(tickets, {
  id: "messages",
  // GET /api/tickets/7/messages?page=&size=, newest first; POST /api/tickets/7/messages { kind, body }
  source: restThread({ url: (id) => `/api/tickets/${String(id)}/messages`, recordKey: "ticket" }),
  can: { note: (_ticket, session) => (session?.has(Permission.ticketsNote) === true ? true : { allowed: false, reason: "Only agents write notes." }) },
})

<ResourceThread thread={ticketMessages} id={ticket.id} row={ticket} />
```

- A source is any `{ list(id, query, context), post(id, input, context) }`. `list` answers a `Page<ThreadMessage>` newest first, by page or, with `cursor: true`, by cursor; `post` answers `{ message, record? }`. `restThread` reads `GET url(id)` and posts `POST url(id)` with `{ kind, body }` (`body` changes it), through the app's `backend` when given. A post may answer the message alone or `{ message, <recordKey> }`: the record a reply changed (a ticket that went from Pending to Open), which `useThread` writes into every cached copy before it refreshes the resource's lists.
- `restThread` reads the usual message shapes: `{ id, kind | type | internal: true | visibility: "internal", body | text | content, at | createdAt, author: { id, name, role } | "id", authorName, authorRole | authorType }`, with `agent` read as `ThreadAuthorRole.staff` and `requester` or `contact` as `customer`. `map` reads any other, `read` any other page.
- `thread.checkRead(row, { session })` is the record's `check(ResourceAction.get)`. `thread.check(kind, row, { session })` is the kind's `can` rule, or the record's `check(ResourceAction.update)` without one; a kind left out of `kinds` is refused. `thread.post(id, { kind, body }, { session, row })` checks first and trims; a refusal or an empty message rejects with `ActionRefusedError` and sends nothing.
- `useThread(thread, id, { row, size })` is the conversation oldest first, `allowed`, `can(kind)`, `hasMore`, `loadMore()` and `post(input)`, with `isPending`. A failed post rejects with the `ServiceFailure`, its field errors under `body` (or `text`, `content`, `message`).
- `ResourceThread thread id row` draws the messages (notes marked "Internal note"), "Show earlier messages", and a composer that switches between Reply and Note, sends with Cmd/Ctrl+Enter, keeps the text on a failure and shows the server's field error under it. `composer={false}` leaves the composer out and `ResourceThreadComposer` draws it on its own. Agents use the conversation's group: `reply(text)`, `note(text)` and `loadMore()`. Its words are the catalog's `thread.*`.

<!-- reference /features thread -->

```ts
type RestThreadOptions<Id> = RestFeedOptions & {
  /** The record's messages, read with `GET` and posted with `POST`: `(id) => \`/api/tickets/${id}/messages\``. */
  url: (id: Id) => string
  /** One message of the backend's shape, or `undefined` to drop it. Default `threadMessageOf`. */
  map?: (raw: unknown) => ThreadMessage | undefined
  /**
   * The answer's messages and paging. Default: an array, or `{ items | content | data | messages, total |
   * totalElements | meta.total, hasMore, nextCursor }`.
   */
  read?: (raw: unknown) => Page<unknown>
  /** The body a post sends. Default `{ kind, body }`. */
  body?: (input: ThreadPost) => unknown
  /** Where a post's answer holds the changed record beside `message`: `ticket`. Default `record`. */
  recordKey?: string
}

/**
 * A conversation over HTTP: `GET url(id)?page=&size=` (or `?cursor=`), newest first, and `POST url(id)`, answered by
 * the message or by `{ message, record }`.
 */
declare function restThread<P = unknown, Id = unknown>(options: RestThreadOptions<Id>): ThreadSource<P, Id>

/** A public `reply` the record's requester sees, or an internal `note` only the team sees. */
declare const ThreadMessageKind: {
  readonly reply: "reply"
  readonly note: "note"
}
type ThreadMessageKind = (typeof ThreadMessageKind)[keyof typeof ThreadMessageKind]

/** Who wrote a message: the record's `customer`, the `staff` that handles it, or the `system`. */
declare const ThreadAuthorRole: {
  readonly customer: "customer"
  readonly staff: "staff"
  readonly system: "system"
}
type ThreadAuthorRole = (typeof ThreadAuthorRole)[keyof typeof ThreadAuthorRole]

type ThreadAuthor = {
  id: string
  name?: string | undefined
  role?: ThreadAuthorRole | undefined
}

/** One message of a record's conversation. */
type ThreadMessage = {
  id: string
  kind: ThreadMessageKind
  body: string
  /** A `Date`, epoch milliseconds or an ISO string. */
  at: DateInput
  author?: ThreadAuthor | undefined
}

/** What the composer sends. */
type ThreadPost = {
  kind: ThreadMessageKind
  body: string
}

/** What a post answers: the message, and the record when the post changed it (a reply that reopens a ticket). */
type ThreadPosted<P> = {
  message: ThreadMessage
  record?: P | undefined
}

/** How much of a conversation to read: a page or a cursor, newest first. */
type ThreadQuery = Pick<Query, "size" | "position">

/**
 * Where a record's messages live: `restThread(…)`, or any object with `list` (newest first, page by page) and
 * `post`. A post that fails with field errors (`body`) shows them under the composer.
 */
type ThreadSource<P = unknown, Id = unknown> = {
  list(id: Id, query: ThreadQuery, context: CallContext): Promise<Page<ThreadMessage>>
  post(id: Id, input: ThreadPost, context: CallContext): Promise<ThreadPosted<P>>
  /** How the source pages: by page number (default) or by cursor. */
  cursor?: boolean | undefined
  /** Set by `restThread`: how it calls the backend, for `app-sdk openapi`. */
  readonly wire?: RestFeedWire | undefined
}

/** Who may post a kind of message on a record: the record, then the session. */
type ThreadRule<P> = (row: P | undefined, session: Session | undefined) => boolean | Denial | TextRefusal | Decision

type ThreadOptions<P, Id> = {
  /** Names the thread: its cache key under the record's, and its catalog texts' `threads.<id>`. */
  id: string
  source: ThreadSource<P, Id>
  /** The kinds the composer offers, in its order. Default both, `reply` first. */
  kinds?: readonly ThreadMessageKind[]
  /** Per kind; a kind without a rule asks the record's `check(ResourceAction.update)`. */
  can?: Partial<Readonly<Record<ThreadMessageKind, ThreadRule<P>>>>
}

/** What a read or a post checks with: the record the rule reads, when it's loaded. */
type ThreadRunOptions<P> = RunOptions & {
  row?: P | undefined
  notAllowed?: string | undefined
}

type Thread<P, Id, F> = {
  readonly id: string
  readonly options: ThreadOptions<P, Id>
  /** The record's resource: reading asks its `check(ResourceAction.get)`. */
  readonly resource: Resource<P, Id, F>
  readonly kinds: readonly ThreadMessageKind[]
  /** May the session read the conversation: the record's `check(ResourceAction.get, row)`. */
  checkRead(row: P | undefined, context?: CheckContext): Decision
  /** May the session post `kind` on the record: the kind's rule, else the record's `check(ResourceAction.update)`. */
  check(kind: ThreadMessageKind, row: P | undefined, context?: CheckContext): Decision
  /** One page of messages, newest first, after `checkRead`; a refusal rejects with an `ActionRefusedError`. */
  read(id: Id, query: ThreadQuery, options?: ThreadRunOptions<P>): Promise<Page<ThreadMessage>>
  /**
   * Posts after `check(input.kind)`. A refusal, or a body with no text, rejects with an `ActionRefusedError` and
   * sends nothing.
   */
  post(id: Id, input: ThreadPost, options?: ThreadRunOptions<P>): Promise<ThreadPosted<P>>
}

/**
 * A conversation under a resource's records: public replies and internal notes, read newest first and posted to the
 * record's own endpoint. The post may answer the record too, and the cached record follows.
 */
declare function defineThread<P, Id, F>(resource: Resource<P, Id, F>, options: ThreadOptions<P, Id>): Thread<P, Id, F>
```

<!-- /reference -->

<!-- reference /features/react use-thread -->

```ts
type UseThreadOptions<P> = {
  /** The record, for permission rules that read it. */
  row?: P | undefined
  /** Messages per read. Default 30. */
  size?: number
  enabled?: boolean
}

type ThreadState<P> = {
  /** Oldest first, as a conversation reads. */
  messages: ThreadMessage[]
  /** `thread.checkRead(row)`, its reason in the `DataLayer`'s locale; nothing is read while refused. */
  decision: Decision
  /** `thread.check(kind, row)` for each of the thread's kinds. */
  can(kind: ThreadMessageKind): Decision
  hasMore: boolean
  /** Reads older messages; does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
  /**
   * Posts through `thread.post`, then adds the message to the conversation and, when the answer holds the record,
   * updates it in every cached copy and refreshes the resource's lists. Rejects as `thread.post` does.
   */
  post(input: ThreadPost): Promise<ThreadPosted<P>>
  isPending: boolean
}

/**
 * A record's conversation, read page by page from the thread's source once the session may see the record, and its
 * composer's post.
 */
declare function useThread<P, Id, F>(thread: Thread<P, Id, F>, id: Id, options?: UseThreadOptions<P>): ThreadState<P>
```

<!-- /reference -->

### 8.10 Money: currencies and minor units

A `money` field is a number in the units the backend keeps. Say them once for the app, with its currency; there is no default, since a wrong guess is off by 100:

```ts
export const app = defineApp({
  resources: [orders],
  money: { currency: "EUR", units: MoneyUnits.minor }, // 1234 is 12.34 €; MoneyUnits.major when it sends 12.34
})

// In a resource's fields
total: money({ label: "Total", min: 100 }), // 1 € or more, in the app's currency and units
fee: money({ label: "Fee", currency: "USD", units: MoneyUnits.major }), // a field that differs
paid: money({ label: "Paid", currencyField: "currency" }), // each row's own currency
```

A form takes 12.34 and sends 1234; a yen order takes 1500 and sends 1500. A field that shows with neither its own units nor the app's throws, and names itself.

- **What's stored stays stored.** The record, the service, the URL, a saved view, a metric's `target` and your own functions (`quantityTimes`, a `render`, a `format`) have 1234.
- **What's read or given is the amount.** People and agents both see and write 12.34: in forms, lines and their total, tables, records, filters, dashboards, history, previews and the audit log, and an agent's `create`, `update`, `list` filter, `setValue`, `editCell` or action input. Imported and exported files have 12.34 too.
- The decimals are the currency's in ISO 4217: 0 for JPY, 3 for BHD. They move as text, never by multiplying, so 1.005 BHD is 1005 and 8.2 € is 820.
- An amount whose `currencyField` the record doesn't say is never shown in the app's currency: the record is read if it can be, and if not it reads "12.34, unknown currency", for people and agents, on screen, in the history, the audit log and exports. A new amount is refused until its currency is known.
- `min` and `max` are in the stored units; the field shows and words them in the unit people type ("Enter 1 or more."). More decimals than the currency has are an error (`issues.decimals`), never rounded.
- A filter or a metric covers many records, so a currency that depends on the record can't be asked for: a filter reads in the app's, or its own `currency`, and `defineMetric` throws until it's given one. Filter it to the records in that currency.
- `fmt.currency(1234, "EUR", { minorUnits: true })` prints an amount of your own, and `amountText(fmt, field, value, row)` one as a block does. The blocks convert between stored minor units and typed amounts for records, filters and form values, and check typed amounts against a schema of stored ones.

<!-- reference . money -->

```ts
/**
 * A stored number as text: money in its currency, read from `row` and `record` where it's a function, and a plain
 * number for one of kind `number`. An amount in minor units prints every decimal its currency has. One whose currency
 * the record doesn't say is its stored number and says so: "1,234 in minor units, unknown currency".
 */
declare function amountText(
  fmt: AmountFormatter,
  amount: Amount & AmountKind,
  value: number,
  row?: unknown,
  record?: unknown,
): string

/**
 * The currency money is in: an ISO 4217 code (`USD`) or a function of the record, for rows in different currencies:
 * `(order) => order.currency`. For a line, the second argument is the record it's in. Answering nothing leaves the
 * amount in an unknown currency, which every surface says.
 */
type Currency<T = Values> = string | ((row: Partial<T>, record: Readonly<Values>) => string | null | undefined)

/** How a column, a field, a filter, a metric or a total says its number is money. */
type MoneyDef<T = Values> = {
  /** The ISO 4217 code, or a function of the record; the app's (`defineApp({ money })`) by default. */
  currency?: Currency<T>
  /**
   * The value is whole minor units, as many backends store money: 1234 is 12.34 €, and 1234 ¥. People and agents see
   * and type 12.34; the record, the schema, the URL and the request keep 1234. The decimals are the currency's.
   */
  minorUnits?: boolean
}

/** A resolved money value: what `currencyOf`, `shownAmount` and `storedAmount` read. */
type Amount = {
  readonly currency?: string | ((row: unknown, record?: unknown) => string | undefined) | undefined
  readonly minorUnits?: boolean | undefined
  /** The path its currency is read at, to say which one is missing: `invoice.currency`. */
  readonly currencyField?: string | undefined
}

/** The currency of an amount in `row`, a line of `record` or the record itself. */
declare function currencyOf({ currency }: Amount, row?: unknown, record?: unknown): string | undefined

/** How the app keeps money. */
type AppMoney = {
  /** An ISO 4217 code. */
  readonly currency: string
  readonly units: MoneyUnits
}
```

<!-- /reference -->

## 9. Actions

### 9.1 `defineAction`

An action is anything a person or an agent does to records beyond create, update and delete: mark an order paid, block a customer, issue an invoice. One definition gives the row menu entry, the bulk bar's button, the palette command, the record page's button, its confirmation, its feedback and the agent's tool.

```tsx
import { defineAction, defineBulkAction, defineValues, defineWords } from "@eskais/app-sdk"

import { choice, money } from "@/components/ui/fields"

export const refundReason = defineValues({ damaged: "Damaged", late: "Late", other: "Another reason" })

const words = defineWords("refund-order", {
  overTotal: "More than the order's total.",
  refunded: "Refunded order {number}.",
})

export const refundOrder = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: money({ label: "Amount", required: true, min: 1 }),
    reason: choice(refundReason, { label: "Reason", required: true }),
  },
  defaults: (row) => ({ amount: row.total }),
  check: ({ amount }, { row }) => (amount > row.total ? { amount: words.overTotal } : undefined),
  can: ({ row }) => row?.can?.refund,
  request: { path: "{id}/refund" },
  success: (_result, { row }) => words.refunded({ number: row.number }),
})

export const markOrderPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  can: ({ row }) =>
    row === undefined ||
    row.status === orderStatus.values.pending || { allowed: false, reason: "Only a pending order." },
  each: (row, _input, context) => orders.service.update(row.id, { status: orderStatus.values.paid }, context),
  optimistic: (row) => ({ ...row, status: orderStatus.values.paid }),
  invalidates: [customers, ["revenue"]],
  success: "Marked as paid.",
})
```

- `defineAction(resource, options)` declares an action on a resource's rows; `defineAction(options)` one of no resource, which is global. The row type comes from the resource: nothing to annotate. Before the app has resources, a row action names its row type with `defineAction<Order>()({ id, run: (row, input) => … })`, nothing of which runs, or takes the row's Zod or Standard Schema in place of the resource, `defineAction(orderSchema, { id, run: (row, input) => … })`. Neither takes a `request` (a type error): it is sent through a resource's service.
- `id` is stable: the agents' tool name and, past the resource's key, the row's `can` that answers for it.
- `label`, and a `confirm`'s `title`, `description`, `confirmLabel` and `cancelLabel`, may be a function of the row (and the locale) that returns a string or a message. A selection or a global target calls it with `undefined`, so read the row with `?.`.
- `can({ has, user, row })` says whether the person may run it ([5.3](#53-who-may-permissions-me-and-can)): `true`, `false` (off, with the catalog's `notAllowed`), `{ allowed: false, reason }` (off, with that reason; `row?.can?.refund` from the backend is one) or `Hidden` (not rendered, and `useAction(…).visible` is `false`: its `props` carry `hidden`). A global action's `can` gets no `row`; a row action asked with no row (a header button) keeps what it decides without reading the row and is `unknown` otherwise ([5.3](#53-who-may-permissions-me-and-can)). `app.as(user).check(action, { on })` answers a `Decision`, synchronously; in React `useAction(action, { on })` gives it as `decision`.
- `scope` says where it shows: `ActionScope.row` or `ActionScope.global`. Default `row` with a resource, `global` without. It decides what `run` gets first: the row for `row`, nothing for `global`. An action on a selection is a `defineBulkAction` ([9.2](#92-bulk-actions)), never a scope.
- `run(row, input, context)` (`run(input, context)`) gets the input and a context with the signal, the session and the submit's `idempotencyKey`. `input` is what it asks: fields, as a resource's, or a Standard Schema. `defaults` is what its form opens with, `check(input, { row })` its rules over several fields or the row, and `hidden` leaves a field out as the values change. Instead of `run`, `request: { path: "{id}/approve" }` sends the call through the resource's service, with its headers, tenant, version, retries and errors. `undo` takes the same leading arguments as `run`.
- `success` words its done notice and `error` its failure: a text, `false` for none, or a function of the result and `{ row, input, navigate, run }`; `error` may be keyed by HTTP status or backend code, the code first ([4.2](#42-wording-and-feedback)). Where they show is the app's (`defineApp({ feedback })`); a screen reacts with `onSuccess` and `onError`. Everything is inferred from `input` and `request.returns`, a schema of the answer.
- `confirm: true`, or `{ title, description, tone, confirmLabel, cancelLabel }`, asks first; `tone: Tone.destructive` makes it `destructive`, with `data-agent-confirm` on its button.
- `optimistic(row, input)` shows the change in every cached copy while `run` goes, and puts it back if it fails. `undo(row, result, context)` offers Undo after it. Its resource, the resources showing it through a relation and `invalidates` (resources, or query keys of your own like `["revenue"]`) refresh after a run.
- `concurrency` is per caller (the session's tenant, user and agent): while one of a caller's runs goes, the same call again joins it and another is refused (`Concurrency.block`, the default), aborts the first (`switch`) or waits (`queue`). Another person's run is never held up. `action.running({ session })` says whether that caller's run is in flight.
- `idempotency`: never retried by default; `Idempotency.idempotent` retries, and `Idempotency.key` retries with one `idempotencyKey` per submit.

<!-- reference . action -->

```ts
/** What an action field's `hidden` is asked besides the form's values. */
type ActionFieldContext<T> = {
  row: T | undefined
  session: Session | undefined
}

/** Every row a list's filter and search match, but the ones taken out: `view.selection.on(rows)` with all selected. */
type SelectedQuery = Extract<
  ActionTarget<never>,
  {
    kind: typeof TargetKind.query
  }
>

/**
 * What a hook, a block or a run acts on: a row, rows, or `view.selection.on(rows)`; nothing for a global action or a
 * header button.
 */
type ActionOn<T> = T | readonly T[] | SelectedQuery | undefined

type ActionConfirm = {
  title?: string
  description?: string
  tone?: ToneName
  confirmLabel?: string
  cancelLabel?: string
}

/**
 * A string, a message, or a function of the row it's shown for (and the locale it's worded in) that returns one:
 * `(row) => (row?.active ? msg("…deactivate") : msg("…activate"))`. A target with no row (a bulk or global one) calls
 * it with `undefined`.
 */
type ActionText<T> = string | MessageRef | ((row: T | undefined, locale: Locale) => string | MessageRef)

type ActionConfirmDef<T = unknown, S = RunScope> = {
  title?: ConfirmText<T, S>
  description?: ConfirmText<T, S>
  tone?: ToneName
  confirmLabel?: ConfirmText<T, S>
  /** The button that backs out: "Keep order". The catalog's `cancel` by default. */
  cancelLabel?: ConfirmText<T, S>
}

/**
 * What an action does: a `run` of its own, which gets the row (the rows for a bulk one, nothing for a global one), the
 * input and the call's context; or the `request` its backend has an endpoint for, `{ path: "{id}/approve" }`, sent
 * through the resource's service with the headers, tenant, version, retries and errors of its other calls.
 */
type ActionWork<T, I, R, S = RunScope> =
  | {
      run: (...args: [...ActionTargetArgs<T, S>, input: I, context: CallContext]) => Promise<R>
      request?: undefined
    }
  | {
      request: ActionRequest<T, I, R>
      run?: undefined
    }

/** An action's `defaults` as the package keeps them, whatever its input. */
type ActionDefaults<T> =
  | Readonly<Record<string, unknown>>
  | {
      defaults(row: T | undefined, session: Session | undefined): Readonly<Record<string, unknown>>
    }["defaults"]

/** What `defineAction` takes: its declarations, and its `run` or `request`. */
type ActionOptions<
  T,
  In,
  R,
  E extends string | number = never,
  S = RunScope,
  H extends PropertyKey = never,
> = ActionAsks<T, In, S, H> & ActionBase<T, InputOf<In, H>, R, E, S> & ActionWork<T, InputOf<In, H>, R, S>

/**
 * It runs on one row and on a selection. Each row gets its own `each`, or its own `request` when its path names the
 * record (`{id}/close`); a `request` whose path doesn't (`bulk-close`) is sent once with every id, as `batch` sends every
 * row in one call, and answers which of them it didn't change.
 */
type BulkActionOptions<T, In, E extends string | number = never, H extends PropertyKey = never> = ActionAsks<
  T,
  In,
  BulkScope,
  H
> &
  BulkWork<T, InputOf<In, H>, E>

/** A notice's words: a string, a message (`msg("orders.refunded")`), or `false` for no notice. */
type OutcomeText = string | MessageRef | false

/** Runs another action from a `success` or `error`, through its own path: its `can`, form, confirmation and agent policy. */
type OutcomeRun = (
  action: AnyAction,
  options?: {
    on?: ActionOn<unknown>
    input?: unknown
  },
) => void

/**
 * What a `success` or `error` function gets beside the value: the row it ran on (none for a global action), its input,
 * and the screen's ways on, `navigate` through the app's router and `run` for another action.
 */
type OutcomeContext<T, I, S> = OutcomeRow<T, S> & {
  readonly input: I
  readonly navigate: (to: string) => void
  readonly run: OutcomeRun
}

/** Words for a run's end: a text, `false` for none, or a function of the value and the context that returns one. */
type OutcomeReply<V, T, I, S> = OutcomeText | ((value: V, context: OutcomeContext<T, I, S>) => OutcomeText)

/**
 * What an action says when it fails: one reply for every error, or one per HTTP status (`409`) or backend code
 * (`overTotal`), each a `reason` of `run`'s result. The code wins over the status.
 */
type ActionErrorReplies<E extends string | number, T, I, S> =
  | OutcomeReply<AppError, T, I, S>
  | ([E] extends [never]
      ? {
          readonly [status: number]: OutcomeReply<AppError, T, I, S>
        } & {
          readonly [name: `${Letter}${string}`]: NameTheErrorKeys
        }
      : {
          readonly [K in E]: OutcomeReply<AppError, T, I, S>
        })

/** How a run's end shows when its action says nothing of its own: its words and where. */
type FeedbackPolicy = {
  message?: Text
  place?: FeedbackPlace
}

/** `defineApp`'s `feedback`: the catalog's `done` and `failed` as toasts by default. */
type AppFeedback = {
  success?: FeedbackPolicy
  error?: FeedbackPolicy
}

/** What a `request`'s `body` is written from, besides the input. */
type ActionRequestCall<T> = {
  readonly target: ActionTarget<T>
  /** The row it runs on; `undefined` for a bulk or global action. */
  readonly row: T | undefined
  /** The ids of the target's rows. */
  readonly ids: readonly unknown[]
}

/** One of the backend's own endpoints, under a record or the collection, instead of a `run`. */
type ActionRequest<T, I, R, Call = ActionRequestCall<T>> = {
  /**
   * After the base of the resource's service, `"{id}/approve"` or `"bulk-assign"`; with a leading `/`, the whole path.
   * `{id}` is the record's; another `{name}` comes from the input, which then leaves it out of the body, or the row.
   */
  path: string
  /** Default `HttpMethod.post`. */
  method?: Exclude<HttpMethod, typeof HttpMethod.get>
  /**
   * Values sent beside the input, `{ verdict: "approved" }`, or a function that writes the whole body. By default the
   * input, with the rows' `ids` when the path has no `{id}`, and no body for an action without input.
   */
  body?: Readonly<Record<string, unknown>> | BodyWriter<I, Call>
  /**
   * What it answers when it isn't the record as it is now: `z.object({ assigned: z.number() })`. Without it, an answer
   * that is the record goes to the cache and the record isn't read again; an empty one has it read.
   */
  returns?: StandardSchema<unknown, R>
}

type AnyActionRequest = ActionRequest<any, any, any>

/**
 * Why a run didn't give a value, besides the keys of the action's own `error`: `denied` by a check or a 403 (its `decision`,
 * `needs-approval` for an agent's step its person hasn't confirmed), `pending` when the backend took it to decide later (a 202),
 * `unreadable` when it did it and its answer isn't what `returns` says (never sent again; the rows are read again),
 * `invalid` input (its `fields`, worded by form path), `unexpected` for anything the action doesn't declare.
 */
declare const ActionFailure: {
  readonly denied: "denied"
  readonly pending: "pending"
  readonly unreadable: "unreadable"
  readonly invalid: "invalid"
  readonly unexpected: "unexpected"
}
type ActionFailure = (typeof ActionFailure)[keyof typeof ActionFailure]

/** A run that gave no value, by `reason`: a `switch` over it covers the keys of the action's own `error` too. */
type ActionFailed<E extends string | number = never> =
  | (Failed<typeof ActionFailure.denied> & {
      readonly decision: Refused
    })
  | Failed<typeof ActionFailure.pending>
  | Failed<typeof ActionFailure.unreadable>
  | (Failed<typeof ActionFailure.invalid> & {
      readonly fields: Readonly<Record<string, string>>
    })
  | Failed<typeof ActionFailure.unexpected>
  | ([E] extends [never] ? never : Failed<E>)

/** What `run` resolves with, never rejecting: `{ ok: true, value }`, or why not with its sentence. */
type ActionResult<R, E extends string | number = never> =
  | {
      readonly ok: true
      readonly value: R
    }
  | ActionFailed<E>

type ActionTarget<T> =
  | {
      kind: typeof TargetKind.none
    }
  | {
      kind: typeof TargetKind.row
      row: T
    }
  | {
      kind: typeof TargetKind.rows
      rows: readonly T[]
    }
  | {
      kind: typeof TargetKind.query
      filter: unknown
      search?: string | undefined
      except: readonly unknown[]
      /** How many rows match, when the list knows: a confirmation or success message gets it as `{count}`. */
      count?: number | undefined
    }

type AnyAction = Action<any, any, any, any, any>

/**
 * `notAllowed` words a refusal of `check` when the session gives none. `approved` runs it without asking the session:
 * a person approved the call after the requester's check passed. */
type ActionRunOptions = RunOptions & {
  notAllowed?: string | undefined
  approved?: boolean | undefined
}

/** `F` is its `input`'s fields, by which a translation words them. */
type Action<T = unknown, I = void, R = unknown, E extends string | number = never, F = unknown> = {
  readonly id: string
  /** Its label and its fields', in the source language: what `translate` words in another. */
  readonly "~words": ActionWords<F, E>
  readonly "~catalog": CatalogPlace
  /** Carried by type only. */
  readonly "~types"?: {
    readonly row: T
    readonly input: I
    readonly result: R
  }
  /** What it declared, with its resource, and its `run` and `undo` over the target the package hands them. */
  readonly options: ActionSpec<T, I, R>
  /** The keys of its `error`, each `run`'s `reason` for it: `approveProject.errors.quotaExceeded`. */
  readonly errors: {
    readonly [K in E]: K
  }
  /** `labelFor(undefined)`. */
  readonly label: string
  /** The label for `row`: `label` as a function of the row, else the same for every row. */
  labelFor(row: T | undefined): string
  readonly description: string | undefined
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Action<T, I, R, E, F>
  /** `error` with the key of its own `error` it matches, by code, else status: `run`'s `reason`. */
  failureOf(error: AppError): AppError
  /** Its resource and `invalidates`. */
  refreshes(): readonly Invalidated[]
  /** Its `success` for this run, `false` for no notice, `undefined` for the app's words. Never throws. */
  successWords(result: R, screen: OutcomeScreen): string | false | undefined
  /** Its `error` reply for this error, as `successWords`. */
  errorWords(error: AppError, screen: OutcomeScreen): string | false | undefined
  /** The `request` it sends, or the one each of its rows does. */
  readonly request: AnyActionRequest | undefined
  /** `row` or `global`; a bulk action's is `row`. */
  readonly scope: ActionScope
  /** Whether it also runs on a selection: `defineBulkAction`'s. */
  readonly bulk: boolean
  readonly destructive: boolean
  /** What an agent may do with it: its `agent`, else `ask` when it confirms; `undefined` runs like a press. */
  readonly agent: AgentPolicy | undefined
  readonly confirm: ActionConfirm | undefined
  /** `confirm` worded for this target: a message in it gets `{ count }`, as `success` does ("Close 3 tickets?"). */
  confirmFor(target: ActionTarget<T>): ActionConfirm | undefined
  [actionCheck](target: ActionTarget<T>, context?: CheckContext): Decision
  /**
   * Whether it's shown for the target: its `can` doesn't answer `Hidden` for one of its rows at least, or for no target;
   * always for a query, whose rows aren't read. A check refuses a row it's hidden for.
   */
  visibleFor(target: ActionTarget<T>, context?: CheckContext): boolean
  parseInput(input: unknown): Promise<I>
  /** What its `check` says of `input` on `target` and the `required` fields it lacks while they show, worded, by field. */
  problemsOf(input: unknown, target: ActionTarget<T>, session?: Session): Readonly<Record<string, string>>
  /** `input` as it's sent on `target`: without the fields its rules hide for these values. */
  sentInput(input: unknown, target: ActionTarget<T>, session?: Session): unknown
  /** Its work alone, without the input's parsing, the checks, the confirmation or the audit: `app.as(user).run` is the way in. */
  readonly [actionCall]: (target: ActionTarget<T>, input: I, options?: ActionRunOptions) => Promise<R>
  readonly [actionFlights]: Map<string, Flight<R>>
  /** Whether a run is in flight: `session`'s own, or anyone's without one. */
  running(context?: { session?: Session | undefined }): boolean
  countOf(target: ActionTarget<T>): number | undefined
  rowsOf(target: ActionTarget<T>): readonly T[]
}

/**
 * An action on a row of a resource: its `run` gets the row (nothing with `ActionScope.global`), the input and the
 * call's context; or it sends a `request` through the resource's service. Before the app has resources, a schema of
 * its rows goes first, with a `run` of its own. One on a selection is `defineBulkAction`.
 */
declare function defineAction<
  T,
  const In = void,
  R = unknown,
  E extends string | number = never,
  const S extends ActionScope = typeof ActionScope.row,
  Rows extends RowsOf<T> = RowsOf<T>,
  const H extends PropertyKey = never,
>(
  rows: Rows & RowsOf<T>,
  options: ActionOptions<T, In, R, E, S, H> & RowsWork<Rows> & NeedsMatch<InputFields<In>>,
): Action<T, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>>
/** An action of no resource, a command: its `run` gets the input and the call's context. */
declare function defineAction<
  const In = void,
  R = unknown,
  E extends string | number = never,
  const H extends PropertyKey = never,
>(
  options: ActionOptions<undefined, In, R, E, typeof ActionScope.global, H> & NeedsMatch<InputFields<In>>,
): Action<undefined, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>>
/**
 * An action on rows of type `T` that the app reads its own way, with no resource or schema: `defineAction<Order>()({
 * id, run: (order) => api.cancel(order.id) })`. Nothing of it runs to name the type.
 */
declare function defineAction<T>(): RowAction<T>

/**
 * An action on one row and on a selection of a resource, by `each` row, one `batch` or a `request`: resolves with the
 * rows it changed and the ones it didn't, with their reasons, instead of rejecting whole. A schema of the rows goes
 * first before the app has resources, with `each` or `batch`.
 */
declare function defineBulkAction<
  T,
  const In = void,
  E extends string | number = never,
  Rows extends RowsOf<T> = RowsOf<T>,
  const H extends PropertyKey = never,
>(
  rows: Rows & RowsOf<T>,
  options: BulkActionOptions<T, In, E, H> & RowsWork<Rows> & NeedsMatch<InputFields<In>>,
): Action<T, InputOf<In, H>, BulkResult<T>, E, InputFields<In>>
/**
 * A bulk action on rows of type `T` that the app reads its own way, with no resource or schema:
 * `defineBulkAction<Invoice>()({ id, batch: (rows) => api.pay(rows.map((row) => row.id)) })`.
 */
declare function defineBulkAction<T>(): BulkRowAction<T>

type BulkFailure<T> = {
  row: T
  error: ServiceError & {
    reason: ErrorReason
  }
}

/** Pass `idempotencyKey` back when retrying the failed rows, so each row keeps its key. */
type BulkResult<T> = {
  succeeded: readonly T[]
  failed: readonly BulkFailure<T>[]
  idempotencyKey?: string | undefined
}

/**
 * What a bulk action's `batch` answers. Each row of `failed` failed alone: its `error` is classified like a thrown one,
 * and a string is the server's own sentence, a `conflict` with it as the `serverMessage`. `succeeded` is the other rows
 * unless given, as the records the server sent back.
 */
type BulkBatchAnswer<T> = {
  succeeded?: readonly T[] | undefined
  failed?:
    | readonly {
        row: T
        error: unknown
      }[]
    | undefined
}
```

<!-- /reference -->

### 9.2 Bulk actions

`defineBulkAction` runs an action row by row and resolves with what changed and what didn't, instead of failing whole.

```tsx
import { defineBulkAction, Idempotency } from "@eskais/app-sdk"

import { Tone } from "@/lib/tone"

export const cancelOrders = defineBulkAction(orders, {
  id: "orders.cancel",
  idempotency: Idempotency.idempotent,
  confirm: { tone: Tone.destructive, title: "Cancel this order?" },
  each: (row, _input, context) => orders.service.update(row.id, { status: orderStatus.values.cancelled }, context),
  parallel: 4,
})
```

- It runs on one row (the row menu, the record page) and on a selection (the selection bar, a select-all by query, read first), with one of three:
  - `each(row, input, context)` for every row, `parallel` at a time (default 4);
  - `batch(rows, input, context)`, one call for every row, answering `{ succeeded?, failed? }` (each failed row with its reason) or nothing when every row succeeded;
  - `request`: a path that names the record (`{id}/cancel`) goes once per row; one that doesn't (`bulk-cancel`) goes once with every id, and its answer is read as `batch`'s.
- It resolves with a `BulkResult`: `succeeded`, `failed` (each row with its classified error and reason) and the `idempotencyKey` it used; `success` and `undo` get it. `useBulkAction(action).retryFailed()` runs it again on the rows that failed.
- A backend with one bulk endpoint is a `request` with a path that doesn't name the record: `defineBulkAction(tickets, { id: "tickets.close", request: { path: "bulk-close" } })`. Use `batch` when the call is code of your own.
- The selection bar, the row menu, ⌘K and agents read `action.bulk`: a `defineAction` never shows in the selection bar.

### 9.3 Running actions from React

`useAction(action, { on })` runs an action on a row, its rows or a list's selection (`view.selection.on(rows)`) through the `DataLayer`'s session and error policy, or outside one with `{ as: app.as(user) }`:

```tsx
import { useAction } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

function MarkPaid({ order }: { order: Order }) {
  const markPaid = useAction(markOrderPaid, { on: order })
  return (
    <Button {...markPaid.props} onClick={() => void markPaid.run()}>
      {markOrderPaid.label}
    </Button>
  )
}
```

- `run(input)` never rejects: it resolves to `{ ok: true, value }`, or to `{ ok: false, reason, message }`, `reason` being `ActionFailure.denied`, `pending`, `unreadable`, `invalid`, `unexpected` or a key of the action's `error`. The state keeps the failure in `error` and `errorText`, and shows it where `defineErrors` places it: a toast by default, the hook's `errorText` alone when its place is `inline`. `onSuccess({ action, id, result, is })` and `onError({ action, id, error })` see each end.
- The state has `status`, `isPending`, `decision` (what `app.as(user).check` answers), `result`, `error`, `errorText`, `feedback` and `reset()`. `props` goes on the button: off, with the reason, while it's denied or running; a `can` that answers `Hidden` gives a `denied` decision with the code `unavailable`, and the blocks leave the control out (`action.visibleFor(target, { session })`).
- `useActionDialog(action, { on, closeOnSuccess, onSuccess })` keeps the error inside the dialog, closes on success and refreshes what the action refreshes; its `run(input)` resolves the same result.
- `useBulkAction(action, { selection })` runs a bulk action: the rows that failed stay selected, and `retryFailed()` runs them again, each with its own key.
- `useRowActions`, `useBulkActions` and `useToolbarActions` list a part's actions with their state, as the blocks draw them. `useErrorText()` words an `AppError` in the `DataLayer`'s language.

<!-- reference /react use-action -->

```ts
type ActionRunArgs<I> = undefined extends I
  ? [input?: I, options?: ActionSubmitOptions]
  : [input: I, options?: ActionSubmitOptions]

type ActionState<R, I = unknown, E extends string | number = never> = {
  /**
   * Runs it through the one path (its input, the checks, concurrency, audit) and never rejects: `{ ok: true,
   * value }`, or `{ ok: false, reason, message }`, the failure also in `error` and `errorText`. Its success shows as a
   * toast and a failure at its place (`page`: the `FeedbackRegion`), each worded by its `success` and `error`. While a `block` action runs, the
   * same call again joins it and another target, input or session is refused.
   */
  run(...args: ActionRunArgs<I>): Promise<ActionResult<R, E>>
  status: ActionStatus
  isPending: boolean
  decision: Decision
  /** Why it can't run now; `undefined` when it can. */
  reason: string | undefined
  /** `false` when its `can` answers `Hidden` for this target: leave its control out (`props` carries `hidden`). */
  visible: boolean
  error: AppError | undefined
  errorText: string | undefined
  /** Where its failure shows: its code's `place`, its reason's, or a toast. */
  place: FeedbackPlace | undefined
  result: R | undefined
  /** Forgets the last result and error. */
  reset(): void
  /**
   * For its button: off while it can't run or runs, with why as its `title`, and run with the `input` given to
   * `useAction`. A press of one that confirms asks first in the `NavDialogs`, and with none on the page fails with why,
   * as a toast and to an agent; one an agent asks its person for (`agent: AgentPolicy.ask`) carries `data-agent-confirm`.
   */
  props: ActionButtonProps
}

declare function useErrorText(): (error: AppError) => string

type UseActionOptions<T, I = unknown, R = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** What `props` runs it with: the one at the press, through the same confirmation as without one. */
  input?: I
  /**
   * Called after each run of this hook that went through, with `{ action, id, result, is }` as every hook's
   * `onSuccess`: the place to save a file it made.
   */
  onSuccess?: ((done: ActionDone<Action<T, I, R>>) => void) | undefined
  /** Called after each run of this hook that failed, with `{ action, id, error }`; a 202 isn't one. */
  onError?: ((failed: ActionErrorEvent<Action<T, I, R>>) => void) | undefined
  /** Who runs it outside a `DataLayer`, `app.as(user)`, as `useActionForm`'s `as`: the hook then needs no providers. */
  as?: Session | undefined
}

declare function useAction<T, I, R, E extends string | number = never>(
  source: Action<T, I, R, E>,
  options?: UseActionOptions<NoInfer<T>, NoInfer<I>, NoInfer<R>>,
): ActionState<R, I, E>
```

<!-- /reference -->

<!-- reference /react use-action-dialog -->

```ts
type UseActionDialogOptions<R, T = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** Closes once it succeeds; `true` by default. A failure always keeps it open, with the error inside. */
  closeOnSuccess?: boolean
  /** The result and the action's `success` message for it, in the `DataLayer`'s language, as `useActionForm` gives. */
  onSuccess?: (result: R, message: string | undefined) => void
}

type ActionDialogState<R, E extends string | number = never, I = unknown> = Omit<
  ActionState<R, I, E>,
  "run" | "props"
> & {
  open: boolean
  /** Opens or closes it; closing forgets the error, and a run still going finishes on its own. */
  setOpen(open: boolean): void
  /**
   * A second press while it runs gets the same promise; the next run of the same input keeps its idempotency key.
   * Never rejects: `{ ok: true, value }`, or why not, the error staying inside the dialog.
   */
  run(...input: InputArgs<I>): Promise<ActionResult<R, E>>
  /** For the button that opens it: off while the checks refuse it, busy while it runs. */
  props: ActionButtonProps
}

/** The error stays in the dialog rather than a toast; on success it closes and the action's `invalidates` refresh. */
declare function useActionDialog<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  { on, closeOnSuccess, onSuccess }?: UseActionDialogOptions<R, NoInfer<T>>,
): ActionDialogState<R, E, I>
```

<!-- /reference -->

<!-- reference /react use-bulk-action -->

```ts
type UseBulkActionOptions = {
  selection?: BulkSelection | undefined
}

type BulkActionState<T, E extends string | number = never, I = unknown> = Omit<
  ActionState<BulkResult<T>, I, E>,
  "run" | "props"
> & {
  /**
   * Runs it on `on`, rows or `view.selection.on(rows)`; the rows that failed stay selected, the others leave the
   * selection. Never rejects.
   */
  run(on: ActionOn<T>, ...input: InputArgs<I>): Promise<ActionResult<BulkResult<T>, E>>
  /** Runs it on the failed rows only, each with its own idempotency key; with none, runs nothing. Never rejects. */
  retryFailed(...input: InputArgs<I>): Promise<ActionResult<BulkResult<T>, E>>
  failed: BulkResult<T>["failed"]
}

declare function useBulkAction<T, I, E extends string | number = never>(
  action: Action<T, I, BulkResult<T>, E>,
  options?: UseBulkActionOptions,
): BulkActionState<T, E, I>
```

<!-- /reference -->

<!-- reference /react use-row-actions -->

```ts
/** Where open and edit go, history, how a notice shows, and what the screen changes of its actions' behaviour. */
type RowActionsOptions<T = never, E extends ActionEntryLike = never> = ActionOverrides & {
  /** Lists Open, which calls it. */
  onOpen?: ((row: T) => void) | undefined
  /** Lists Edit, which calls it. */
  onEdit?: ((row: T) => void) | undefined
  /** Lists "View history" for a resource with `audit.history`. Default true. */
  history?: boolean | undefined
  /** Lists Delete, when the service can and `can` doesn't answer `Hidden`. Default true. */
  remove?: boolean | undefined
  /** Shows a run's notice: the app's toast. */
  notify?: Notify | undefined
  /** After one of `actions` succeeded: which one with its result, which `is(action)` narrows. */
  onSuccess?: ((done: ActionDone<E>) => void) | undefined
  /** After one of `actions` failed: which one, with the error. */
  onError?: ((failed: ActionErrorEvent<E>) => void) | undefined
  /** After the row is removed, from the confirmation or at once. */
  onRemoved?: (() => void) | undefined
}

type RowActions<E extends ActionEntryLike> = {
  /** The menu's name: "Actions for Ada Lovelace". */
  label: string
  /** Open, edit, the app's actions, history, the destructive ones and remove, in that order. */
  items: ActionItem<E>[]
  /** The resource's own items, when listed: the same objects as in `items`. */
  open: ActionItem<E> | undefined
  edit: ActionItem<E> | undefined
  history: ActionItem<E> | undefined
  remove: ActionItem<E> | undefined
  /** The item whose dialog is open: an app action that confirms or takes input, history or remove. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
  removal: RemovalConfirm
}

/**
 * A row's items: what the row can't do now is off with why, and what doesn't apply (an edit the service can't make,
 * history a resource doesn't keep) isn't listed. An app action that runs at once runs with its notice and Undo; one
 * that confirms or takes input becomes `opened`, for the part's dialog.
 */
declare function useRowActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  row: T,
  actions?: readonly E[],
  overrides?: RowActionsOptions<T, E>,
): RowActions<E>
```

<!-- /reference -->

<!-- reference /react use-bulk-actions -->

```ts
type BulkActionsOptions<E extends ActionEntryLike = never> = ActionOverrides &
  Pick<RowActionsOptions<never, E>, "notify" | "onSuccess" | "onError"> & {
    /** How many rows match the list, for "select all that match" and a confirmation's `{count}`. */
    total?: number | undefined
    /** Lists Delete, when the service can and `can` doesn't answer `Hidden`. Default true. */
    remove?: boolean | undefined
  }

type BulkActions<E extends ActionEntryLike> = {
  /** How many rows are selected: all that match when the selection is a query. */
  count: number
  /** Whether the selection is every row that matches the list rather than rows by id. */
  allMatching: boolean
  /** The app's bulk actions, the destructive ones last, then remove. */
  items: ActionItem<E>[]
  /** The item whose dialog is open. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result: the rows that failed stay selected. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
  /** What the app's actions run on: the selected rows, or the list's query with its count. */
  on: ActionOn<unknown>
  removal: RemovalConfirm
}

/**
 * The selection's items: the app's bulk actions and remove, each off with why while nothing is selected or the
 * session can't. After a run the rows that failed stay selected and the others leave the selection.
 */
declare function useBulkActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  view: View<T, F, Id>,
  rows: readonly T[],
  actions?: readonly E[],
  options?: BulkActionsOptions<E>,
): BulkActions<E>
```

<!-- /reference -->

<!-- reference /react use-toolbar-actions -->

```ts
type ToolbarActionsOptions<E extends ActionEntryLike = never> = ActionOverrides &
  Pick<RowActionsOptions<never, E>, "notify" | "onSuccess" | "onError"> & {
    /** Lists Create, which calls it. */
    onCreate?: (() => void) | undefined
  }

type ToolbarActions<E extends ActionEntryLike> = {
  /** Create, then the app's global actions. */
  items: ActionItem<E>[]
  /** Create, when listed. */
  create: ActionItem<E> | undefined
  /** The app's global actions. */
  actions: ActionItem<E>[]
  /** The app's action whose dialog is open. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
}

/** A resource's page items: Create, off with why when the session can't, and the app's global actions. */
declare function useToolbarActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  actions?: readonly E[],
  options?: ToolbarActionsOptions<E>,
): ToolbarActions<E>
```

<!-- /reference -->

<!-- reference /react use-noticed-action -->

```ts
type NoticedActionOptions<T = unknown, R = unknown> = {
  /** The row, the rows or a list's selection it runs on; nothing for a global action. */
  on?: ActionOn<T>
  /** Shows a run's notice: the app's toast. */
  notify: Notify
  /** Shows an error whose feedback is a dialog; a notice without it. */
  showDialog?: ((error: AppError, title: string | undefined) => void) | undefined
  /** Called after each run that went through, a retry from its notice too, with `{ action, id, result, is }`. */
  onSuccess?: ((done: ActionDone<Action<T, unknown, R>>) => void) | undefined
  /** Called after each run that failed, with `{ action, id, error }`; a 202 isn't one. */
  onError?: ((failed: ActionErrorEvent<Action<T, unknown, R>>) => void) | undefined
  /** What the screen changes of its success notice, Undo and optimistic change. */
  overrides?: ActionOverrides | undefined
}

type NoticedActionState<R = unknown, I = unknown, E extends string | number = never> = Omit<
  ActionState<R, I, E>,
  "run"
> & {
  /** Runs it and tells the person how it ended; rejects with the failure, after its notice. */
  run: (input?: I) => Promise<R>
  /** For a dialog that shows the error itself: no notice for a failure, which rejects with its sentence. */
  runInDialog: (input?: I) => Promise<R>
  /**
   * Tells the person a run the dialog made is done, with Undo when it has one: `message` is the sentence the dialog
   * worked out, `false` for none; without it, the action's `success`.
   */
  announce: (result: R, message?: string | false) => void
}

/** `useAction` with what tells the person about a run: done with Undo, done for some rows with a retry, or failed. */
declare function useNoticedAction<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  { on, notify, showDialog, onSuccess, onError, overrides }: NoticedActionOptions<NoInfer<T>, NoInfer<R>>,
): NoticedActionState<R, I, E>
```

<!-- /reference -->

<!-- reference /react action-done -->

```ts
/** What a list of actions holds: an action, or an entry that carries one with its own form parts. */
type ActionEntryLike =
  | AnyAction
  | {
      readonly action: AnyAction
    }

/** What a list's `onSuccess` gets: the action that ran, its `id` and its result. `is(markPaid)` narrows `result`. */
type ActionDone<E> = DoneOf<E> & {
  is<A extends EntryAction<E>>(
    action: A,
  ): this is {
    readonly action: A
    readonly result: ResultOfAction<A>
  }
}

/** What a list's `onError` gets: the action that failed, its `id` and the error, classified. */
type ActionErrorEvent<E = AnyAction> = {
  readonly action: EntryAction<E>
  readonly id: string
  readonly error: AppError
}
```

<!-- /reference -->

<!-- reference /react action-items -->

```ts
/** Props for a button: spread them on it. */
type ActionButtonProps = {
  disabled: boolean
  /** Why it can't run now: the registry's `Button` shows it in a tooltip and stays focusable. */
  title?: string
  "aria-busy"?: true
  /** Set when its `can` answers `Hidden`: the button stays out of the page instead of showing off. */
  hidden?: true
  "data-agent-confirm"?: string
  /** Set for an action with `agent: AgentPolicy.never`: agents don't see it. */
  "data-agent-hidden"?: ""
  /** Returns the run when it runs at once, for a part that waits on it. */
  onClick: () => Promise<unknown> | undefined
}

/** Props for a menu item: spread them on it. `onSelect` returns the run when the item runs at once. */
type ActionMenuItemProps = {
  value: string
  disabled: boolean
  "data-agent-confirm"?: string
  "data-agent-hidden"?: ""
  onSelect: () => Promise<unknown> | undefined
}

/** One thing a part offers: its words, what the checks say, and the props that do it. */
type ActionItem<E extends ActionEntryLike = AnyAction> = {
  /** The action's id, or one of `ResourceItem`. */
  id: string
  label: string
  decision: Decision
  /** Why it can't run now; `undefined` when it can. */
  reason: string | undefined
  destructive: boolean
  /** The app's action, as the list gave it; `undefined` for the resource's own items. */
  entry: E | undefined
  /** For a button. */
  props: ActionButtonProps
  /** For a menu item. */
  itemProps: ActionMenuItemProps
}
```

<!-- /reference -->

<!-- reference /react action-notice -->

```ts
/**
 * Runs an action that takes no input on `on` (a row, rows or `view.selection.on(rows)`) and tells the person how it
 * ended, through the one path: `runActionNow(markPaid, { on: order, client, layer, notify })`. Never rejects:
 * `{ ok: true, value }`, or `{ ok: false, reason, message }` after its notice; `throwIfFailed` turns a failure into an
 * agent step's error.
 */
declare function runActionNow<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  options: RunNowOptions<NoInfer<T>, NoInfer<R>>,
): Promise<ActionResult<R, E>>
```

<!-- /reference -->

<!-- reference /react removal -->

```ts
/** What a part's own confirmation of a removal says and does. */
type RemovalConfirm = ConfirmWords & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What an agent's step asks its person before it removes. */
  agentConfirm: string
  /** Removes it and tells the person; rejects with the failure, for the dialog to show. */
  confirm: () => Promise<void>
}
```

<!-- /reference -->

<!-- reference /react use-selection -->

```ts
type UseSelectionOptions<Row> = {
  /** The row's id. Default its `id`. */
  id?: (row: Row) => RowId
}

/** The rows chosen among the ones given: for checkboxes of your own, a bulk action's target and its `selection`. */
type SelectionState<Row> = {
  /** The chosen ids, also those of rows no longer given (another page). */
  ids: readonly string[]
  /** The chosen rows among the ones given, in their order. */
  rows: readonly Row[]
  /** Every row given is chosen, and there is one. */
  all: boolean
  /** Some of the rows given are chosen, not all: the header checkbox's mixed state. */
  some: boolean
  has(row: Row): boolean
  toggle(row: Row): void
  /** Chooses every row given, or none when all of them are. */
  toggleAll(): void
  /** Chooses these ids alone: what a bulk action calls with the rows that failed. */
  select(ids: readonly RowId[]): void
  clear(): void
}

/**
 * The rows a person chose in a table of your own, with no `DataLayer` and no block: `toggle`, `toggleAll` and the
 * header's `all` and `some`. Its `select` is what `useBulkAction(action, { selection })` takes, so the rows that failed
 * stay chosen.
 */
declare function useSelection<
  Row extends {
    id: RowId
  },
>(rows: readonly Row[], options?: UseSelectionOptions<Row>): SelectionState<Row>
declare function useSelection<Row>(
  rows: readonly Row[],
  options: UseSelectionOptions<Row> & {
    id: (row: Row) => RowId
  },
): SelectionState<Row>
```

<!-- /reference -->

### 9.4 Forms bound to actions: `useActionForm`

A write that isn't a create or an update (invite a member, reply to a ticket, receive stock, cancel with a reason, change a password) is a `defineAction` with an `input` of fields. `useActionForm(action, { on, ...options })` is the form around it: the values pass each field's own rules and `check`, the server's field errors come back worded for each field, a partial answer keeps the form open with a retry, and success gives the action's sentence.

```tsx
import { useActionForm } from "@eskais/app-sdk/react"

const cancelBooking = defineAction(bookings, {
  id: "bookings.cancel",
  input: {
    reason: text({ label: "Reason", required: true }),
    scope: choice(cancelScopes, { label: "Cancel", required: true }),
  },
  run: (booking, input, context) => bookingService.cancel(booking.id, input, context),
  success: (result) => words.cancelled({ count: result.cancelled }),
})

const form = useActionForm(cancelBooking, {
  on: booking,
  partial: (answer) =>
    answer.error?.code === "series_conflict"
      ? {
          message: "Some dates are taken.",
          retry: { label: "Book the free ones", input: { skipConflicts: true } },
        }
      : undefined,
})
const outcome = await form.submit(values)
```

- `submit(values)` takes the values as the form holds them: the run parses them once. It never rejects. It resolves with `run`'s result and the form's words on top: `{ ok: true, value, message, partial }`, or `{ ok: false, reason, message, error, fields, root, partial }`, `reason` being `ActionFailure.denied` (with its `decision`), `pending` (the backend answered `202`), `invalid` (the field errors in `fields`), `unexpected` or one of the action's `errors`. `partial` keeps the form open. It keeps them in the state: `fieldErrors`, `rootError`, `message`, `partial` and `result`. A denied action fails at once with the reason as `rootError`, without running; a pending one keeps the form open with its reason as `rootError`.
- `fieldErrors` are the server's field errors, worded by `resources.<key>.errors.<field>.<code>` for the action's resource, else `errors.codes.<code>`, with `{field}` (`options.label`), the error's `params` and `options.values`; else the server's own message. `rootError` is everything else, worded by reason.
- `partial(answer)` turns an answer that isn't done, `{ result }` or `{ error }`, into `{ message, retry? }`; the form stays open, and `retry()` sends the last values again with `retry.input` over them. A bulk result with failures is partial by default ("3 done, 1 failed").
- `decision` and `isPending` drive the submit button, and `props` goes on it (off while denied or running); `reset()` forgets the errors, the sentence and the partial answer; `onSuccess(result, message)` runs once it's done.
- `fields` is the form's fields, those of the action's `input`, in the app's language.
- `on` is a row, rows or an `ActionTarget`. `as: app.as(user)` runs it as that user with the action's `can` and the app's audit; it needs no `DataLayer`, and then words it in the app's language and runs on the nearest `QueryClient` or its own.
- `useSelection(rows, { id })` is the selection of a table of your own: `ids` (kept across pages), `rows` among the ones given, `all` and `some` for the header's box, `has`, `toggle`, `toggleAll`, `clear`, and `select(ids)`, which `useBulkAction(action, { selection })` takes.

An action's `input` takes the fields a resource takes, so its form, its checks and its types come from them:

```tsx
import { defineAction, defineValues, msg, TextFormat } from "@eskais/app-sdk"

import { choice, text } from "@/components/ui/fields"

const inviteMember = defineAction({
  id: "members.invite",
  label: "Invite",
  input: {
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    role: choice(defineValues({ admin: "Admin", editor: "Editor" }), { label: "Role", required: true }),
    password: text({ label: "Password", format: TextFormat.password, minLength: 8, required: true }),
    passwordAgain: text({ label: "Repeat the password", format: TextFormat.password, transient: true }),
  },
  check: (values) => ({
    passwordAgain: values.passwordAgain === values.password ? undefined : msg("issues.mismatch"),
  }),
  run: (input, context) => memberService.invite(input, context),
})
```

- `transient: true` keeps a field out of what's sent. A field's `validate(value)` and the action's `check(values, { row })` run on submit and when a field loses focus, and a failure stops the submit with its message on the field, worded in the app's language. `submit(values)` does the same: it fails with those field errors without running, and drops the transient fields before `run`.

The `resource-action-form` block draws it: `<ActionForm action on defaults />` inline (the sentence shows under it and the defaults come back) and `<ActionFormDialog action on trigger />` in a dialog (it closes and toasts once done, and stays open on errors or a partial answer). `ResourceActionButton` uses `ActionFormDialog` for an action with `input`, so its fields get the server's errors too; its `fields` picks the input fields to show and `form` gives fields of its own, while its children stay the trigger's content. `ResourceRowActions` and `ResourceTable`'s `actions` take an action or `{ action, fields, form }`, so a row action opens its form with those fields.

<!-- reference /react use-action-form -->

```ts
type UseActionFormOptions<R, T = unknown> = {
  /** The row or rows it acts on, or `view.selection.on(rows)`; nothing for a global action. */
  on?: ActionOn<T>
  /** Who it runs as, with the app's audit: `app.as(user)`. Default the `DataLayer`'s session. */
  as?: Session | undefined
  /** An answer that isn't done keeps the form open with its message: a bulk result with failures by default. */
  partial?: (answer: ActionAnswer<R>) => PartialAnswer | undefined
  /** A field's label for `{field}` in a code's message. */
  label?: FieldLabel
  /** Values for a code's message the server doesn't send: a setting's maximum. */
  values?: FieldTextOptions["values"]
  /** After a submit that's done, with `{ action, id, result, is }`. */
  onSuccess?: (done: ActionDone<Action<T, unknown, R>>) => void
  /** After a submit that failed, with `{ action, id, error }`; a call the backend holds (its 202) isn't one. */
  onError?: (failed: ActionErrorEvent<Action<T, unknown, R>>) => void
}

type ActionFormState<R, E extends string | number = never> = {
  /** What the rules, the session and `can` say for the target. */
  decision: Decision
  /** The input's fields, in the app's language: the schema's with the action's `fields` over them. */
  fields: ResolvedField<Record<string, unknown>>[]
  isPending: boolean
  /** The last failure's field errors, worded by code, by form path. */
  fieldErrors: Record<string, string>
  /** The last failure's sentence for what isn't on a field. */
  rootError: string | undefined
  error: AppError | undefined
  /** The last success's sentence: the action's `success`. */
  message: string | undefined
  partial: ActionFormPartial | undefined
  result: R | undefined
  /** Never rejects: `run`'s result, `{ ok: true, value }` or why not with its `reason`, and the form's words. */
  submit: (values: unknown) => Promise<ActionFormResult<R, E>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry: () => Promise<ActionFormResult<R, E>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset(): void
  /** For its submit button: off while the checks refuse it, busy while it runs. */
  props: ActionSubmitProps
}

/** Props for a form's submit button: spread them on it. */
type ActionSubmitProps = {
  type: "submit"
  disabled: boolean
  "aria-busy"?: true
}

/**
 * A form bound to an action that isn't a create or an update: invite, reply, receive, cancel with a reason. Its input
 * schema checks the values, the server's field errors come back worded by code for each field, a partial answer keeps
 * it open with a retry, and success gives the action's sentence. Without a `DataLayer` it runs as `as`, in the app's
 * language, on the nearest `QueryClient` or its own.
 */
declare function useActionForm<T, I, R, E extends string | number = never>(
  given: Action<T, I, R, E>,
  options?: UseActionFormOptions<R, T>,
): ActionFormState<R, E>
```

<!-- /reference -->

<!-- reference /react action-form-result -->

```ts
/** A partial answer, worded. */
type ActionFormPartial = {
  message: string
  retryLabel: string | undefined
}

/**
 * What a submit resolves with, never rejecting: `run`'s result with the form's words on top. A success has the
 * action's `message`; a failure its `fields` and `root` as the form shows them. `partial` keeps the form open.
 */
type ActionFormResult<R, E extends string | number = never> =
  | {
      readonly ok: true
      readonly value: R
      readonly message: string | undefined
      readonly partial: ActionFormPartial | undefined
    }
  | (ActionFailed<E> &
      FormErrorTexts & {
        readonly partial: ActionFormPartial | undefined
      })
```

<!-- /reference -->

### 9.5 Workflows: `defineWorkflow`

A status field's states, transitions and guards, declared once. Each transition becomes a real `defineAction`, so `ResourceActionButton`, row menus, the palette and agents run it and refuse it with the reason, and the screens list only what the record can do now.

```ts
import { defineWorkflow } from "@eskais/app-sdk/features"
import { Tone } from "@/lib/tone"
import { z } from "zod"

export const orderWorkflow = defineWorkflow({
  resource: orders,
  field: "status",
  final: [orderStatus.values.shipped, orderStatus.values.cancelled],
  transitions: {
    approve: {
      from: [orderStatus.values.pending],
      to: orderStatus.values.paid,
      bulk: true,
      can: ({ row }) => row?.can?.approve,
      confirm: { title: "Approve this order?" },
      success: "Order approved.",
    },
    ship: { from: [orderStatus.values.paid], to: orderStatus.values.shipped },
    cancel: {
      from: [orderStatus.values.pending, orderStatus.values.paid],
      to: orderStatus.values.cancelled,
      input: { reason: text({ label: "Reason", required: true, minLength: 3 }) },
      confirm: { tone: Tone.destructive, title: "Cancel this order?" },
      run: (row, input, context) =>
        orders.service.update(row.id, { status: orderStatus.values.cancelled, cancelReason: input.reason }, context),
    },
  },
})
```

Put `orderWorkflow.all()` in the resource's `actions` (`actions: () => [...orderWorkflow.all()]`) so its record page, row menus and agents get every transition.

- **Actions.** `orderWorkflow.actions.cancel` is the action `orders.cancel`. Its label is `resources.<key>.actions.<transition>` in the locale, else "Move to <state>" (`workflow.to`). It runs on one row; `bulk: true` also offers it on a selection, each row moving on its own, and `input`, `confirm`, `can`, `invalidates`, `success`, `shortcut` and `idempotency` work as on `defineAction`.
- **Guards.** A transition is offered when the row's state is one of `from` and isn't `final`, and its `can({ has, user, row })` allows it: `({ has }) => has(Permission.ordersApprove)`, or the backend's `({ row }) => row?.can?.approve`. A wrong state shows the states' labels, "Move to received needs submitted, and this is draft." (`workflow.notFrom`), and a final one `workflow.final`. A refusal's reason may be a message. A guard blocks: a transition it refuses is never sent, and the backend checks the call again.
- **Writing.** Without `run`, a transition updates `field` to `to` with the row's version (`service.update(id, { status }, { version })`), retried as idempotent; every cached copy shows the new state while it runs. Its own `run(row, input, context)` gets the parsed input.
- **Input and confirmation.** A transition with `input` asks for it first: `ResourceActionButton` and `ResourceStatus` open a dialog with its fields. A destructive `confirm` makes it destructive, so its button, dialog and agent carry `data-agent-confirm`.
- **`move`.** `orderWorkflow.move` is `<resource>.set<Field>` (`orders.setStatus`): it takes `{ to, ...input }`, finds the allowed transition that reaches `to` and runs it with the rest as its input. What `checkMove` refuses it refuses too, with `ActionRefusedError` and nothing sent: an unknown state (`workflow.unknown`), the same state (`workflow.same`), a final one, one no transition reaches (`workflow.noPath`) and a transition's `can`. Agents and boards use it.
- **Free workflows.** Without `transitions`, every state goes to every other one, through one transition per state named by its value (`tasks.done`), except out of `final` states.
- **Reading.** `stateOf(row)`, `is(row, state)`, `label(row)` and `tone(row)` read the state; `steps(row, { session })` lists the transitions leaving it, each `{ id, action, to, label, toLabel, tone, decision, reason, destructive, asks }`; `checkMove(row, to, { session })` says whether any transition takes the row there. It speaks the app's language; `in(locale)` words all of it in another one.
- **React.** `useWorkflow(workflow, row)` gives `{ state, label, tone, steps, run }` in the `DataLayer`'s locale and session; `run(transition, input)` runs one through the cache; only what `has` refuses stops it first. The `resource-status` block draws it: `<ResourceStatus workflow={orderWorkflow} row={order} />` shows the state as a pill and the transitions as buttons (`transitions={StatusTransitions.menu}` lists them in a menu).
- **Boards.** A `Board` from `board` moves cards between lists named by the states; `accepts` asks the workflow and `onValueChange` runs `move`, so a drop the workflow doesn't offer never happens:

  ```tsx
  const session = useSession()
  const lists = Object.fromEntries(orderStatus.list.map((state) => [state, rows.filter((row) => row.status === state).map((row) => String(row.id))]))
  const rowOf = (key: string) => rows.find((row) => String(row.id) === key)!

  <Board
    aria-label="Orders by status"
    value={lists}
    accepts={(key, to) => orderWorkflow.checkMove(rowOf(key), to, { session }).kind === DecisionKind.allowed}
    onValueChange={(_lists, move) => void run(orderWorkflow.move, rowOf(move.key), { to: move.to })}
  >
    {orderStatus.list.map((state) => <BoardColumn key={state} value={state} title={orderStatus.label(state)}>{(key) => <OrderCard order={rowOf(key)} />}</BoardColumn>)}
  </Board>
  ```

  Here `run` is `useAction(orderWorkflow.move).run` with the row as `target`; a transition with input needs its dialog, so a board only drops on transitions without one.

<!-- reference /features workflow -->

```ts
/**
 * The backend's endpoint for a transition, `{ path: "{id}/approve" }`, as an action's `request`. Its `body` function
 * also gets the state it goes `to`.
 */
type TransitionRequest<T, V extends string, I = unknown> = ActionRequest<
  T,
  I,
  unknown,
  ActionRequestCall<T> & {
    readonly to: V
  }
>

/** `In` is its `input`, field functions; `H` the fields its `hidden` rules may leave out, optional in `run`. */
type TransitionDef<T, V extends string, In = void, H extends PropertyKey = never> = ActionAsks<
  T,
  In,
  typeof ActionScope.row,
  H
> & {
  from: readonly V[]
  to: V
  /** Default `resources.<key>.actions.<transition>` in the locale, else "Move to <state>". */
  label?: Text
  description?: Text
  /** After the state, as an action's `can`: `({ has }) => has(Permission.ordersApprove)` or `({ row }) => row?.can?.approve`. */
  can?: (
    context: CanContext & {
      readonly row: T
    },
  ) => CanAnswer
  /** A `tone: "destructive"` confirmation makes the transition destructive: agents need a person's approval. */
  confirm?: boolean | ActionConfirmDef
  /** Default the service's update of the field to `to` and of the input's fields, with the row's version. */
  run?(row: T, input: InputOf<In, H>, context: CallContext): Promise<unknown>
  /** Its own endpoint, over the workflow's `request`; the body is the input. A `run` goes before either. */
  request?: TransitionRequest<T, V, InputOf<In, H>>
  /** Also on a selection, each row moving on its own: the selection bar offers it. */
  bulk?: boolean
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[])
  /** Its done notice's words, as an action's `success`. */
  success?: OutcomeReply<unknown, T, unknown, RunScope>
  shortcut?: Shortcut
  /** `Idempotency.idempotent` for the default `run`, which sets a value; none for your own. */
  idempotency?: Idempotency
}

/** Each transition's input by its name. */
type TransitionInputs = Readonly<Record<string, unknown>>

/** What each transition declares, by its name: only whether it has a `hidden` is read. */
type TransitionShapes = Readonly<Record<string, unknown>>

/** The transitions by their name, each over its own input. */
type Transitions<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  readonly [Name in keyof Inputs]: TransitionDef<T, V, Inputs[Name], HidesOf<Shapes, Name, H>>
}

type WorkflowOptions<
  T,
  Id,
  F,
  V extends string,
  Inputs extends TransitionInputs,
  Field extends keyof T & string = keyof T & string,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  resource: Resource<T, Id, F>
  /** The resource's field that holds the state: a `choice`, whose values are the states. */
  field: Field
  /** Over the field's own values, for a field that isn't a `choice` of a `defineValues`. */
  states?: Values<V>
  /** Without it, every state goes to every other: one transition per state, named by its value. */
  transitions?: Transitions<T, NoInfer<V>, Inputs, Shapes, H>
  /** Nothing leaves them. */
  final?: readonly NoInfer<V>[]
  /**
   * One endpoint every transition goes to, `{ path: "{id}/move" }`: the body is the state by the `field`'s name, then
   * the input. A transition's own `request` or `run` goes before it.
   */
  request?: TransitionRequest<T, NoInfer<V>>
}

/** What `move` takes: the state to go to and the input of the transition that reaches it. */
type MoveInput = {
  to: string
} & Readonly<Record<string, unknown>>

type WorkflowStep<T, V extends string = string, Name extends string = string> = {
  /** The transition's name. */
  readonly id: Name
  readonly action: Action<T, unknown, unknown>
  readonly to: V
  readonly label: string
  readonly toLabel: string
  readonly tone: ToneName | undefined
  readonly decision: Decision
  readonly reason: string | undefined
  readonly destructive: boolean
  /** It asks for input first. */
  readonly asks: boolean
}

type Workflow<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  /** What `defineWorkflow` was given. */
  readonly options: WorkflowOptions<T, any, any, V, Inputs, keyof T & string, Shapes, H>
  readonly resource: AnyResource
  readonly field: string
  readonly states: Values<V>
  readonly final: readonly V[]
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Workflow<T, V, Inputs, Shapes, H>
  /** One `defineAction` per transition, `<resource>.<transition>`. */
  readonly actions: {
    readonly [Name in keyof Inputs]: Action<
      T,
      InputOf<Inputs[Name], HidesOf<Shapes, Name, H>>,
      unknown,
      never,
      InputFields<Inputs[Name]>
    >
  }
  /** `<resource>.set<Field>`: any transition by its target, `{ to, ...input }`; for agents and boards. */
  readonly move: Action<T, MoveInput, unknown>
  /** The transitions' actions, then `move`: for a resource's `actions`. */
  all(): readonly AnyAction[]
  stateOf(row: T): V | undefined
  is(row: T, state: V): boolean
  label(row: T): string
  tone(row: T): ToneName | undefined
  /** The transitions that leave the row's state, each allowed or with why not. */
  steps(row: T, context?: CheckContext): readonly WorkflowStep<T, V, keyof Inputs & string>[]
  /** The transition that takes the row to `to`: the first allowed, else the first, with why not. */
  stepTo(row: T, to: string, context?: CheckContext): WorkflowStep<T, V, keyof Inputs & string> | undefined
  /** Whether a transition takes the row to `to`: a board's `accepts`. */
  checkMove(row: T, to: string, context?: CheckContext): Decision
}

/**
 * A status field's states, transitions and guards, declared once. Each transition is a real `defineAction`, so
 * buttons, menus, the palette and agents run it and refuse it with the reason; `move` reaches any of them by target.
 */
declare function defineWorkflow<
  T,
  Id,
  F,
  const Field extends keyof T & string,
  V extends string = Extract<T[Field], string>,
  Inputs extends TransitionInputs = Readonly<Record<V, void>>,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  const H extends PropertyKey = never,
>(
  options: WorkflowOptions<T, Id, F, V, Inputs, Field, Shapes, H> & {
    readonly transitions?: ReadShapes<Shapes, H>
  },
): Workflow<T, V, Inputs, Shapes, H>
```

<!-- /reference -->

<!-- reference /features/react use-workflow -->

```ts
type WorkflowState<
  T,
  V extends string,
  Inputs extends TransitionInputs = Readonly<Record<V, void>>,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  H extends PropertyKey = never,
> = {
  /** `undefined` without a row or with a value that isn't a state. */
  state: V | undefined
  label: string | undefined
  tone: ToneName | undefined
  /** The transitions that leave the state, each allowed or with why not, in the `DataLayer`'s locale. */
  steps: readonly WorkflowStep<T, V, keyof Inputs & string>[]
  /** Runs a transition by its name through the one path, refused first with the reason; no toast. Never rejects. */
  run<Name extends keyof Inputs & string>(
    transition: Name,
    ...input: InputArgs<InputOf<Inputs[Name], HidesOf<Shapes, Name, H>>>
  ): Promise<ActionResult<unknown>>
}

declare function useWorkflow<
  T,
  V extends string,
  Inputs extends TransitionInputs,
  Shapes extends TransitionShapes,
  H extends PropertyKey,
>(workflow: Workflow<T, V, Inputs, Shapes, H>, row: T | undefined): WorkflowState<T, V, Inputs, Shapes, H>
```

<!-- /reference -->

### 9.6 The audit log

Every call can be recorded. Approvals are the backend's: a call it holds for someone answers `202`, and the run resolves `pending` ([5.7](#57-what-the-server-answers-403-and-202)).

```ts
import { defineAction, defineApp } from "@eskais/app-sdk"
import { defineAudit, memoryAuditSink } from "@eskais/app-sdk/history"

export const refund = defineAction(orders, {
  id: "orders.refund",
  input: { reason: text({ label: "Reason", required: true }) },
  run: (row, input, context) => api.refund(row.id, input, context),
})

export const audit = defineAudit({ sink: memoryAuditSink(), resources: [orders], redact: ["card.number"] })

export const app = defineApp({ resources: [orders], actions: [refund], audit })
```

- An agent's step on an action that asks (`agent: AgentPolicy.ask`, or a `confirm` with no `agent`) waits for its person: the decision is `needs-approval` with a `confirm` requirement until the person says yes through the bridge's `allow`. A person's own press shows the `confirm` dialog, or nothing with `ask` alone. An action with `agent: AgentPolicy.never` isn't in an agent's tools, a run as an agent is refused, and the dialogs it opens for a person (form, confirmation, bulk, a reply's `run`) are hidden from agents too.
- `defineAudit` records entries in a sink: who (the actor chain), the tenant, the resource and operation, the ids, the input with password fields and `redact` paths replaced by `"[redacted]"`, the outcome (`AuditOutcome.done`, `refused`, `failed`, `pending`, `rejected`) and its reason. `memoryAuditSink()` keeps frozen entries newest first and lists them filtered; `restAuditSink(base, options)` posts them; a sink of your own needs `append`, and `list` to be read back. `audited(audit, entry, run)` records any call, `app.as(user).run(…)` records an action's, and the `DataLayer`'s `audit` records its writes and actions on its own.
- In React, `useAuditLog(audit?, filters)` reads the log a page at a time. The registry item `resource-audit-log` renders it.

<!-- reference /history audit -->

```ts
/** How a call ended, as the audit log records it. */
declare const AuditOutcome: {
  readonly done: "done"
  readonly refused: "refused"
  readonly failed: "failed"
  readonly pending: "pending"
  readonly rejected: "rejected"
}
type AuditOutcome = (typeof AuditOutcome)[keyof typeof AuditOutcome]

/** What stands for a secret value in a recorded input. */
declare const auditRedacted = "[redacted]"

/** One thing someone did, or tried to. Entries are never changed or removed once appended. */
type AuditEntry = {
  readonly id: string
  /** An ISO instant. */
  readonly at: string
  /** Who did it, agent first, then whom it acted for: `actorsOf(session)`. */
  readonly actors: readonly Actor[]
  readonly tenant?: string | undefined
  readonly resource?: string | undefined
  /** A `ResourceAction` (`update`) or an action's id (`orders.refund`). */
  readonly operation: string
  /** What it was, in words: the action's label, "Update · Order 1042". */
  readonly label?: string | undefined
  readonly ids?: readonly string[] | undefined
  /** The input or body, with secret fields replaced by `auditRedacted`. */
  readonly input?: unknown
  readonly outcome: AuditOutcome
  /** A run that skipped the checks: `run(action, { check: false })`, for a script or a seed. */
  readonly unchecked?: boolean | undefined
  /** The refusal's reason or the error's message. */
  readonly detail?: string | undefined
}

/** What `record` takes: the entry without its id and time, and either the session or its actors and tenant. */
type AuditRecord = Omit<AuditEntry, "id" | "at" | "actors"> & {
  readonly actors?: readonly Actor[] | undefined
  readonly session?: Session | undefined
}

/** Which entries to read; `AuditQuery` adds the page. */
type AuditFilters = {
  outcome?: AuditOutcome | undefined
  /** Only what people did, or only agents (the first actor). */
  actor?: ActorKind | undefined
  /** Only entries any actor of which has this id. */
  actorId?: string | undefined
  resource?: string | undefined
  /** Matches the operation, label, detail and actors' names. */
  search?: string | undefined
  /** Default 50. */
  size?: number | undefined
}

type AuditQuery = AuditFilters & {
  /** Default 1. */
  page?: number | undefined
}

/** Where entries go: `memoryAuditSink()`, or a table, a log service, a SIEM. Append-only: it has no update. */
type AuditSink = {
  append(entry: AuditEntry, context: CallContext): Promise<void>
  /**
   * Newest first, only the entries of `context.session`'s tenant; a sink that only writes leaves it out, and the log
   * view says so.
   */
  list?: ((query: AuditQuery, context: CallContext) => Promise<Page<AuditEntry>>) | undefined
  subscribe?: ((listener: () => void) => () => void) | undefined
}

type AuditOptions = {
  /** Names its queries: `audit` by default. */
  id?: string | undefined
  /** Default `memoryAuditSink()`. */
  sink?: AuditSink | undefined
  /** Their password and transient fields, those the schema marks as passwords and their `data` are never recorded. */
  resources?: readonly AnyResource[] | undefined
  /** More paths never recorded, in any input: `["card.number", "token"]`. */
  redact?: readonly string[] | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

type Audit = {
  readonly id: string
  readonly options: AuditOptions
  readonly sink: AuditSink
  /** Appends one entry; secret fields are replaced first. Resolves once the sink took it. */
  record(entry: AuditRecord, context?: CallContext): Promise<AuditEntry>
  /** Runs `call` and records how it ended: `audited`'s, which takes an app without a log too. */
  run<Value>(
    entry: Omit<AuditRecord, "outcome">,
    call: () => Promise<Value>,
    options?: {
      wait?: boolean
    },
  ): Promise<Value>
  /** Rejects when the sink can't list. */
  list(query: AuditQuery, context?: CallContext): Promise<Page<AuditEntry>>
  readonly listable: boolean
  /** `input` with the secret paths for `resource` replaced. */
  redact(input: unknown, resource?: string): unknown
  subscribe?: ((listener: () => void) => () => void) | undefined
}

/** Keeps entries in memory, newest first, frozen: for tests, a demo, or alongside a sink that only writes. */
declare function memoryAuditSink(initial?: readonly AuditEntry[]): AuditSink & {
  entries(): readonly AuditEntry[]
}

/**
 * An append-only log of who did what and when: a person or an agent (with whom it acted for), in which tenant, the
 * resource operation or action, its input with secret fields replaced, and how it ended. The `DataLayer`'s actions and
 * writes record into it once given it.
 */
declare function defineAudit(options?: AuditOptions): Audit

/**
 * Runs `run` and records how it ended: `done`, or the refusal, pending answer or failure `auditOutcomeOf` reads. With
 * `wait: false` it doesn't wait for the sink (a browser's write); a record that fails never fails the call.
 */
declare function audited<Value>(
  audit: Audit | undefined,
  entry: Omit<AuditRecord, "outcome">,
  run: () => Promise<Value>,
  options?: {
    wait?: boolean
  },
): Promise<Value>

type RestAuditSinkOptions = RestClientOptions & {
  /** Default 1. */
  pageBase?: 0 | 1
}

/**
 * An audit sink over HTTP: the browser's entries go to your backend, which keeps them. `POST <base>` appends one and
 * `GET <base>?outcome=&actor=&actorId=&resource=&q=&page=&size=` lists them, newest first.
 */
declare function restAuditSink(base: string, options?: RestAuditSinkOptions): AuditSink
```

<!-- /reference -->

<!-- reference /history/react use-governance -->

```ts
type AuditLogState = {
  /** Newest first. */
  entries: readonly AuditEntry[]
  total: number | undefined
  hasMore: boolean
  /** Reads the next page's worth more. */
  loadMore(): void
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** The sink writes but can't list. */
  listable: boolean
}

/** The audit log (the `DataLayer`'s `audit` by default) of the session's tenant, filtered, growing a page at a time. */
declare function useAuditLog(audit?: Audit, filters?: AuditFilters): AuditLogState
```

<!-- /reference -->

<!-- reference /react use-governance -->

```ts
/**
 * The session as the agent that drives the page: the `DataLayer`'s `agent` (its name and attenuated permissions)
 * acting for the signed-in person. Agent tools run with it, so refusals name it.
 */
declare function useAgentSession(): Session | undefined
```

<!-- /reference -->

## 10. Views and preferences

### 10.1 `defineView`

A view is the state of a list: filter, search, sort, page, size, visible columns, scope and selection, with saved views and presets. It lives in the URL, so a link or a reload shows the same list.

```tsx
import { defineView, localViews, SortDirection } from "@eskais/app-sdk"

export const orderViews = defineView(orders, {
  scopes: [
    { id: "pending", label: "Pending", filter: { status: [orderStatus.values.pending] }, count: true },
    { id: "paid", label: "Paid", filter: { status: [orderStatus.values.paid] } },
  ],
  presets: [
    {
      id: "big",
      label: "Big orders",
      state: { sort: [{ field: "total", direction: SortDirection.desc }] },
    },
  ],
  size: 50,
  store: localViews(),
})
```

- The state goes to the URL's search params through the `RouterAdapter` (`url: false` keeps it out): `q`, `sort` (`placedAt.desc`), `page`, `size`, `scope`, `view`, `cols` and one param per filter, each only when it differs from the initial state. `urlPrefix` keeps two lists on one page apart. `codec` (a `defineQueryCodec`, 3.7) changes how search, sort, page, size and filters read: names, values, sort syntax and the first page's number; give `navPage`'s `view` the same one. `search`, the URL's query at creation, lets a server render, the prefetch and the first client render ask for the same page.
- A new filter, search, sort, size or scope goes back to page 1 and clears a select-all. `baseFilter` always applies and never shows. `size` defaults to 25.
- `checkFilter(key)` and `checkPage(page, pageCount)` refuse a filter the resource doesn't declare or a page out of range, with the reason, for agents.
- Selection: `SelectionMode.multiple` by default (`single`, `none`). `selection.selectAllMatching()` selects every row matching the filter (`SelectionKind.query`, with the rows unticked since in `except`); `selection.on(rows)` turns it into an action's target.
- Scopes are tabs over the list (`count: true` shows their count); presets are fixed states shipped with the app. Saved views are the person's: `views.load({ session })` reads them and applies the default view when the state is still the initial one; `save`, `update`, `rename`, `setDefault` (only one is the default), `remove`, `apply`, `modified()` and `unsaved()` manage them, and `checkSaved(id)` refuses a preset or an unknown id. Each takes an optional `RunOptions` last (`save(label, { shared, isDefault, session })`), and `update`, `rename` or `setDefault` with an unknown id rejects with the tagged `ActionRefusedError`. The view stays applied when the state moves away from it; `modified()` tells. `unsaved()` says whether there's anything to save as a view: a filter, search, sort or columns that differ from the applied view, or from the initial state with none applied.
- `store` is a `ViewStore`; the default, `localViews()`, keeps them in this browser (`local` views no other device sees, which `checkShare` refuses to share). `restViews(base, { tenant })` keeps them on the backend, so they follow the person and reach colleagues.
- `sharing` (`defineViewSharing(…)`, 10.2) decides who changes, deletes and shares a saved view, the same rules the server checks. Given, a new view keeps the session's user as its `owner`; `update`, `rename`, `setDefault`, `remove` and `share` reject with the tagged refusal when `checkEdit` (`checkRemove`, `checkShare`) refuses, and `audiences({ session })` lists the groups a share menu offers.
- With `preferences`, the chosen columns are remembered per resource (`columns:<key>`) when the URL doesn't say.
- `attach({ router })` loads the stored columns and, with a router, follows the URL; call it from an effect. It returns the detach.

`useView(resource, view?, options?)` makes or takes a view, attaches it to the `DataLayer`'s router, reads the `DataLayer`'s `preferences`, and loads the saved views after hydration, so the server render and the first client render agree. It returns the snapshot (`state`, `selection`, `views`) with `view`.

### 10.2 Shared views: `defineViewSharing` and `restViews`

A saved view is its owner's until it's shared with a group inside the tenant: everyone in it (`ViewAudience.tenant`), a role (`ViewAudience.role`) or a team (`ViewAudience.team`). The same `defineViewSharing` rules run in the browser, to show the menu and answer agents; the backend applies the same ones, and decides.

```ts
// admin/views.ts
import { defineView, defineViewSharing, restViews, ViewAudience } from "@eskais/app-sdk"

import { Permission } from "./permissions"

export const viewSharing = defineViewSharing({
  audiences: (session) => [
    { kind: ViewAudience.tenant, id: session?.tenant ?? "" },
    { kind: ViewAudience.role, id: "sales", label: "Sales" },
    { kind: ViewAudience.team, id: "north", label: "North team" },
  ],
  canManage: (_view, session) => session?.has(Permission.viewsManage) ?? false,
})

export const orderViews = defineView(orders, { store: restViews("/api/views", { tenant }), sharing: viewSharing })
```

- `defineViewSharing(options)`: `roles(session)` and `teams(session)` read the session's groups in the active tenant (default `claims.roles`/`claims.role`, `user.roles`/`user.role`, `claims.teams`/`user.teams`); `audiences(session)` the groups the session may share with (default: the tenant and each of its own roles and teams); `canShare(view, session)` whether it may share at all (default: anyone may, and the backend decides); `canManage(view, session)` whether it may change or delete a colleague's view (default nobody).
- The result's `sees(view, { session })`, `isOwn`, `owner`, `audiences`, `checkShare(view, audience, { session, locale })`, `checkEdit` and `checkRemove` answer a `Decision` with the reason ("only whoever saved Big deals can change it", "you can't share views", "you can't share with Support").
- A view saved with `shared: true` and no `audience` reaches the whole tenant, as before.
- `view.views.share(id, audience, run)` replaces the audience (`[]` keeps it to its owner); `checkShare(id, audience, { session })`, `checkEdit` and `checkRemove` say why not first.
- `restViews(base, { tenant, fetch, headers, errorFormat })` calls the backend: `GET /api/views?resource=orders` lists the session's own views and those shared with its tenant, role or team, `PUT /api/views/:id` saves one (a new one too, under the id it sends) and `DELETE /api/views/:id` removes it. The OpenAPI contract ([3.8](#38-the-backend-contract-app-sdk-openapi)) describes the three for the backend team: it applies the same rules again, since it decides, with a 403 problem and its reason for a share or change it refuses, and a 404 for a view the session doesn't see or one in another tenant.
- The `resource-table` views menu has a Share submenu with the groups `audiences` offers, says "Shared with …", and disables rename, default, delete and save-changes on a colleague's view; agents call `shareView(id, ["sales"])` on the list.

### 10.3 Preference stores

A `PreferencesStore` keeps small values by key: saved views, chosen columns, folded nav groups, drafts, settings, job ids. Every store has the same `get(key)` and `set(key, value)`, sync or async, so any of them goes wherever one is asked for.

| Store                                         | Where                                     | Notes                                                                                                       |
| --------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `localPreferences(prefix?, storage?)`         | `localStorage`, under `prefix:key`        | never throws: blocked storage reads nothing and forgets the write; touched only on use                      |
| `sessionPreferences(prefix?)`                 | this tab's `sessionStorage`               | outlives a reload, leaves with the tab; same guarantees                                                     |
| `memoryPreferences(initial?)`                 | a `Map`                                   | for tests and server renders                                                                                |
| `cookiePreferences({ prefix, maxAge, path })` | one cookie per key, as JSON               | a server component reads it with `store.read(await cookies(), key)`; `maxAge` in seconds, a year by default |
| `servicePreferences(service, { context })`    | your server, through a resource's service | `get(key)` reads a record by id; `not-found` reads as `undefined`; a non-record is written as `{ value }`   |
| `remotePreferences({ get, set })`             | anything with `get` and `set`             | adapts an object with those two methods                                                                     |

`prefix` defaults to `app-sdk` everywhere. Give `DataLayer` one as `preferences` and `useView` and the blocks use it; `defineNav` takes its own. `isCookiePreferences(store)` (`@eskais/app-sdk/appearance`) tells a cookie store apart, as `defineSettings` does for `readSettings` ([Settings, idle timeout and dialogs](#14-settings-idle-timeout-and-dialogs)).

### 10.4 New rows in a reloading list

Under `refresh.newRows: NewRows.hold` (the default, see [Refresh policy](#82-refresh-policy)), a background reload doesn't reshuffle the list. `useResourceList` and the blocks do this for you:

- A reload merges into the page on screen: shown rows keep their place with the reload's values, rows that are gone leave, and new rows wait behind a "Show N new rows" button. A row the reload no longer has stays while new rows are held, since they pushed it to the next page rather than deleting it.
- A change made in this browser makes the resource's next reloads show every row at once, so it shows its own new row.
- `useResourceCount` counts a list's rows without showing them, for a "N new" badge of your own.

### 10.5 `defineBoard`: a kanban that saves

A board shows a resource's records as cards in columns, one column per value of a field, and moving a card is the record's update.

```tsx
import { defineBoard } from "@eskais/app-sdk/features"
import { defineValues } from "@eskais/app-sdk"

export const TaskStage = { todo: "todo", doing: "doing", review: "review", done: "done" } as const

export const taskStage = defineValues(TaskStage, {
  labels: { todo: "To do", doing: "Doing", review: "Review", done: "Done" },
  tones: { doing: "info", review: "warning", done: "success" },
})

export const taskBoard = defineBoard(tasks, {
  groupBy: "stage",
  columns: taskStage,
  card: ["assignee", "due"],
  wipLimits: { doing: 3 },
  move: { allowed: { done: [] } },
  view: { baseFilter: { archived: false } },
})
```

- **Columns.** `columns` gives them in order with their labels and tones; without it, a `defineWorkflow` passed as `move` gives its states, else the `values` of the resource's column or field named `groupBy`, else the schema's enum, worded by the catalogs. A card whose value is in no column is left out.
- **Moves.** `move` is a `defineWorkflow` over `groupBy` (its transitions, guards and `run`), or `{ allowed, can, into, request, run }`: `allowed` lists, by column, where its cards may go (a column it doesn't name may go anywhere, `[]` keeps them there), `can({ has, user, row })` is asked for every move as a transition's (the resource's `can` for `update` on the card by default), `into` what a move into a column asks first (an `input`, a `confirm`), `run` the write (the service's update of `groupBy` with the card's version by default). Either way `board.move` is the workflow's `move` (`tasks.setStage`, `{ to }`).
- **Checks.** `checkMove(row, to, { session, rows })` asks the resource's `update`, the way there and, with the board's rows, the column's `wipLimits`: a full column refuses with "Doing is at its limit of 3" (`refusals.columnFull`). The first refusal comes back with its reason. It's what the board shows; a move goes, and the backend refuses one it doesn't allow.
- **Reading.** `columns()`, `columnOf(row)`, `group(rows)` (each column's cards) and `cardFields()` (the resource's columns the cards show). `in(locale)` words it in another language. It reads at most `limit` cards (500), and `truncated` says there are more.
- **React.** `useBoard(board, { view, filter })` reads the board's cards through the `DataLayer` with the view's filters and search, kept in the URL like a list's, and follows the resource's live updates. It returns `{ columns, lists, rows, truncated, isLoading, error, refetch, checkMove, move }`: `lists` has each column's cards, and `move(row, to)` refuses with `ActionRefusedError` only what `has` refuses, then moves the card at once in every cached copy and puts it back if the write fails.
- **Block.** `resource-board` draws it: `<ResourceBoard board={taskBoard} />` renders the columns on `Board`, with a `ResourceTable`'s search, filters and saved views above them once declared (`filterUi`, `savedViews`), counts and limits, cards that open the record, keyboard moves on each card's handle, a toast when a move fails and is reverted, and handles turned off for cards the session can't update. Agents get a group with each column's cards (`cards`), `move` and `open`, each refused with why.

### 10.6 `defineMetric` and `defineDashboard`: figures over a resource

A metric is one aggregate of a resource's rows: a count, sum, average, minimum or maximum, optionally by group or over time, compared with the period before. A dashboard lays metrics out as tiles.

```tsx
import { Aggregate, Compare, defineDashboard, defineMetric, MetricFormat, TimeBucket } from "@eskais/app-sdk/features"

export const revenue = defineMetric(orders, {
  id: "revenue",
  aggregate: Aggregate.sum,
  field: "total",
  filter: { status: [orderStatus.values.paid] },
  period: { field: "placedAt", days: 30 },
  compare: Compare.previousPeriod,
  format: MetricFormat.currency,
  target: 50_000,
})

export const ordersByDay = defineMetric(orders, {
  id: "ordersByDay",
  aggregate: Aggregate.count,
  period: { field: "placedAt", days: 30 },
  timeBucket: TimeBucket.day,
})

export const salesDashboard = defineDashboard({
  id: "sales",
  metrics: [revenue, ordersByDay],
  layout: [{ metric: "revenue" }, { metric: "ordersByDay", span: 2 }],
})
```

- **What counts.** `filter` keeps the rows that match it; `period` keeps those whose `field` falls in the last `days` (up to `now`, a `MetricLoadOptions` value, so a server render and the browser can agree). `Aggregate.count` without a `field` counts rows, with one the rows that have a value; a sum over nothing is 0, and an average, minimum or maximum over nothing is `null`, shown as "–".
- **Groups and series.** `groupBy` adds a value per value of a field (`groups`, each `{ group, value }`, in order); `timeBucket` adds one per day, week (from Monday) or month of the period, in UTC, every step filled (`series`). Both need `period` for `timeBucket` and `compare`; `defineMetric` throws otherwise.
- **Comparison and target.** `compare: Compare.previousPeriod` aggregates the same days before and gives `previous` and `change` (`(value - previous) / |previous|`); `invert` says lower is better. `target` gives `progress`, the value's share of it.
- **Loading.** `metric.load({ session, now })` asks the resource's `list` permission first and refuses with `ActionRefusedError`. With a service that has `aggregate` (`restService(base, { aggregate: true })`), the server computes it; otherwise it reads up to `metricRowsMax` rows (10,000) with `list` and aggregates them in the browser, which suits in-memory and fixture services. Either way the answer is a `MetricValue`: `value`, `formatted`, `previous`, `change`, `target`, `progress`, `groups`, `series`, `range`, `count` and `truncated` (more rows than were read).
- **Format and link.** `format` is `MetricFormat.number`, `currency` (with `currency`) or `percent`, or a function of the value and locale. `metric.url({ now, router })` is its list with the metric's filter and period, through the resource's view (or `view`), keeping only the filters that view reads.
- **Dashboards.** `defineDashboard({ id, metrics, layout })` checks the ids; a tile is `{ metric, as, span }`, `as` a `TileKind`: `stat`, `bars` or `line` (line with a `timeBucket`, bars with a `groupBy`, a stat otherwise). `tiles({ session })` leaves out the metrics the session can't list, `checkMetric(id, context)` says why, and `load(run)` loads every permitted one.
- **React.** `useDashboard(dashboard, { now })` loads each tile's metric through the `DataLayer`, refused tiles left out, with `now` fixed at mount. It returns `{ tiles, isLoading, now, refetch }`, each tile `{ tile, value, isLoading, error }`.
- **Block.** `resource-dashboard` draws it: `<ResourceDashboard dashboard={salesDashboard} />` renders stat tiles (value, change, target) and bar or line charts in the series tokens, each titled with a link to its filtered list. Agents read each metric's `value` (with its list's URL) and `open` its list.

**The aggregate request.** With `aggregate: true`, `restService` asks `GET /orders?status=paid&aggregate={"fn":"sum","field":"total","range":{"field":"placedAt","from":"…","to":"…"}}`, the filter and search in their usual parameters, and reads `{ value, count, groups?, series?, truncated? }` (`groups` as `[{ group, value }]`, `series` as `[{ bucket, value }]`). The OpenAPI contract (`app-sdk openapi`, [the backend contract](#38-the-backend-contract-app-sdk-openapi)) describes the parameter and its answer for the backend team: answer it after the `list` permission, scoped like a list, and refuse with a 422 problem a field, group, bucket or range field the resource doesn't show, so a hidden field can't be summed.

<!-- reference . view -->

```ts
type SavedView<F> = {
  id: string
  label: string
  resource: string
  state: Partial<ViewState<F>>
  /** Seen by the whole tenant when it names no `audience`. */
  shared?: boolean
  /** The groups inside the tenant that see it (`ViewAudience`); only its owner otherwise. */
  audience?: readonly ViewAudienceEntry[]
  /** The user id of whoever saved it, which a store that shares views keeps. */
  owner?: string
  isDefault?: boolean
  /** No other device or colleague sees it. */
  local?: boolean
}

interface ViewStore<F> {
  list(resource: string, context: CallContext): Promise<SavedView<F>[]>
  save(view: SavedView<F>, context: CallContext): Promise<SavedView<F>>
  remove(id: string, context: CallContext): Promise<void>
}

declare function localViews<F>(store?: PreferencesStore): ViewStore<F>

type RestViewsOptions = RestClientOptions

/**
 * A `ViewStore` on the backend: the person's views and the ones shared with their role, team or tenant, so they follow
 * the person to another device and reach colleagues. `GET <base>?resource=` lists, `PUT <base>/<id>` saves and
 * `DELETE <base>/<id>` removes, as the OpenAPI contract describes.
 */
declare function restViews<F>(base: string, options?: RestViewsOptions): ViewStore<F>

/** Who a shared view reaches inside the tenant: everyone in it, a role, or a team. */
declare const ViewAudience: {
  readonly tenant: "tenant"
  readonly role: "role"
  readonly team: "team"
}
type ViewAudience = (typeof ViewAudience)[keyof typeof ViewAudience]

/** One group a view is shared with; `id` is the role's or team's id, and the tenant's for `ViewAudience.tenant`. */
type ViewAudienceEntry = {
  readonly kind: ViewAudience
  readonly id: string
  /** As the share menu shows it; the id without one. */
  readonly label?: string | undefined
}

type ViewSharingOptions = {
  /** The session's roles in the active tenant. Default: `claims.roles`, `claims.role`, `user.roles` or `user.role`. */
  roles?: ((session: Session | undefined) => readonly string[]) | undefined
  /** The session's teams in the active tenant. Default: `claims.teams` or `user.teams`. */
  teams?: ((session: Session | undefined) => readonly string[]) | undefined
  /**
   * The groups the session may share with, which the share menu offers. Default: the whole tenant, and each role and
   * team the session has.
   */
  audiences?: ((session: Session | undefined) => readonly ViewAudienceEntry[]) | undefined
  /** Whether the session may share `view` at all. Default: anyone may, and the server decides. */
  canShare?: ViewRule | undefined
  /** Whether the session may change or delete a view someone else saved. Default: nobody may. */
  canManage?: ViewRule | undefined
}

/** Who sees, changes and shares a saved view, the same in the browser and on the server. */
type ViewSharing = {
  readonly options: ViewSharingOptions
  /** The session's user id, which a saved view keeps as its `owner`. */
  owner(context?: CheckContext): string | undefined
  /** Its owner's, or shared with a group the session is in; a view without an owner is the session's own. */
  sees(view: SavedView<unknown>, context?: CheckContext): boolean
  isOwn(view: SavedView<unknown>, context?: CheckContext): boolean
  audiences(context?: CheckContext): readonly ViewAudienceEntry[]
  /** Refuses a session that can't share, an audience outside `audiences`, and a view it can't change. */
  checkShare(view: SavedView<unknown>, audience: readonly ViewAudienceEntry[], context?: CheckContext): Decision
  /** Its owner, or a session `canManage` allows. */
  checkEdit(view: SavedView<unknown>, context?: CheckContext): Decision
  checkRemove(view: SavedView<unknown>, context?: CheckContext): Decision
  /** The same rules, their refusals worded in `locale`; the app's language by default. */
  in(locale: Locale | undefined): ViewSharing
}

declare function defineViewSharing(options?: ViewSharingOptions): ViewSharing

type ViewState<F> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  page: number
  size: number
  /** In order. Unset: every column that isn't hidden by default. */
  columns?: readonly string[] | undefined
  scope?: string | undefined
  /** Stays when the state moves away from it; `views.modified()` tells. */
  view?: string | undefined
}

type ViewScope<F> = {
  id: string
  label: Text
  filter: Partial<F>
  count?: boolean
}

type ViewPreset<F> = {
  id: string
  label: Text
  state: Partial<ViewState<F>>
}

type ViewOptions<F> = {
  /** Through the `RouterAdapter`. Default true. */
  url?: boolean
  urlPrefix?: string
  /** Over the resource's `history`: `ListHistory.push` (default) lets Back undo a page, a filter or a sort. */
  history?: ListHistory
  /**
   * How search, sort, page, size and filters read in the URL (`defineQueryCodec`): names, values, sort syntax and the
   * first page's number. Default `QueryPreset.app`. A server render must use the same one.
   */
  codec?: QueryCodec<F>
  scopes?: readonly ViewScope<F>[]
  presets?: readonly ViewPreset<F>[]
  /** Default `localViews`, in this browser. */
  store?: ViewStore<F>
  /**
   * Who changes, deletes and shares a saved view (`defineViewSharing`). Given, a new view keeps the session's user as
   * its `owner`. Default `defineViewSharing()`: a view without an owner is everyone's own.
   */
  sharing?: ViewSharing
  preferences?: PreferencesStore
  /** Default 25. */
  size?: number
  selection?: SelectionMode
  /** Always applies and never shows. */
  baseFilter?: Partial<F>
  /**
   * The URL's query at creation (`?status=blocked&page=2`), so a server render, the prefetch and the first client
   * render ask for the same page.
   */
  search?: string
}

type Selection =
  | {
      kind: typeof SelectionKind.ids
      ids: readonly string[]
    }
  | {
      kind: typeof SelectionKind.query
      except: readonly string[]
    }

type ViewSnapshot<F> = {
  state: ViewState<F>
  selection: Selection
  views: readonly SavedView<F>[]
}

/** Where `View.url` points: the list's path by default, through the router's `href` for a hash router's `#/orders?…`. */
type ViewUrlOptions = {
  /** Default `resource.paths.list()`. */
  path?: string | undefined
  /** Other params to keep, as the URL has them now: `?tab=x`. */
  search?: string | undefined
  router?: RouterAdapter | undefined
}

/** A saved view's run, with whether it's shared and the default. */
type SaveViewOptions = RunOptions & {
  shared?: boolean | undefined
  isDefault?: boolean | undefined
}

type View<T, F, Id = unknown> = {
  readonly resource: Resource<T, Id, F>
  readonly options: ViewOptions<F>
  readonly scopes: readonly ViewScope<F>[]
  readonly presets: readonly ViewPreset<F>[]
  readonly selectionMode: SelectionMode
  readonly local: boolean
  /** The same object until something changes. */
  getSnapshot(): ViewSnapshot<F>
  getState(): ViewState<F>
  /** The state it starts in: its filters' defaults, the resource's sort, `size`, page 1 and the first scope. */
  initialState(): ViewState<F>
  subscribe(listener: () => void): () => void
  /** A new filter, search, sort, size or scope goes back to page 1 and clears a query selection. */
  setState(patch: Partial<ViewState<F>>): void
  /** Sets one filter when `checkFilter` allows its key; otherwise keeps the state and returns the refusal. */
  setFilter(key: string, value: unknown): Decision
  clearFilters(): void
  setSearch(text: string): void
  setSort(sort: readonly SortSpec[]): void
  /** Goes to the page when `checkPage` allows it; otherwise keeps the state and returns the refusal. */
  setPage(page: number): Decision
  setSize(size: number): void
  /** Switches to a scope when `checkScope` allows it (`undefined` leaves every scope); otherwise returns the refusal. */
  setScope(id: string | undefined): Decision
  setColumns(columns: readonly string[] | undefined): void
  filter(): Partial<F>
  query(): Query<Partial<F>>
  checkFilter(key: string): Decision
  /**
   * The address of the list in `state`, over the initial state rather than the current one: the path and the query the
   * view writes to the URL, with the same codec and prefix, so opening it shows that filter, sort and page. An unknown
   * filter or scope, or a page below 1, throws the tagged refusal.
   */
  url(state?: Partial<ViewState<F>>, options?: ViewUrlOptions): string
  checkPage(page: number, pageCount?: number): Decision
  checkScope(id: string | undefined): Decision
  readonly selection: {
    get(): Selection
    select(ids: readonly string[]): void
    toggle(id: string, selected?: boolean): void
    selectAllMatching(): void
    clear(): void
    count(total?: number): number | undefined
    has(id: string): boolean
    target(): Target<string, Partial<F>>
    /**
     * What an action acts on: the selected rows among `rows`, or, with every match selected, the list's query and its
     * count out of `total`.
     */
    on(rows: readonly T[], total?: number): readonly T[] | SelectedQuery
  }
  readonly views: {
    list(): readonly SavedView<F>[]
    /** Applies the default view when the state is still the initial one. */
    load(options?: RunOptions): Promise<readonly SavedView<F>[]>
    /** Applies the new view. */
    save(label: string, options?: SaveViewOptions): Promise<SavedView<F>>
    apply(id: string): Decision
    current(): string | undefined
    /** Another filter, search, sort, scope or columns than the applied view's. */
    modified(): boolean
    /**
     * Whether there's something to save: the filter, search, sort or columns moved away from the applied view, or from
     * the list's own with none applied. The tab (scope) alone doesn't count.
     */
    unsaved(): boolean
    /** Refuses a preset or an unknown id. */
    checkSaved(id: string): Decision
    /** An unknown id rejects with the tagged refusal, as `rename`, `setDefault` and `remove` do. */
    update(id: string, options?: RunOptions): Promise<SavedView<F>>
    rename(id: string, label: string, options?: RunOptions): Promise<SavedView<F>>
    /** `undefined` clears it; only one view is the default. */
    setDefault(id: string | undefined, options?: RunOptions): Promise<void>
    defaultView(): SavedView<F> | undefined
    /** An unknown id, or one `checkRemove` refuses, rejects with the tagged refusal. */
    remove(id: string, options?: RunOptions): Promise<void>
    /** The groups the session may share with, for a share menu. */
    audiences(context?: CheckContext): readonly ViewAudienceEntry[]
    /** Refuses an unknown id, a view kept only in this browser, and what the `sharing` rules refuse. */
    checkShare(id: string, audience: readonly ViewAudienceEntry[], context?: CheckContext): Decision
    /** Its owner, or a session the `sharing` rules' `canManage` allows; refuses an unknown id. */
    checkEdit(id: string, context?: CheckContext): Decision
    checkRemove(id: string, context?: CheckContext): Decision
    /** Replaces the view's audience; an empty one keeps it to its owner. A refusal rejects with the tagged error. */
    share(id: string, audience: readonly ViewAudienceEntry[], options?: RunOptions): Promise<SavedView<F>>
  }
  /**
   * Loads the stored columns and, with a `router`, keeps the state in the URL. Returns the detach; call it from an
   * effect.
   */
  attach(context?: AttachContext): () => void
}

declare function defineView<T, Id, F>(resource: Resource<T, Id, F>, options?: ViewOptions<NoInfer<F>>): View<T, F, Id>
```

<!-- /reference -->

<!-- reference /react use-view -->

```ts
type ViewHookState<T, F, Id = unknown> = ViewSnapshot<F> & {
  view: View<T, F, Id>
}

declare function useView<T, Id, F>(
  resource: Resource<T, Id, F>,
  given?: View<T, F, Id>,
  options?: ViewOptions<NoInfer<F>>,
): ViewHookState<T, F, Id>
```

<!-- /reference -->

<!-- reference /settings preferences -->

```ts
type CookieReader = {
  get(name: string):
    | {
        value: string
      }
    | undefined
}

type CookiePreferences = PreferencesStore & {
  cookieName(key: string): string
  /** `cookies` is Next.js's `await cookies()` on the server. */
  read(cookies: CookieReader, key: string): unknown
}

type CookiePreferencesOptions = {
  /** Default `app-sdk`. */
  prefix?: string
  /** In seconds. Default a year. */
  maxAge?: number
  path?: string
  /** Default the page's `document`. */
  document?: {
    cookie: string
  }
}

/** One cookie per key, as JSON, which a server component reads with `read(await cookies(), key)`. */
declare function cookiePreferences(options?: CookiePreferencesOptions): CookiePreferences

type PreferencesService = {
  get(id: string, context: CallContext): Promise<unknown>
  update(id: string, patch: Record<string, unknown>, context: CallContext): Promise<unknown>
}

/** A key the service answers `not-found` for reads as `undefined`. A non-record value is written as `{ value }`. */
declare function servicePreferences(
  service: PreferencesService,
  options?: {
    context?: () => Partial<CallContext>
  },
): PreferencesStore

/** Where a key lives, for a script in `<head>` that reads it before the page's own code runs. */
type PreferencesLocation = {
  readonly place: PreferencesPlace
  /** The storage item's or cookie's name for `key`. */
  name(key: string): string
}

interface PreferencesStore {
  get(key: string): Promise<unknown> | unknown
  /** May resolve with what the store kept: a versioned setting takes its new version from it. */
  set(key: string, value: unknown): Promise<unknown> | unknown
  /** Set by `localPreferences`, `sessionPreferences` and `cookiePreferences`; a store elsewhere has none. */
  readonly location?: PreferencesLocation | undefined
}

/**
 * Under `prefix:key`. Reads and writes never throw: blocked storage reads nothing and forgets the write. Storage is
 * touched only on a read or write, so a module or a server render can create one.
 */
declare function localPreferences(prefix?: string, storage?: StorageLike): PreferencesStore

/** Under `prefix:key`. Like `localPreferences`, never throws and touches storage only on a read or write. */
declare function sessionPreferences(prefix?: string): PreferencesStore

declare function memoryPreferences(initial?: Record<string, unknown>): PreferencesStore

declare function remotePreferences(service: {
  get(key: string): Promise<unknown>
  /** May resolve with what the server kept, for a versioned setting. */
  set(key: string, value: unknown): Promise<unknown>
}): PreferencesStore
```

<!-- /reference -->

<!-- reference /live refresh -->

```ts
type HeldPage<T> = {
  /** The shown rows in their order, with the reload's values. */
  page: Page<T>
  /** Rows the reload found that weren't shown. */
  added: readonly T[]
}
```

<!-- /reference -->

<!-- reference /features board -->

```ts
/** What a board's `run` gets besides the card and the column: the call's context, and what the column asked. */
type BoardMoveContext = CallContext & {
  readonly input: unknown
}

/**
 * What a move into one column adds, as a workflow's transition says it: an `input` asked in a dialog first, a
 * confirmation, a rule (`when`), an endpoint of its own.
 */
type BoardMoveInto<T, V extends string = string> = Omit<TransitionDef<T, V, unknown>, "from" | "to" | "run">

/** How a board's cards move when it isn't given a `defineWorkflow`. */
type BoardMoveOptions<T, V extends string = string> = {
  /** By column, the columns its cards may go to; every other column by default. */
  allowed?: Readonly<Partial<Record<V, readonly V[]>>>
  /** Asked for every move, as a transition's `can`; by default the resource's `can` for `update` on the card. */
  can?: TransitionDef<T, V, unknown>["can"]
  /**
   * By column, what a move into it asks or checks first: `{ lost: { input: { reason: text({ required: true }) } } }`
   * opens a dialog for the reason after a drag, a key or the card's menu, and cancelling it leaves the card where it was.
   */
  into?: Readonly<Partial<Record<V, BoardMoveInto<T, V>>>>
  /** The endpoint a move goes to, `{ path: "{id}/move" }`: the body is the column by `groupBy`'s name, then the input. */
  request?: TransitionRequest<T, V>
  /** The move itself; by default the service's update of `groupBy`, with the card's version. */
  run?(row: T, to: V, context: BoardMoveContext): Promise<unknown>
}

type BoardOptions<T, F, V extends string> = {
  /** Default `<resource>.board`. */
  id?: string
  /** The field whose value is the card's column. */
  groupBy: keyof T & string
  /**
   * The columns, in order, with their labels and tones (`defineValues`). Default the workflow's states, else the
   * `values` of the resource's column or field named `groupBy`, else that field's enum in the schema, with its labels
   * from the field's choices or the catalog and its column's `tones`.
   */
  columns?: Values<V>
  /** The fields under each card's title, by key: their column's label and kind render them. */
  card?: readonly (Path<T> | (string & {}))[]
  /** A field added up under each column's title, as its column prints it: `"amount"`. */
  total?: Path<T>
  /** The most cards a column holds: a card from elsewhere can't enter a full column. */
  wipLimits?: Readonly<Partial<Record<NoInfer<V>, number>>>
  /** A `defineWorkflow` over `groupBy`, or which columns go to which. */
  move?: Workflow<T, V, any, any, any> | BoardMoveOptions<T, NoInfer<V>>
  /** Its filters and search, in the URL like a list's (`defineView`). */
  view?: ViewOptions<F>
  /** The most cards it reads. Default 500. */
  limit?: number
}

type BoardColumn = {
  readonly value: string
  readonly label: string
  readonly tone: ToneName | undefined
  /** The most cards it holds, from `wipLimits`. */
  readonly wipLimit: number | undefined
}

/** What a move is checked with: the cards on the board now, for the WIP limits. */
type BoardCheckContext<T> = CheckContext & {
  rows?: readonly T[] | undefined
}

type Board<T, F = Record<string, unknown>, Id = unknown> = {
  readonly id: string
  readonly options: BoardOptions<T, F, string>
  readonly resource: Resource<T, Id, F>
  readonly field: string
  readonly limit: number
  readonly workflow: Workflow<T, string, TransitionInputs>
  /** The workflow's `move`, `{ to }`: optimistic, refused with why. */
  readonly move: Action<T, MoveInput, unknown>
  /** `undefined` for the definition itself. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Board<T, F, Id>
  columns(): readonly BoardColumn[]
  /** `undefined` for a card in no column. */
  columnOf(row: T): string | undefined
  /** Every column's cards, in order; a card in no column is left out. */
  group(rows: readonly T[]): Readonly<Record<string, readonly T[]>>
  /** The resource's columns the card shows, in `card`'s order. */
  cardFields(): readonly ResolvedColumn<T>[]
  /**
   * The `total` field's label and the sum of `rows` as its column prints it, one per currency: "€12.00 and $5.00".
   * `undefined` without a `total`.
   */
  totalOf(rows: readonly T[]):
    | {
        readonly label: string
        readonly text: string
      }
    | undefined
  /**
   * Whether the card may go to the column: the resource's `update` on it, the workflow's way there and, with the
   * board's `rows`, the column's WIP limit.
   */
  checkMove(row: T, to: string, context?: BoardCheckContext<T>): Decision
}

/**
 * A kanban over a resource: a column per value of `groupBy`, each card a record. A move is the workflow's `move`, a
 * real update: optimistic, put back on failure, refused with why (the resource's `update`, the way there, a full
 * column). `ResourceBoard` renders it; `useBoard` reads its cards.
 */
declare function defineBoard<T, Id, F, V extends string = string>(
  resource: Resource<T, Id, F>,
  given: BoardOptions<NoInfer<T>, NoInfer<F>, V>,
): Board<T, F, Id>
```

<!-- /reference -->

<!-- reference /features/react use-board -->

```ts
type UseBoardOptions<T, F, Id> = {
  /** Its filters and search; a `defineView` with the board's `view` options, in the URL, by default. */
  view?: View<T, F, Id>
  /** Always applies, under the view's. */
  filter?: Partial<F>
  enabled?: boolean
}

type BoardState<T, F, Id> = {
  /** Worded in the layer's language. */
  board: Board<T, F, Id>
  view: View<T, F, Id>
  columns: readonly BoardColumn[]
  /** Each column's cards, in order, the moves in flight already shown. */
  lists: Readonly<Record<string, readonly T[]>>
  rows: readonly T[]
  /** More cards matched than the board's `limit`. */
  truncated: boolean
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch: () => void
  /** `board.checkMove` with the cards on the board, for the `DataLayer`'s session or an agent's. */
  checkMove(row: T, to: string, options?: BoardMoveRun): Decision
  /** The step a move there takes, for your own markup: `asks` says it needs an input, and `action` is its form's. */
  stepTo(row: T, to: string, options?: Pick<BoardMoveRun, "session">): WorkflowStep<T> | undefined
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `ActionRefusedError` before anything changes.
   */
  move(row: T, to: string, options?: BoardMoveRun): Promise<unknown>
}

/**
 * A board's cards, read whole (up to its `limit`) under the view's filters and search and grouped by column; cached
 * under the resource's key, so a save, a live event or `invalidateResource` reloads it.
 */
declare function useBoard<T, Id, F>(source: Board<T, F, Id>, read?: UseBoardOptions<T, F, Id>): BoardState<T, F, Id>
```

<!-- /reference -->

<!-- reference /features metric -->

```ts
/** What a metric computes over the matching rows' `field`; `count` counts rows (or, with a field, its set values). */
declare const Aggregate: {
  readonly count: "count"
  readonly sum: "sum"
  readonly avg: "avg"
  readonly min: "min"
  readonly max: "max"
}
type Aggregate = (typeof Aggregate)[keyof typeof Aggregate]

/** A series' step, in UTC: a week starts on Monday. */
declare const TimeBucket: {
  readonly day: "day"
  readonly week: "week"
  readonly month: "month"
}
type TimeBucket = (typeof TimeBucket)[keyof typeof TimeBucket]

/** A time window over a row's date field: `from` included, `to` left out, both ISO instants. */
type AggregateRange = {
  field: string
  from: string
  to: string
}

/** What to compute, as the URL's `aggregate` parameter carries it: everything but the filter and the search. */
type AggregateSpec = {
  aggregate: Aggregate
  /** The numeric field; `count` without one counts rows. */
  field?: string | undefined
  groupBy?: string | undefined
  bucket?:
    | {
        field: string
        unit: TimeBucket
      }
    | undefined
  range?: AggregateRange | undefined
}

/**
 * What `ResourceService.aggregate` computes: one value over the rows that match `filter` and `search` (and fall in
 * `range`), with a value per `groupBy` value or per `bucket` of a date field beside it.
 */
type AggregateQuery<F = Record<string, unknown>> = AggregateSpec & {
  filter: F
  search?: string | undefined
}

type AggregateGroup = {
  group: string
  value: number | null
}

/** `bucket` is the step's first day, `2026-12-01`. */
type AggregatePoint = {
  bucket: string
  value: number | null
}

/** `null` where there is nothing to average or compare: no rows, or none with a value. */
type AggregateResult = {
  value: number | null
  /** The rows it read. */
  count: number
  groups?: readonly AggregateGroup[] | undefined
  series?: readonly AggregatePoint[] | undefined
  /** The client read only the first rows of a larger set (`listAll`'s cap). */
  truncated?: boolean | undefined
}

/** How a tile draws its metric: a number, bars per `groupBy` value, or a line per `timeBucket` step. */
declare const TileKind: {
  readonly stat: "stat"
  readonly bars: "bars"
  readonly line: "line"
}
type TileKind = (typeof TileKind)[keyof typeof TileKind]

/** One tile of the layout, by its metric's id. */
type DashboardTile = {
  metric: string
  /** Default `line` for a metric with a `timeBucket`, `bars` for one with a `groupBy`, else `stat`. */
  kind?: TileKind
  /** Columns it spans in the grid. Default 1, 2 for a chart. */
  span?: 1 | 2
}

type DashboardOptions = {
  id: string
  label?: Text
  metrics: readonly AnyMetric[]
  /** In order; every metric as its default tile by default. */
  layout?: readonly DashboardTile[]
}

type ResolvedTile = {
  readonly metric: AnyMetric
  readonly kind: TileKind
  readonly span: 1 | 2
}

type Dashboard = {
  readonly id: string
  readonly options: DashboardOptions
  readonly label: string | undefined
  readonly locale: Locale | undefined
  readonly metrics: readonly AnyMetric[]
  /** A copy worded in `locale`, its metrics too. */
  in(locale: Locale | undefined): Dashboard
  metric(id: string): AnyMetric | undefined
  /** The layout's tiles whose resource the session may list; the others leave the dashboard. */
  tiles(context?: CheckContext): readonly ResolvedTile[]
  /** An unknown metric, or one the session can't read, with why. */
  checkMetric(id: string, context?: CheckContext): Decision
  /** Every tile's value, by metric id, loaded together; a metric that fails rejects the whole load. */
  load(options?: MetricLoadOptions): Promise<Readonly<Record<string, MetricValue>>>
}

/** Metrics laid out as tiles: stats, bars and lines, each linking to the list it counts. */
declare function defineDashboard(options: DashboardOptions): Dashboard

/** How a metric's value reads: `currency` in the metric's `currency` or the app's, `percent` from a ratio. */
declare const MetricFormat: {
  readonly number: "number"
  readonly currency: "currency"
  readonly percent: "percent"
}
type MetricFormat = (typeof MetricFormat)[keyof typeof MetricFormat]

/** What a metric's value is compared with. */
declare const Compare: {
  readonly previousPeriod: "previousPeriod"
}
type Compare = (typeof Compare)[keyof typeof Compare]

/** Where a value stands against its `limit`: under 80% of it, from 80%, and at or past it. */
declare const LimitLevel: {
  readonly under: "under"
  readonly near: "near"
  readonly reached: "reached"
}
type LimitLevel = (typeof LimitLevel)[keyof typeof LimitLevel]

/** A ceiling read when the metric loads: the plan's seats, the storage bought. `undefined` or `null` is no limit. */
type MetricLimit = number | ((context: CallContext) => number | null | undefined | Promise<number | null | undefined>)

/** The last `days` up to now, over the rows' date `field`. */
type MetricPeriod = {
  field: string
  days: number
}

type MetricOptions<T, F, Id = unknown> = {
  id: string
  /** Default `resources.<key>.metrics.<id>` in the locale, else the id. */
  label?: Text
  description?: Text
  aggregate: Aggregate
  /** The numeric field; `Aggregate.count` without one counts rows. */
  field?: Path<T> | (string & {})
  /** Only rows that match it count; the tile's link opens the list with it. */
  filter?: Partial<F>
  /** A value per value of this field beside the total: a bar per status. */
  groupBy?: Path<T> | (string & {})
  /** A value per step of `period`: a line over the last 30 days. Needs `period`. */
  timeBucket?: TimeBucket
  /** Only rows in the last `days` count. */
  period?: MetricPeriod
  /** `Compare.previousPeriod`: the same aggregate over the `days` before. Needs `period`. */
  compare?: Compare
  /**
   * Default `MetricFormat.number`, or `currency` over an amount in minor units; a function gets the stored value and
   * the locale.
   */
  format?: MetricFormat | ((value: number, locale: Locale) => string)
  /** For `MetricFormat.currency`: the ISO 4217 code; the field's, then the app's by default. */
  currency?: string
  /**
   * The value is whole minor units (cents): it reads as 12.34 €, and `value`, `target` and the rows keep 1234. The
   * field's by default.
   */
  minorUnits?: boolean
  /** A goal, in the unit the rows are stored in: the value's `progress` is its share of it. */
  target?: number
  /**
   * A ceiling the value counts toward, in the rows' unit: a number, or read as the metric loads,
   * `({ signal }) => plan.load({ signal }).then((data) => data.seats)`. The value gets its `limit`, `usage` and `level`.
   */
  limit?: MetricLimit
  /** Lower is better (costs, failures): a rise is the bad direction. */
  invert?: boolean
  /** Where the tile links: a `defineView` of the resource by default. */
  view?: View<T, F, Id>
}

type MetricLoadOptions = RunOptions & {
  /** The end of the period: now by default. Pass the same one to a server render and the browser. */
  now?: Date | number | undefined
}

type MetricValue = {
  readonly id: string
  readonly value: number | null
  readonly formatted: string
  /** With `compare`: the aggregate over the period before. */
  readonly previous?: number | null | undefined
  /** With `compare`: `(value - previous) / |previous|`, `null` when there's nothing to compare with. */
  readonly change?: number | null | undefined
  readonly target?: number | undefined
  /** With `target`: `value / target`. */
  readonly progress?: number | null | undefined
  /** With `limit`: the ceiling, as it was read. */
  readonly limit?: number | undefined
  /** With `limit`: `value / limit`, `null` without a value. */
  readonly usage?: number | null | undefined
  /** With `limit`: `near` from 80% of it, `reached` at 100%; a tile shows them as warning and destructive. */
  readonly level?: LimitLevel | undefined
  readonly groups?: readonly AggregateGroup[] | undefined
  readonly series?: readonly AggregatePoint[] | undefined
  /** With `period`: the window it covers, ISO instants. */
  readonly range?:
    | {
        readonly from: string
        readonly to: string
      }
    | undefined
  /** The rows it counted. */
  readonly count: number
  /** Computed in the browser from the first rows of a larger set. */
  readonly truncated: boolean
}

type MetricUrlOptions = ViewUrlOptions & {
  now?: Date | number | undefined
}

/** A metric is a query of its value: `queryOptionsOf(metric, { me })` reads it on the app's TanStack Query. */
type Metric<T, F = Record<string, unknown>, Id = unknown> = NamedQuery<MetricValue> & {
  readonly id: string
  readonly options: MetricOptions<T, F, Id>
  readonly resource: Resource<T, Id, F>
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  readonly label: string
  readonly description: string | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Metric<T, F, Id>
  /** What it asks the service for: the period's window ends at `now`. */
  query(options?: { now?: Date | number | undefined }): AggregateQuery<F>
  /** Whether the session may read the resource's list. */
  check(context?: CheckContext): Decision
  /**
   * Through the service's `aggregate`, else by reading the rows (up to `metricRowsLimit`) and computing it here. A
   * session that can't read the list rejects with the tagged refusal.
   */
  load(options?: MetricLoadOptions): Promise<MetricValue>
  /** `null` reads as an empty value: "–". */
  format(value: number | null): string
  /** A value of `load` as people see it, for a chart or an agent: 1234 cents as 12.34, any other as it is. */
  shown(value: number): number
  /** The list filtered as the metric counts: its filter and, where the resource filters on it, the period. */
  url(options?: MetricUrlOptions): string
}

type AnyMetric = Metric<any, any, any>

/**
 * A number from a resource's rows: `count`, `sum`, `avg`, `min` or `max` of a field, filtered, over a period, grouped
 * or per time step, compared with the period before. The service computes it where it has `aggregate`
 * (`restService({ aggregate: true })` asks the backend); otherwise it's computed from the rows.
 */
declare function defineMetric<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: MetricOptions<NoInfer<T>, NoInfer<F>, NoInfer<Id>>,
): Metric<T, F, Id>
```

<!-- /reference -->

<!-- reference /features/react use-dashboard -->

```ts
type UseDashboardOptions = {
  /** The end of every period: the time it mounted by default. */
  now?: Date | number
  enabled?: boolean
}

type DashboardState = {
  /** Worded in the layer's language. */
  dashboard: Dashboard
  /** The tiles the session may read, each with its value. */
  tiles: readonly DashboardTileState[]
  isLoading: boolean
  /** The end of the periods the values cover. */
  now: number
  refetch: () => void
}

/** Every tile of a dashboard the session may read, each metric loaded and cached on its own. */
declare function useDashboard(source: Dashboard, read?: UseDashboardOptions): DashboardState
```

<!-- /reference -->

## 11. Drafts, flows and consent

### 11.1 `defineDraft`: unsaved changes

A draft keeps a form's latest values and guards them: `ResourceForm` uses one when given `draft`, and a form of your own uses `useDraft` or the controller directly.

```tsx
import { DraftPersist, FlushOn } from "@eskais/app-sdk/features"

export function EditOrder({ id }: { id: number }) {
  return (
    <ResourceForm
      resource={orders}
      id={id}
      draft={{
        guard: true,
        persist: DraftPersist.local,
        flushOn: [FlushOn.routeChange, FlushOn.back, FlushOn.pagehide, FlushOn.sessionEnd],
      }}
    />
  )
}
```

- **Saves run one at a time.** `save(values)` resolves once the store holds them; only the latest save asked meanwhile runs after it, and values equal to the stored ones aren't saved again. `change(values)` records the latest values (the snapshot turns dirty) and `flush()` saves them when they differ. `ResourceForm` calls `change` on every edit and `flush` 400 ms later.
- **Where it's kept:** `DraftPersist.memory` (default) for this page's life, `DraftPersist.local` in `localStorage`, or any `PreferencesStore` (see [Views and preferences](#10-views-and-preferences)). A stored draft older than `ttl` (a week by default) isn't offered.
- **`guard`:** `true` asks before losing changes on closing the tab (`beforeunload`) and on in-app navigation through the `DataLayer`'s router (TanStack Router, hash, history, Next.js), with `useDialogs`' confirm in the catalog's words, or `ask`. `false` asks nothing; left out, only the tab asks, and the router too when there's an `ask`. A Next.js `<Link>` doesn't go through the router adapter.
- **`flushOn`** saves the latest values at once:
  - `FlushOn.back` on `popstate`;
  - `FlushOn.routeChange` when the route changes, and when `attach`'s detach runs (the form unmounts);
  - `FlushOn.sessionEnd` inside `endSession`, which waits for the save, so an idle sign-out keeps what was typed; and when the session's user signs out without calling it;
  - `FlushOn.pagehide`.
- **Status:** the snapshot's `status` is `DraftStatus.idle`, `dirty`, `saving`, `saved` or `error`, with the failure in `error`.
- **Attaching:** `attach({ router, session, target, ask })` does both from an effect: it guards the tab and the router, and listens for the `flushOn` events. It returns the detach.
- **Restoring:** `load()` reads a stored draft, `checkRestore()` says whether there's one, `restore()` hands it over once (and throws the tagged refusal, worded by the catalog's `noDraft`, when there's none), `discard()` forgets it. `ResourceForm` offers a stored one with its date, and exposes `restore` and `discard` to agents.

<!-- reference /features draft -->

```ts
declare const DraftStatus: {
  readonly idle: "idle"
  readonly dirty: "dirty"
  readonly saving: "saving"
  readonly saved: "saved"
  readonly error: "error"
}
type DraftStatus = (typeof DraftStatus)[keyof typeof DraftStatus]

/**
 * When a draft saves its latest values at once. `sessionEnd` saves inside `endSession`, which waits for the save, and
 * when the session's user signs out without it.
 */
declare const FlushOn: {
  readonly back: "back"
  readonly routeChange: "route-change"
  readonly sessionEnd: "session-end"
  readonly pagehide: "pagehide"
}
type FlushOn = (typeof FlushOn)[keyof typeof FlushOn]

/**
 * What happens to a draft a previous visit stored. `offer` keeps it in `stored` until `restore()`, so the screen can ask;
 * `auto` puts it back as it loads, in `useDraftState`'s values and `useDraft`'s `restored`.
 */
declare const DraftRestore: {
  readonly offer: "offer"
  readonly auto: "auto"
}
type DraftRestore = (typeof DraftRestore)[keyof typeof DraftRestore]

type DraftOptions = {
  key: string | (() => string)
  /** Default `DraftPersist.memory`, for this page's life. */
  persist?: DraftPersist | PreferencesStore
  /** In ms. Default a week. */
  ttl?: number
  /** Resolves to true to leave the changes. */
  ask?: () => Promise<boolean>
  /**
   * `true` asks on closing the tab and on navigation through the `DataLayer`'s router (`useDialogs`' confirm, or
   * `ask`). `false` asks nothing; left out, only the tab asks, and the router too when there's an `ask`.
   */
  guard?: boolean
  flushOn?: readonly FlushOn[]
  /** Default `DraftRestore.offer`. */
  restore?: DraftRestore
}

type StoredDraft<V> = {
  values: V
  savedAt: Date
}

type DraftSnapshot = {
  dirty: boolean
  stored:
    | {
        savedAt: Date
      }
    | undefined
  status: DraftStatus
  /** Why the last save failed. */
  error: AppError | undefined
}

type Draft<V> = {
  readonly options: DraftOptions
  key(): string
  getSnapshot(): DraftSnapshot
  subscribe(listener: () => void): () => void
  setDirty(dirty: boolean): void
  /** Saved on the next `flush` or `flushOn` event. */
  change(values: V): void
  /**
   * One save at a time; only the latest asked meanwhile runs after it. Values equal to the stored ones aren't saved
   * again. Resolves once the store holds them.
   */
  save(values: V): Promise<void>
  /** Saves the latest `change` when it differs from what's stored. */
  flush(): Promise<void>
  load(): Promise<StoredDraft<V> | undefined>
  /** Refuses when there's no draft loaded to restore. */
  checkRestore(): Decision
  /** The loaded draft, which it forgets; throws the tagged refusal of `checkRestore` when there's none. */
  restore(): StoredDraft<V>
  discard(): void
  /**
   * Asks before leaving unsaved changes (the tab, and in-app navigation through `router` when there's an `ask` or the
   * options' one) and saves at once on each `flushOn` event. Returns the detach, which flushes too with
   * `FlushOn.routeChange`.
   */
  attach(context?: AttachContext): () => void
}

declare function defineDraft<V>(options: DraftOptions): Draft<V>
```

<!-- /reference -->

`useDraft(options)` makes the draft for a component: it loads what a previous visit stored and attaches it to the `DataLayer`'s router and session, which guards the tab and, with `guard`, the router, and listens for `flushOn`. It returns the snapshot (`dirty`, `stored`, `status`, `error`) with `draft`.

<!-- reference /features/react use-draft -->

```ts
type DraftState<V, Value = Partial<V> | undefined> = DraftSnapshot & {
  draft: Draft<V> | undefined
  /** With `restore: DraftRestore.auto`, the draft a previous visit stored, put back as it loaded. */
  restored: StoredDraft<V> | undefined
  /**
   * The last `change`, or the draft put back with `DraftRestore.auto`, else the initial values `useDraft` was given:
   * a `Partial` without them, since `bind` fills one field at a time.
   */
  value: Value
  /** Keeps the values as `value` and in the draft, which saves them on the next `flush` or `flushOn` event. */
  change: (values: NonNullable<Value>) => void
  /**
   * A text field's props for the draft (`bind()` when the draft is a string, `bind("text")` for one of its text
   * fields): the value, `change` on each keystroke and `flush` when the field loses focus.
   */
  bind: (...key: V extends string ? [] : [key: TextKey<V>]) => DraftFieldProps
}

/**
 * Loads what a previous visit stored, guards the tab (and, with `guard`, in-app navigation through the `DataLayer`'s
 * router) and saves at once on each `flushOn` event.
 */
declare function useDraft<V>(options: DraftOptions | undefined, initial: V): DraftState<V, V>
declare function useDraft<V>(options: DraftOptions | undefined): DraftState<V>
```

<!-- /reference -->

`restore: DraftRestore.auto` puts a stored draft back as it loads: `useDraft` returns it as `restored`. `DraftRestore.offer`, the default, keeps it in `stored` until `restore()`. `useDraftState(draft, initial)` keeps a draft's values without a `DataLayer`: it loads, restores with `auto` unless the person typed first, saves on each `set`, and `discard()` shows `initial` again.

```tsx
const noteDraft = defineDraft<Note>({ key: "note:new", persist: DraftPersist.local, restore: DraftRestore.auto })
const { values, set, discard } = useDraftState(noteDraft, { title: "" })
```

<!-- reference /features/react use-draft-state -->

```ts
type DraftValueState<V> = DraftSnapshot & {
  /** What's shown: `initial`, the stored draft once it loads with `DraftRestore.auto`, then each `set`. */
  values: V
  /** Shows `next` and saves it to the draft's store; equal values aren't saved again. */
  set(next: V | ((current: V) => V)): void
  /** Puts the stored draft's values back, for `DraftRestore.offer`; refused when there's none. */
  restore(): Decision
  /** Forgets the draft, stored values included, and shows `initial` again. */
  discard(): void
}

/**
 * Values kept in a `defineDraft`, without a `DataLayer`: they load from its store, are saved on each `set` and survive
 * a reload with `persist: DraftPersist.local`. With `restore: DraftRestore.auto` a stored draft replaces `initial` as
 * it loads, unless `set` ran first; otherwise it waits in `stored` for `restore()`.
 */
declare function useDraftState<V>(draft: Draft<V>, initial: V): DraftValueState<V>
```

<!-- /reference -->

### 11.2 `defineFlow`: multi-step forms

A flow is a form split into steps. Each step checks only its own fields, then an optional async guard; the progress is kept as a draft so a reload resumes it.

```tsx
import { defineConsent, defineFlow, DraftPersist, FlushOn, type ConsentRecord } from "@eskais/app-sdk/features"
import { msg } from "@eskais/app-sdk"

type NewCustomer = { name: string; email: string; countryId: number; taxId?: string; terms?: ConsentRecord | null }

export const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

export const newCustomerFlow = defineFlow<NewCustomer>({
  id: "newCustomer",
  schema: newCustomer,
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  steps: [
    {
      id: "details",
      fields: ["name", "email"],
      guard: async (values, { signal }) =>
        (await emailIsFree(values.email, signal)) || { allowed: false, reason: msg("customers.emailTaken") },
    },
    { id: "billing", fields: ["countryId", "taxId"] },
    { id: "terms", consents: [terms] },
  ],
  run: (values, context) => customerService.create(values, context),
})
```

- **Checking a step:** `fields` are checked against the flow's `schema` (or the step's own `schema`), then its `consents`, then `guard`. A guard answers `true` or nothing to go on, `false` to refuse with the catalog's `flow.refused`, or a refusal whose reason may be a message. One guard runs at a time, and `back` stops it.
- **`skip(values)`** leaves a step out while it's true; `index` and `steps` count only the steps that apply.
- **Moves** (`next`, `back`, `goTo`, `complete`) resolve to `true` or a `FlowRefusal` (`{ allowed: false, reason, kind, issues }`), never throw for a refused move. `goTo` jumps back at once and forward only through `next`, step by step. `complete` checks every step, parses the values with the schema (with the consent records) and runs `run`; its error is thrown and the flow stays editable.
- **Runs:** `flow.open({ locale, session, key })` makes a run with its own values and progress. `run.attach({ router, session, ask })` asks before leaving and saves on the `flushOn` events, from an effect; `run.close()` stops a running guard and detaches.
- **Progress** is a draft under `flow:<id>`, or `flow:<id>:<key>` with `open({ key })`, so two people on one browser don't share it. `forget` lists fields never stored (a password). `resume()` resolves `true` when a previous visit kept progress, and `resumed` holds its date.
- **Leaving** a begun flow asks first (`guard`, true by default), as a draft's `guard` does.
- **Texts:** a step's label defaults to `flows.<flow>.steps.<step>` and its description to `flows.<flow>.descriptions.<step>` in the locale.
- The flow blocks turn a refusal into the error an agent's step throws, tagged like `action-refusal`'s.

`useFlow(flow, { key })` opens one run per component with the `DataLayer`'s locale, session, router and dialogs, resumes stored progress and guards leaving. The `resource-flow` block's `ResourceFlow` draws it: an ordered progress list, each step's `FormField`s, a step's consents as `ConsentField`s, and `next`, `back`, `goTo` and `complete` for agents, which fail with the reason ("`next` was refused: This email is already registered.").

<!-- reference /features flow -->

```ts
/** `true` or nothing goes on; `false` refuses with the catalog's `flow.refused`; a refusal refuses with its reason. */
type FlowGuardAnswer = boolean | Denial | TextRefusal | Decision | undefined

type FlowGuardContext = {
  signal: AbortSignal
  session: Session | undefined
  locale: Locale | undefined
}

type FlowStepOptions<V> = {
  id: string
  /** Default `flows.<flow>.steps.<step>` in the locale, or the id. */
  label?: Text
  /** Default `flows.<flow>.descriptions.<step>` in the locale, when it has one. */
  description?: Text
  /** Checked against the flow's `schema`, and only they. */
  fields?: readonly (keyof V & string)[]
  /** Instead of `fields`. */
  schema?: StandardSchema
  consents?: readonly Consent[]
  /** Runs once the step is valid, before moving on. */
  guard?: (values: Partial<V>, context: FlowGuardContext) => FlowGuardAnswer | Promise<FlowGuardAnswer>
  /** Leaves the step out while it's true. */
  skip?: (values: Partial<V>) => boolean
}

/** The flow's effect once every step passed: it gets the parsed values. */
type FlowEffect<V> = (values: V, context: CallContext) => Promise<unknown>

type FlowOptions<V> = {
  run: FlowEffect<V>
  id: string
  /** `fields` steps check their part of it; completing parses all of it. */
  schema: StandardSchema<unknown, V>
  steps: readonly FlowStepOptions<V>[]
  initial?: Partial<V>
  /** Where progress is kept so a reload resumes. Default `DraftPersist.memory`. */
  persist?: DraftPersist | PreferencesStore
  /** In ms. Default a week. */
  ttl?: number
  /** Fields never stored with the progress. */
  forget?: readonly (keyof V & string)[]
  /** Asks before leaving a begun flow, on closing the tab and on in-app navigation. Default true. */
  guard?: boolean
  flushOn?: readonly FlushOn[]
}

type FieldIssue = {
  path: string
  message: string
}

type FlowRefusal = Denial & {
  kind: RefusalKind
  issues: readonly FieldIssue[]
}

type FlowMove = true | FlowRefusal

type FlowStepView = {
  id: string
  label: string
  description: string | undefined
  state: FlowStepState
}

type FlowSnapshot<V> = {
  values: Partial<V>
  step: string
  /** Among the steps that apply, from 0. */
  index: number
  /** Skipped steps left out. */
  steps: readonly FlowStepView[]
  first: boolean
  last: boolean
  status: FlowStatus
  /** After a refused `next`. */
  issues: readonly FieldIssue[]
  refusal: string | undefined
  resumed: Date | undefined
}

type FlowProgress<V> = {
  values: Partial<V>
  step: string
}

type FlowOpenOptions = {
  /** Default the app's language. */
  locale?: Locale | undefined
  /** Default the locale's. */
  labels?: FlowLabels | undefined
  session?: Session | undefined
  /** Keeps one person's stored progress apart from another's. */
  key?: string | undefined
}

type FlowRun<V> = {
  readonly flow: Flow<V>
  readonly draft: Draft<FlowProgress<V>>
  getSnapshot(): FlowSnapshot<V>
  subscribe(listener: () => void): () => void
  /** Each change is kept with the progress. */
  change(values: Partial<V>): void
  changeFields(values: Readonly<Record<string, unknown>>): void
  /** Checks the current step's fields, consents and guard first. */
  next(): Promise<FlowMove>
  /** Keeps every value, and stops a guard that's running. */
  back(): FlowMove
  /** A step before the current one at once; one after it through `next`, step by step. */
  goTo(step: string): Promise<FlowMove>
  /** Checks every step, parses the values and runs `run`, whose error it throws. */
  complete(): Promise<FlowMove>
  /** True when a previous visit kept progress. */
  resume(): Promise<boolean>
  restart(): void
  /**
   * Asks before leaving a begun flow (the tab, and in-app navigation through `router` with an `ask`) and saves at once
   * on the flow's `flushOn` events. Returns the detach.
   */
  attach(context?: AttachContext): () => void
  /** Stops a guard that's running and detaches what `attach` hooked into the page. The stored progress stays. */
  close(): void
}

type Flow<V> = {
  readonly id: string
  readonly options: FlowOptions<V>
  /** A run of the flow, with its own values and stored progress, until `close`. */
  open(options?: FlowOpenOptions): FlowRun<V>
  /** A consent's issue carries the `consent.required` code. Other fields pass as they are. */
  stepSchema(step: string): StandardSchema<Record<string, unknown>, Record<string, unknown>>
}

declare function defineFlow<V>(options: FlowOptions<V>): Flow<V>
```

<!-- /reference -->

<!-- reference /features/react use-flow -->

```ts
type FlowState<V> = FlowSnapshot<V> & {
  run: FlowRun<V>
}

type UseFlowOptions = {
  /** Keeps one person's stored progress apart from another's, as their user id. */
  key?: string
}

/**
 * Resumes the progress a previous visit stored, asks before leaving a begun flow (closing the tab, in-app navigation)
 * and saves at once on the flow's `flushOn` events.
 */
declare function useFlow<V>(flow: Flow<V>, options?: UseFlowOptions): FlowState<V>
```

<!-- /reference -->

### 11.3 `defineConsent`: versioned legal acceptances

A consent is a checkbox whose value is the record a server keeps: `{ document, version, acceptedAt }`.

```tsx
import { defineConsent, withConsents } from "@eskais/app-sdk/features"

const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

export function SignUp() {
  return (
    <Form schema={withConsents(signup, [terms])} onSubmit={signUp}>
      <ConsentField consent={terms} showVersion />
    </Form>
  )
}
```

- `required` is true by default: an unchecked or older-version value refuses with the catalog's `consent.required`, and the field's schema issue carries the code `ConsentIssue.required` with `{ document }`. An optional consent left unchecked parses as `null`.
- `withConsents(schema, consents)` adds each consent's field (`field`, the document's id by default) to a form's schema.
- The title defaults to `consents.<document>` in the locale. The `resource-consent` block's `ConsentField` renders the catalog's `consent.accept` sentence with the document's link inside its `<link>…</link>` tag, through `RichText`, so the link sits inside each language's sentence.
- A flow step asks for consents with `consents`.

<!-- reference /features consent -->

```ts
type ConsentRecord = {
  readonly document: string
  readonly version: string
  readonly acceptedAt: string
}

/** Carries `{ document }`. */
declare const ConsentIssue: {
  readonly required: "consent.required"
}
type ConsentIssue = (typeof ConsentIssue)[keyof typeof ConsentIssue]

type ConsentOptions = {
  document: string
  /** A record of another version doesn't count. */
  version: string
  /** Default true. */
  required?: boolean
  /** Default `consents.<document>` in the locale, or the id. */
  title?: Text
  href: string
  /** Default the document's id. */
  field?: string
}

type ConsentCheckOptions = {
  /** Default the app's language. */
  locale?: Locale | undefined
  /** Default the locale's. */
  labels?: ConsentLabels | undefined
}

type Consent = {
  /** The document's id. */
  readonly id: string
  readonly version: string
  readonly required: boolean
  readonly href: string
  readonly field: string
  readonly options: ConsentOptions
  /** In the app's language unless given a `locale`. */
  title(locale?: Locale): string
  /** Accepted now, or at `at`. */
  accept(at?: Date): ConsentRecord
  isAccepted(value: unknown): value is ConsentRecord
  /** Refuses with the catalog's `consent.required` when required and `value` isn't this version's record. */
  check(value: unknown, options?: ConsentCheckOptions): Decision
  /** Accepts `null` when not required. Its issue's message is the code `consent.required`, with `{ document }`. */
  readonly schema: StandardSchema<unknown, ConsentRecord | null>
}

declare function defineConsent(options: ConsentOptions): Consent

/** The parsed values keep the accepted records, `null` for an optional one left unchecked. */
declare function withConsents(
  schema: StandardSchema | undefined,
  consents: readonly Consent[],
): StandardSchema<Record<string, unknown>, Record<string, unknown>>
```

<!-- /reference -->

### 11.5 Lines: `ResourceLines` and nested field errors

A record edited with its lines (an order's products, quantities and unit costs) declares them as a `lines` field, or an inline `hasMany` when they are a resource; `ResourceForm` draws them with the `resource-lines` block, saved with the record.

```ts
import { quantityTimes } from "@eskais/app-sdk"

import { lines, money, number, relation } from "@/components/ui/fields"

// In the resource's fields
lines: lines(
  {
    productId: relation(() => products, { label: "Product", show: "name", load: true, required: true }),
    quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
    unitCost: money({ label: "Unit cost", required: true }),
  },
  { label: "Lines", total: { amount: quantityTimes("unitCost") } },
)
```

- `total` shows a running total under the lines, formatted with `useFormat` (a line whose amount isn't a number counts as 0).
- Without a `layout`, lines are a table, and groups on a narrow screen. `layout: LinesLayout.groups` always draws each line as a group named by `lines.line` ("Line 1") with plain field labels, instead of table rows whose cells read "Product 1". Add (`lines.add`, "Add line") puts the focus in the new line's first field, and a line's Remove (`lines.remove`, "Remove line 2") gives it back to Add.
- The block itself takes `labels` (any of `LinesLabels`, for one form's words) and `control(column, line)`, a cell's own control inside its `FormField`: a `NativeSelect` whose options read "Wing nut M6 (WN-M6)".
- Lines are added, removed and moved up or down with buttons named by the line's number, from the keyboard; agents use the lines' group (`add`, `remove`, `moveUp`, `moveDown`), refused with why.
- A server's field error that names a line, `lines[2].quantity` as Spring writes it or `lines.2.quantity`, lands on that cell; one at `lines` shows under the table.

<!-- reference . forms -->

```ts
/**
 * A field's own rule over the whole form: an error message (`msg(…)` is worded in the app's language), or `undefined`
 * when the value passes. It runs on submit and when the field loses focus.
 */
type FieldCheck = (value: unknown, values: Values) => string | MessageRef | undefined

/** What a form needs of a field to check it and send it. */
type CheckedField = {
  key: string
  validate?: FieldCheck | undefined
  transient?: boolean | undefined
  /** A method, so a resolved field's `hidden` over its row type fits. */
  hidden?(
    values: Values,
    context?: {
      row: unknown
      values: Values
      session: Session | undefined
    },
  ): boolean
}

/** The record a form edits (`undefined` in a create) and the session, for the fields' `hidden`. */
type FieldCheckContext = {
  row?: unknown
  session?: Session | undefined
}

/** A server error on one field of one row: `rows[2].sku` is `{ index: 2, field: "sku" }`. */
type RowFieldError = {
  index: number
  field: string
  message: string
  code?: string
}

type FormErrorTexts = {
  /** Each field error worded by its code, by its form path. */
  fields: Record<string, string>
  /** What isn't on a field: `undefined` for a validation failure whose fields say it all. */
  root: string | undefined
}

type FormErrorTextOptions = FieldTextOptions & {
  locale?: Locale | undefined
  label?: FieldLabel | undefined
  /** The `DataLayer`'s `labels.errors`, for a reason the locale doesn't word. */
  fallback?: Readonly<Record<ErrorReason, string>> | undefined
}

/** Retried with the form's values and `input` over them: `{ skipConflicts: true }`. */
type ActionFormRetry = {
  label: Text
  input: Readonly<Record<string, unknown>>
}

/** An answer that isn't done: the form stays open with `message`, and `retry` when it can go on. */
type PartialAnswer = {
  message: Text
  retry?: ActionFormRetry
}

type ActionAnswer<R> =
  | {
      result: R
      error?: undefined
    }
  | {
      result?: undefined
      error: AppError
    }

/** How a record's lines are drawn: rows of one table, or one labelled group of fields per line ("Line 1"). */
declare const LinesLayout: {
  readonly table: "table"
  readonly groups: "groups"
}
type LinesLayout = (typeof LinesLayout)[keyof typeof LinesLayout]

/**
 * A running total under a list of lines: each line's amount, summed, as money with a `currency`. Where the lines hold
 * amounts in minor units the total does too, in their currency; `minorUnits: false` says it counts something else.
 */
type LinesTotal = MoneyDef & {
  amount: (line: Readonly<Record<string, unknown>>) => number
}

/** `quantity × unitCost`, read as numbers from any line. */
declare function quantityTimes(price: string, quantity?: string): (line: Readonly<Record<string, unknown>>) => number
```

<!-- /reference -->

### 11.6 Recurring series: `recurrence`

A booking, a shift or a class may repeat. The create form gets a `recurrence` field, the body carries the `Recurrence`, and the server makes the series. When some dates are taken it answers 409 with them, and the person can save the free ones only.

```tsx
import { data, defineAction, defineResource, restService, Stage } from "@eskais/app-sdk"
import { SeriesScope, seriesScopes } from "@eskais/app-sdk/features"

import { choice, date, number, recurrence } from "@/components/ui/fields"

export const bookings = defineResource("bookings", {
  one: "Booking",
  other: "Bookings",
  service: restService("/api/bookings"),
  title: (row) => row.date,
  fields: {
    id: number(),
    date: date({ label: "Date", required: true }),
    repeat: recurrence({ label: "Repeats", only: Stage.create, series: { start: "date" } }),
    seriesId: data(z.optional(z.string())),
  },
})

export const cancelBooking = defineAction(bookings, {
  id: "bookings.cancel",
  label: "Cancel",
  input: { scope: choice(seriesScopes, { label: "Which ones", offered: [SeriesScope.single, SeriesScope.following] }) },
  defaults: { scope: SeriesScope.single },
  hidden: { scope: (_values, { row }) => row.seriesId === undefined },
  run: (booking, input, context) => cancel(booking, input.scope, context),
})
```

- A `Recurrence` is `{ frequency, interval?, until? | count? }`: `RecurrenceFrequency.daily` or `weekly`, every `interval` days or weeks from the record's own day, up to `until` (a `YYYY-MM-DD` day, inclusive) or for `count` dates in all. A series has at most 366 dates.
- In `ResourceForm`, the field is `RecurrenceField`: Doesn't repeat, Every day or Every week, then a last date or a number of dates. With `series.start` naming the first day's field, it says "6 dates, the last on 30 Dec 2026". A record that doesn't repeat sends no value.
- A create the server refuses with 409 and the taken dates in its body (`ServiceError.cause`) as `conflicts` (or `conflictingDates`, `dates`), each a day, an ISO date-time or `{ date | start, reason }`, shows them in `SeriesConflictAlert`. Its "Save available dates only" sends the body again with `series.skip` set: `skipConflicts: true` by default, another flag name, or a function of the body.
- A series create may answer `{ items, skipped }`: the form toasts "4 saved; 2 dates skipped" and calls `onSaved` with the first record. One record saves as any other.
- An act on one record of a series ("Cancel", "Move") asks how far it reaches with a `choice` of `seriesScopes`: `SeriesScope.single`, `following` (and `all` when listed), worded from the catalog's `series.scope.*`, and left out for a record not in a series, so the input schema's default applies.
- The words are the catalog's `series.*`.

<!-- reference /features recurrence -->

```ts
/** How often a series repeats. */
declare const RecurrenceFrequency: {
  readonly daily: "daily"
  readonly weekly: "weekly"
}
type RecurrenceFrequency = (typeof RecurrenceFrequency)[keyof typeof RecurrenceFrequency]

/**
 * A repeating record, as a `FieldKind.recurrence` field holds it and the create body sends it: every `interval`
 * days or weeks from the record's own day, until a day (inclusive) or for `count` dates in all.
 */
type Recurrence = {
  frequency: RecurrenceFrequency
  /** Default 1. */
  interval?: number | undefined
  until?: PlainDate | undefined
  count?: number | undefined
}

/** A date of a series the server can't take, and why when it says. */
type SeriesConflict = {
  date: PlainDate
  reason?: string | undefined
}

/** What a series create answers: the records it made, and the dates it skipped. */
type SeriesCreated<T> = {
  items: T[]
  skipped: PlainDate[]
}

/** How a create retries without its taken dates: the flag to send (default `skipConflicts: true`), or a function. */
type SeriesSkip = string | ((body: Record<string, unknown>) => Record<string, unknown>)

/** A `FieldKind.recurrence` field's series: the field holding its first day, and how a retry skips taken dates. */
type SeriesFieldOptions = {
  /** The field with the series' first day, for the dates the form shows. */
  start?: string
  skip?: SeriesSkip
}

/** Which records of a series an act reaches: this one, this and the ones after it, or the whole series. */
declare const SeriesScope: {
  readonly single: "single"
  readonly following: "following"
  readonly all: "all"
}
type SeriesScope = (typeof SeriesScope)[keyof typeof SeriesScope]

/** The scopes worded from the catalog's `series.scope.*`. */
declare const seriesScopes: import("../index.ts").Values<"all" | "following" | "single">
```

<!-- /reference -->

<!-- reference /features core -->

```ts
declare const DraftPersist: {
  readonly memory: "memory"
  readonly local: "local"
}
type DraftPersist = (typeof DraftPersist)[keyof typeof DraftPersist]
```

<!-- /reference -->

## 12. Background work

Work that goes on while a screen shows: a shared clock, a read repeated until its answer is final, a server lock, a pushed stream of changes and a long server job. Each has a controller without React (`subscribeNow`, `pollUntil`, `createLease`, `defineLive`, `defineJob`, from `@eskais/app-sdk/live`) and a hook in `@eskais/app-sdk/live/react`. Failures go through the `DataLayer`'s error policy and retry with the same `RetryOptions` (`{ attempts, delay }`) as [Errors](#4-errors-and-retries).

### 12.1 The clock: `useNow` and `useCooldown`

One timer per granularity serves the whole page, set to the next boundary each time: 200 rows with a countdown share one timer and none drifts. `useFormat`'s relative times and the idle timeout's countdown run on it too.

```tsx
import { Granularity } from "@eskais/app-sdk/live"
import { useCooldown, useNow } from "@eskais/app-sdk/live/react"
import { type ActionState } from "@eskais/app-sdk/react"

function DueIn({ dueAt }: { dueAt: number }) {
  const now = useNow(Granularity.minute)
  return now === undefined ? null : <span>{Math.ceil((dueAt - now) / 60_000)} min</span>
}

function ResendCode({ resend }: { resend: ActionState<{ nextAvailableAt: number }> }) {
  const cooldown = useCooldown(resend.result?.nextAvailableAt ?? resend.error?.retryAt)
  return <Button disabled={!cooldown.ready}>Resend</Button>
}
```

- `useNow(granularity)` is the time floored to `Granularity.second` (default) or `Granularity.minute`, and `undefined` on the server and while hydrating, so both renders agree.
- `useCooldown(nextAvailableAt)` takes an epoch in ms, a `Date` or an ISO string: a time the server returned, or an error's `retryAt` (from `Retry-After`). It counts whole seconds, is ready at the first second boundary at or after that time, and stops ticking once ready. Before the clock is known it's ready only when nothing waits.
- `useNow()` reads the shared clock; `subscribeNow` (`@eskais/app-sdk/live`) is the same without React.

<!-- reference /live/react use-now -->

```ts
/**
 * Floored to `granularity`, from one timer per granularity that every component shares. `undefined` on the server
 * and while hydrating.
 */
declare function useNow(granularity?: Granularity): number | undefined

/**
 * Ticks each second on the shared clock until ready, then stops. Ready at the first whole second at or after
 * `nextAvailableAt`.
 */
declare function useCooldown(nextAvailableAt: number | Date | string | undefined): Cooldown
```

<!-- /reference -->

### 12.2 Polling: `usePollUntil`

Reads until the answer is final: a payment verified after the provider's redirect, before its webhook lands.

```tsx
import { PollStatus } from "@eskais/app-sdk/live"
import { usePollUntil } from "@eskais/app-sdk/live/react"

const delivery = usePollUntil(
  ({ signal }) => reminderDelivery(order.id, signal),
  (status) => status.delivered,
  { enabled: sentAt !== undefined, key: sentAt, interval: 1000, timeout: 30_000 },
)
const note = delivery.status === PollStatus.error ? delivery.errorText : undefined
```

- The first wait is `interval` (1 s), each next one multiplied by `backoff` (1.5) up to `maxInterval` (30 s).
- A rate-limited read (429) isn't a failure: it waits until the error's `retryAt`, at least the current wait, and reads again; `timeout` still applies.
- Reads go through the `DataLayer`'s error policy, so a transient failure retries; a read that still fails ends in `PollStatus.error`.
- While the tab is hidden it waits (`PollStatus.paused`), unless `whileHidden`.
- `timeout` (in ms from the start, none by default) gives up after one last read with a `timeout` error coded `WorkErrorCode.pollTimedOut`, worded by the catalog's `work.pollTimedOut`.
- A new `key` starts again; `cancel()` ends in `PollStatus.cancelled` and `restart()` polls from the first read. The first read waits a tick, so StrictMode's second mount doesn't read twice.
- `pollUntil(read, isDone, options, observer)` is the loop without React. A read that throws rejects with its error, and `signal` rejects with an `aborted` one.

<!-- reference /live/react use-poll-until -->

```ts
type UsePollUntilOptions = Omit<PollOptions, "signal"> & {
  /** Default true. */
  enabled?: boolean | undefined
  /** A new key starts again. */
  key?: string | number | undefined
}

type PollState<T> = {
  status: PollStatus
  data: T | undefined
  error: AppError | undefined
  /** The error as a person reads it: the catalog's `work.pollTimedOut` when it gave up, its reason's text otherwise. */
  errorText: string | undefined
  /** Reads so far. */
  attempts: number
  /** The status becomes `cancelled`. */
  cancel(): void
  /** Polls again from the first read. */
  restart(): void
}

/**
 * Transient failures retry through the `DataLayer`'s error policy, reading pauses while the tab is hidden (`paused`),
 * and `timeout` gives up after a last read with `work.pollTimedOut`. The first read waits a tick, so StrictMode's
 * second mount doesn't read twice.
 */
declare function usePollUntil<T>(
  read: (context: CallContext) => Promise<T>,
  isDone: (data: T) => boolean,
  options?: UsePollUntilOptions,
): PollState<T>
```

<!-- /reference -->

Resource lists and counts polled with `refresh.interval` keep to the server's pace the same way ([8.2](#82-refresh-policy)).

### 12.3 Leases: `useLease`

Holds a server lock while a screen shows: a checkout, an edit lock on an order.

```tsx
import { LeaseStatus } from "@eskais/app-sdk/live"
import { useLease } from "@eskais/app-sdk/live/react"

const lease = useLease({
  key: order.id,
  start: (context) => leaseCall("POST", order.id, context),
  heartbeat: (context) => leaseCall("PATCH", order.id, context),
  end: (context) => leaseCall("DELETE", order.id, context, context.unloading),
})
const taken = lease.status === LeaseStatus.failed || lease.status === LeaseStatus.lost
```

- `start` rejects when someone else holds it (`LeaseStatus.failed`). A grant may carry `expiresAt` and a `token`, which the next calls get in their context.
- Heartbeats run every `every` ms: by default half the time left on the grant, or 30 s.
- A transient heartbeat failure shows as `LeaseStatus.renewing` and retries until the grant expires, or `retry.attempts` times (4) when it has no `expiresAt`, waiting exponentially from 1 s with jitter (`retry.delay`). A permanent one (`conflict`, `forbidden`, `not-found`, a validation or session error) loses it at once: `LeaseStatus.lost`, with its `error` and `errorText`.
- It's taken once, even under StrictMode's second mount, and given back on unmount, a new `key`, `enabled: false`, the session signing out, `endSession` (which waits for `end`) and `pagehide`. On `pagehide`, `end` gets `unloading: true`: send it with `fetch(…, { keepalive: true })` or `navigator.sendBeacon`, since nothing waits for it. A page restored from the back-forward cache takes it again.
- `acquire()` takes it again after it was lost or released; `release()` gives it back now.
- `createLease()` is the controller without React.

<!-- reference /live/react use-lease -->

```ts
type UseLeaseOptions = LeaseOptions & {
  /** Default true. */
  enabled?: boolean | undefined
  /** A new key gives the old lock back and takes the new one. */
  key?: string | number | undefined
}

type LeaseState = LeaseSnapshot & {
  errorText: string | undefined
  release(): void
  /** Takes it again after it was lost or released. */
  acquire(): void
}

/**
 * Taken once, even under StrictMode's second mount, and given back on unmount, `pagehide`, a new `key`, `endSession`
 * or the session signing out.
 */
declare function useLease(options: UseLeaseOptions): LeaseState
```

<!-- /reference -->

### 12.4 Live data: `defineLive` and `useLive`

A push source (an `EventSource`, a WebSocket, Firestore's `onSnapshot`) writes a resource's changes into the cache, so lists and records follow the server without polling.

```tsx
import { defineLive, LiveEventType } from "@eskais/app-sdk/live"
import { useLive } from "@eskais/app-sdk/live/react"

export const ordersLive = defineLive(orders, {
  subscribe(sink) {
    const source = new EventSource("/api/live/orders")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", (event) => sink.emit(parseOrderEvent(event.data)))
    source.addEventListener("error", () => sink.fail(new TypeError("The live order stream dropped.")))
    return () => source.close()
  },
})

function LiveOrders() {
  const live = useLive(ordersLive)
  return live.errorText === undefined ? null : <StatusPill>{live.errorText}</StatusPill>
}
```

- **Events:** a `row` with `LiveEventType.created` or `updated` replaces the row wherever it shows; an `id` alone refreshes what shows it; `LiveEventType.invalidate` refreshes the resource. `emit` takes one event or a batch (a Firestore snapshot's `docChanges()`).
- **Lists and counts** reload as a background refresh would, `coalesce` ms (100) after the last change: a list under `NewRows.hold` keeps a new row behind its "N new rows" button instead of moving.
- **Failures:** `sink.fail(error)`, or no `ready()` or event within `timeout` (20 s), closes the source with `LiveStatus.error` and its reason, and it subscribes again after the retry delay (exponential from 1 s to 30 s with jitter), or at once when the browser is back online. `retry.attempts` stops retrying, leaving it in `LiveStatus.error` until the browser is back online; without it, it never gives up. `errorText` is the reason with the catalog's `work.liveReconnecting`.
- **One subscription:** every component on the same source shares it, in the browser only; `useLive` reports `LiveStatus.connecting` on the server and while hydrating.
- It's a separate `define…` rather than a `defineResource` option because a resource is imported on the server too, and the source lives only as long as the components that use it.
- `live.open({ apply, session, errors })` keeps the source open outside React and returns a `LiveRun` (`getSnapshot`, `subscribe`, `close`); `useLive` opens one per source and closes it after its last component.
- **Server-sent events:** `eventSourceLive({ url, events })` reads each named event's JSON into live events. A backend that publishes several resources on one stream shares an `eventSourceHub({ url })`: each resource's `hub.live({ events })` reads its own event names over one connection, opened with the first subscriber and closed with the last. A dropped stream fails every resource; the first to resubscribe opens the one new connection and the others join it. A reader that throws invalidates only its resource.

```ts
import { defineLive, eventSourceHub } from "@eskais/app-sdk/live"

const events = eventSourceHub({ url: "/api/events" })

export const queuesLive = defineLive(queues, events.live({ events: { "queue.updated": readQueueEvent } }))
export const agentsLive = defineLive(agents, events.live({ events: { "agent.updated": readAgentEvent } }))
```

<!-- reference /live live -->

```ts
/** What one named event turns into: events for the cache, or nothing to drop it. */
type EventSourceReader<T, Id> = (
  data: unknown,
  event: MessageEvent<unknown>,
) => LiveEvent<T, Id> | readonly LiveEvent<T, Id>[] | undefined

/** What one named event says about the run `id`: its status, or nothing when it's about another run. */
type EventSourceJobReader<R> = (data: unknown, event: MessageEvent<unknown>, id: string) => JobStatus<R> | undefined

/** The part of `EventSource` it uses; tests pass their own. */
type EventSourceLike = {
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void
  close(): void
}

type EventSourceHubOptions = {
  /** A function reads it on each connection: a token in the query, a path with the user's id. */
  url: string | (() => string)
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?:
    | ((
        url: string,
        init: {
          withCredentials: boolean
        },
      ) => EventSourceLike)
    | undefined
}

type EventSourceHubLiveOptions<T, Id> = {
  /**
   * Each server-sent event by its `event:` name (`message` for one without), and the live events it gives. `data` is
   * the parsed JSON, or the text when it isn't JSON. An event with no reader here is ignored.
   */
  events: Readonly<Record<string, EventSourceReader<T, Id>>>
  retry?: RetryOptions | undefined
  timeout?: number | undefined
  coalesce?: number | undefined
}

type EventSourceHubJobOptions<R> = {
  /** Each server-sent event by its `event:` name, and the run's status it gives. A reader that throws fails the stream. */
  events: Readonly<Record<string, EventSourceJobReader<R>>>
  /** How long the stream may take to open before the run is polled instead, in ms. Default 10 000. */
  timeout?: number | undefined
}

type EventSourceHub = {
  /** A `defineLive` source for one resource on the shared stream. */
  live<T, Id>(options: EventSourceHubLiveOptions<T, Id>): LiveOptions<T, Id>
  /** A `defineJob` `stream` on the shared stream. */
  job<R>(options: EventSourceHubJobOptions<R>): JobStream<R>
}

/**
 * One server-sent events connection for many resources and jobs. It opens on the first subscriber and closes with the
 * last; a subscriber that joins an open stream is ready at once. A dropped stream is closed (the browser's own reconnect
 * with it) and fails every subscriber: each subscribes again with its own backoff, and the first one back opens the one
 * new connection the others join.
 */
declare function eventSourceHub(options: EventSourceHubOptions): EventSourceHub

type EventSourceJobOptions<R> = EventSourceHubJobOptions<R> & {
  /** The run's own stream. */
  url: (id: string) => string
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?: EventSourceHubOptions["open"]
}

/** A `defineJob` `stream` with a connection of its own for each run. */
declare function eventSourceJob<R>(options: EventSourceJobOptions<R>): JobStream<R>

type EventSourceLiveOptions<T, Id> = {
  /** A function reads it on each connection: a token in the query, a path with the user's id. */
  url: string | (() => string)
  /**
   * Each server-sent event by its `event:` name (`message` for one without), and the live events it gives. `data` is
   * the parsed JSON, or the text when it isn't JSON. An event with no reader here is ignored.
   */
  events: Readonly<Record<string, EventSourceReader<T, Id>>>
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?:
    | ((
        url: string,
        init: {
          withCredentials: boolean
        },
      ) => EventSourceLike)
    | undefined
  retry?: RetryOptions | undefined
  timeout?: number | undefined
  coalesce?: number | undefined
}

/**
 * A `defineLive` source over server-sent events: ready once the stream opens, each named event read into live events,
 * and a dropped stream failed so `defineLive` subscribes again with its backoff (the browser's own reconnect is
 * closed first). A reader that throws invalidates the resource instead. It's an `eventSourceHub` with one resource:
 * for several resources on one stream, share a hub.
 */
declare function eventSourceLive<T, Id>(options: EventSourceLiveOptions<T, Id>): LiveOptions<T, Id>

/** A row is written into the cache; an id alone refreshes what shows it; `invalidate` refreshes the resource. */
type LiveEvent<T, Id> =
  | {
      type: typeof LiveEventType.created | typeof LiveEventType.updated
      row: T
    }
  | {
      type:
        | typeof LiveEventType.created
        | typeof LiveEventType.updated
        | typeof LiveEventType.removed
        | typeof LiveEventType.restored
      id: Id
    }
  | {
      type: typeof LiveEventType.invalidate
    }

type LiveSink<T, Id> = {
  emit(events: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[]): void
  /** An event counts as ready too. */
  ready(): void
  /** Closes it, and subscribes again after the retry delay or as soon as the browser is back online. */
  fail(error: unknown): void
}

type LiveOptions<T, Id> = {
  /** Returns how to close the source. Runs in the browser only, once for every component that uses it. */
  subscribe(sink: LiveSink<T, Id>, context: CallContext): (() => void) | void
  /**
   * How it subscribes again after a failure: without end by default (`attempts` stops it in `LiveStatus.error` until
   * the browser is back online), waiting exponentially from 1 s to 30 s with jitter.
   */
  retry?: RetryOptions | undefined
  /** How long it may connect before failing with `timeout`, in ms. Default 20 000. */
  timeout?: number | undefined
  /** How long changes gather before the lists they touch reload, in ms. Default 100. */
  coalesce?: number | undefined
}

type LiveSnapshot = {
  status: LiveStatus
  error: AppError | undefined
  lastEventAt: number | undefined
}

type LiveOpenOptions<T, Id> = {
  apply(events: readonly LiveEvent<T, Id>[]): void
  session?: Session | undefined
  errors?: Errors | undefined
}

type LiveRun = {
  getSnapshot(): LiveSnapshot
  subscribe(listener: () => void): () => void
  close(): void
}

type Live<T, Id, F> = {
  readonly resource: Resource<T, Id, F>
  readonly options: LiveOptions<T, Id>
  /** Keeps the source open, subscribing again after a failure, until `close`. */
  open(options: LiveOpenOptions<T, Id>): LiveRun
}

type AnyLive = Live<any, any, any>

/** Rows on screen update in place; a new row waits behind a held list's "N new rows" like any reload, and counts refresh. */
declare function defineLive<T, Id, F>(resource: Resource<T, Id, F>, options: LiveOptions<T, Id>): Live<T, Id, F>
```

<!-- /reference -->

<!-- reference /live/react use-live -->

```ts
type LiveState = LiveSnapshot & {
  /** What a person reads while it isn't live: the catalog's `work.liveReconnecting`, after its reason's text. */
  errorText: string | undefined
}

/** Every component on the same source shares one subscription. `connecting` on the server and while hydrating. */
declare function useLive<T, Id, F>(
  live: Live<T, Id, F>,
  options?: {
    enabled?: boolean
  },
): LiveState
```

<!-- /reference -->

### 12.5 Jobs: `defineJob`, `useJob` and `useJobs`

A long server job: an export, a bulk recompute, a report. `start` gives its id, `status` is polled for progress, `cancel` stops it and `result` reads what it made.

```tsx
import { defineBulkAction } from "@eskais/app-sdk"
import { defineJob } from "@eskais/app-sdk/live"
import { useJob } from "@eskais/app-sdk/live/react"

export const exportOrders = defineJob<{ ids: readonly number[] }, { rows: number }>({
  id: "orders.export",
  label: "Export of orders",
  start: (input, { signal }) => api.post("/jobs/orders-export", input, { signal }),
  status: (id, { signal }) => api.get(`/jobs/orders-export/${id}`, { signal }),
  cancel: (id, { signal }) => api.delete(`/jobs/orders-export/${id}`, { signal }),
})

export const exportSelected = defineBulkAction(orders, {
  id: "orders.exportSelected",
  batch: async (rows, _input, context) => {
    await exportOrders.start({ ids: rows.map((row) => row.id) }, context)
  },
})

function ExportButton({ ids }: { ids: readonly number[] }) {
  const job = useJob(exportOrders)
  return <Button onClick={() => void job.start({ ids })}>Export</Button>
}
```

- `status` answers a `JobStatus`, by `JobState`: `queued` or `running` with `progress` and `message`, `done` with `result` and a `download` link, `failed` with `error` or `message`, or `cancelled`. A done status without `result` reads it through `result`.
- Polling runs through `pollUntil`: every second, growing by 1.5 up to 10 s, unless `poll` says otherwise; transient failures retry through the `DataLayer`'s error policy.
- Running ids are kept in `store` (this tab's `sessionStorage` by default), so after a reload `resume()` follows them again; `useJob` and `useJobs` resume on mount.
- `checkCancel(key)` refuses a run that has ended or a job without `cancel`, with the catalog's `work.cantCancel` (or `notAllowed`); `cancel(key)` rejects then. `dismiss(key)` forgets a run.
- `getSnapshot()` holds `{ runs }`, the same object until a run changes; a run's `status` is its `JobState`.
- A run that ends `done` refreshes the job's `invalidates`. `useJobs(jobs, { onSettled })` lists every run oldest first and calls `onSettled` once per run that ends while it shows; both hooks are empty on the server and while hydrating.
- The label defaults to `jobs.<id>` in the locale. The `nav-jobs` block's `NavJobs` lists runs with progress, Cancel, Download and Dismiss.
- **A stream:** `stream` pushes progress and the end instead of polling: `hub.job({ events })` on a shared `eventSourceHub`, `eventSourceJob({ url: (id) => …, events })` for a connection per run, or a `JobStream` of your own. Each reader gets the run's `id` and answers its `JobStatus`, or `undefined` for another run's event. `status` is read once when the stream opens, for what happened before it; the first finished status ends the run once and closes the stream. A stream that fails, or doesn't open within `timeout` (10 s), leaves the run to polling; `cancel` closes it.

<!-- reference /live jobs -->

```ts
type JobProgress = {
  done: number
  total?: number | undefined
}

type JobStatus<R = unknown> =
  | {
      state: typeof JobState.queued | typeof JobState.running
      progress?: JobProgress | undefined
      message?: string | undefined
    }
  | {
      state: typeof JobState.done
      result?: R | undefined
      download?: string | undefined
    }
  | {
      state: typeof JobState.failed
      error?: unknown
      message?: string | undefined
    }
  | {
      state: typeof JobState.cancelled
    }

type JobStreamSink<R> = {
  /** A run's status: progress while it's queued or running, and how it ended. */
  status(status: JobStatus<R>): void
  /** The stream is open. */
  ready(): void
  /** The run is polled for the rest of its life. */
  fail(error: unknown): void
}

type JobStream<R> = {
  /** Returns how to close the stream. Runs once for every run it follows. */
  subscribe(id: string, sink: JobStreamSink<R>, context: CallContext): (() => void) | void
  /** How long the stream may take to open before the run is polled instead, in ms. Default 10 000. */
  timeout?: number | undefined
}

type JobOptions<I, R> = {
  /** Keys the stored running ids, and the `jobs.<id>` message the label defaults to. */
  id: string
  label?: Text | undefined
  start(
    input: I,
    context: CallContext,
  ): Promise<
    | string
    | {
        id: string
      }
  >
  status(id: string, context: CallContext): Promise<JobStatus<R>>
  /** A job without it can't be cancelled. */
  cancel?: ((id: string, context: CallContext) => Promise<void>) | undefined
  /** Read once it's done, when `status` doesn't carry the result. */
  result?: ((id: string, context: CallContext) => Promise<R>) | undefined
  /**
   * Pushes the run's progress and end (`eventSourceHub().job`, `eventSourceJob`). `status` is read once when it opens,
   * for what happened before; a stream that fails or doesn't open in time leaves the run to polling.
   */
  stream?: JobStream<R> | undefined
  /** Default every second, growing by 1.5 up to 10 s. */
  poll?: Omit<PollOptions, "signal"> | undefined
  /** Where running ids outlive a reload. Default this tab's `sessionStorage`. */
  store?: PreferencesStore | undefined
  /** Refreshed once a run is done. */
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[]) | undefined
}

type JobRun<R = unknown> = {
  /** The job's id and the server's. */
  key: string
  job: string
  id: string
  status: JobState
  progress: JobProgress | undefined
  message: string | undefined
  result: R | undefined
  download: string | undefined
  error: AppError | undefined
  startedAt: number
  /** The tenant it was started in: only that tenant's session sees, resumes and cancels it. */
  tenant: string | undefined
}

type JobRunOptions = {
  session?: Session | undefined
  errors?: Errors | undefined
  /** Aborts the `start` call only; the run goes on. */
  signal?: AbortSignal | undefined
}

type Job<I = void, R = unknown> = {
  readonly id: string
  readonly options: JobOptions<I, R>
  /** In the app's language unless given a `locale`. */
  label(locale?: Locale): string
  /** Resolves once the server gave its id; the run is followed until it ends. */
  start(input: I, options?: JobRunOptions): Promise<JobRun<R>>
  /** Follows the runs a reload left in `store` for the session's tenant. Later calls for that tenant do nothing. */
  resume(options?: JobRunOptions): void
  /** Refuses a run that isn't followed, has ended, or a job without `cancel`; `notAllowed` words it. */
  checkCancel(
    key: string,
    context?: {
      notAllowed?: string | undefined
    },
  ): Decision
  /** Rejects when `checkCancel` refuses. */
  cancel(key: string, options?: JobRunOptions): Promise<void>
  dismiss(key: string): void
  /** The same object until a run changes. */
  getSnapshot(): JobSnapshot<R>
  subscribe(listener: () => void): () => void
}

type JobSnapshot<R = unknown> = {
  /** Oldest first. */
  runs: readonly JobRun<R>[]
}

type AnyJob = Job<any, any>

declare function defineJob<I = void, R = unknown>(options: JobOptions<I, R>): Job<I, R>
```

<!-- /reference -->

<!-- reference /live/react use-job -->

```ts
type UseJobsOptions = {
  /** Called once per run that ends while this component shows. */
  onSettled?: ((run: JobRun, job: AnyJob) => void) | undefined
}

/**
 * Oldest first, the session's tenant's runs only. A run that ends refreshes the job's `invalidates`. Empty on the
 * server and while hydrating.
 */
declare function useJobs(jobs: readonly AnyJob[], options?: UseJobsOptions): readonly JobRun[]

type JobHandle<I, R> = {
  /** Oldest first. */
  runs: readonly JobRun<R>[]
  latest: JobRun<R> | undefined
  /** Resolves once the server gave the run's id. */
  start(input: I): Promise<JobRun<R>>
  /** Refuses with the catalog's `work.cantCancel`. */
  checkCancel(key: string): Decision
  cancel(key: string): Promise<void>
  dismiss(key: string): void
}

declare function useJob<I, R>(job: Job<I, R>, options?: UseJobsOptions): JobHandle<I, R>
```

<!-- /reference -->

### 12.6 Reference: statuses, the clock, polling and leases

<!-- reference /live async -->

```ts
/** Every subscriber of a granularity shares one timer, which stops with the last. */
declare function subscribeNow(granularity: Granularity, listener: () => void): () => void

type Cooldown = {
  /** Before the clock is known (a server render, hydration), only when nothing waits. */
  ready: boolean
  /** In ms: 0 when ready, `undefined` before the clock is known. */
  remainingMs: number | undefined
}

declare const PollStatus: {
  readonly idle: "idle"
  readonly polling: "polling"
  readonly paused: "paused"
  readonly done: "done"
  readonly error: "error"
  readonly cancelled: "cancelled"
}
type PollStatus = (typeof PollStatus)[keyof typeof PollStatus]

/** `lost`: someone else has it, or it expired. `failed`: `start` failed. */
declare const LeaseStatus: {
  readonly idle: "idle"
  readonly acquiring: "acquiring"
  readonly held: "held"
  readonly renewing: "renewing"
  readonly lost: "lost"
  readonly released: "released"
  readonly failed: "failed"
}
type LeaseStatus = (typeof LeaseStatus)[keyof typeof LeaseStatus]

/** `error`: it failed and subscribes again. */
declare const LiveStatus: {
  readonly connecting: "connecting"
  readonly live: "live"
  readonly error: "error"
  readonly closed: "closed"
}
type LiveStatus = (typeof LiveStatus)[keyof typeof LiveStatus]

/** Changes land on the second or minute boundary. */
declare const Granularity: {
  readonly second: "second"
  readonly minute: "minute"
}
type Granularity = (typeof Granularity)[keyof typeof Granularity]

/** The catalog words them under `work`. */
declare const WorkErrorCode: {
  readonly pollTimedOut: "poll-timed-out"
}
type WorkErrorCode = (typeof WorkErrorCode)[keyof typeof WorkErrorCode]

type LeaseGrant = {
  expiresAt?: number | Date | string | undefined
  token?: string | undefined
} | void

/** `token` is the one the last grant gave. */
type LeaseContext = CallContext & {
  token: string | undefined
}

type LeaseOptions = {
  /** Rejects when someone else holds it. */
  start(context: LeaseContext): Promise<LeaseGrant>
  /** A rejection that isn't transient (`conflict`, `forbidden`, `not-found`) loses it at once. */
  heartbeat(context: LeaseContext): Promise<LeaseGrant>
  /**
   * With `unloading` the page is going away and nothing waits for the promise: send it with
   * `fetch(…, { keepalive: true })` or `navigator.sendBeacon`.
   */
  end(
    context: LeaseContext & {
      unloading: boolean
    },
  ): Promise<void> | void
  /** In ms. Half the time left on the grant, or 30 s, by default. */
  every?: number | undefined
  /**
   * A transient heartbeat failure retries until the grant expires, or `attempts` times (4 by default) without
   * `expiresAt`, waiting exponentially from 1 s with jitter by default.
   */
  retry?: RetryOptions | undefined
}

type LeaseSnapshot = {
  status: LeaseStatus
  expiresAt: Date | undefined
  error: AppError | undefined
}

type LeaseRunOptions = {
  session?: Session | undefined
  errors?: Errors | undefined
}

type Lease = {
  getSnapshot(): LeaseSnapshot
  subscribe(listener: () => void): () => void
  /** While it's held or being taken, only replaces the calls; after it was released or lost, takes it again. */
  acquire(options: LeaseOptions, run?: LeaseRunOptions): void
  /** Does nothing to a lease that isn't held. `endSession` gives back every held lease too, and waits for `end`. */
  release(unloading?: boolean): void
}

/** Also given back on `pagehide`. Losing it is the status `lost`, with its error. */
declare function createLease(): Lease

type PollOptions = {
  /** The first wait between reads, in ms. Default 1 s. */
  interval?: number | undefined
  /** Each wait is multiplied by it, up to `maxInterval`. Default 1.5. */
  backoff?: number | undefined
  /** In ms. Default 30 s. */
  maxInterval?: number | undefined
  /**
   * In ms from the start: then it rejects with a `timeout` error (`WorkErrorCode.pollTimedOut`) after one last read. No
   * limit by default.
   */
  timeout?: number | undefined
  /** Rejects with an `aborted` error. */
  signal?: AbortSignal | undefined
  /** By default reading waits while the tab is hidden. */
  whileHidden?: boolean | undefined
}

type PollRead<T> = (context: { signal: AbortSignal; attempt: number }) => Promise<T>

type PollObserver<T> = {
  read?(data: T, attempts: number): void
  pause?(paused: boolean): void
}

/**
 * Resolves with the first read `isDone` accepts. A rate-limited read (429) waits for its `Retry-After`, at least the
 * current interval, and reads again; any other read that throws rejects with its error: wrap `read` in a
 * `defineErrors` policy's `run` to retry what's transient.
 */
declare function pollUntil<T>(
  read: PollRead<T>,
  isDone: (data: T) => boolean,
  options?: PollOptions,
  observer?: PollObserver<T>,
): Promise<T>
```

<!-- /reference -->

<!-- reference /live core -->

```ts
declare const JobState: {
  readonly queued: "queued"
  readonly running: "running"
  readonly done: "done"
  readonly failed: "failed"
  readonly cancelled: "cancelled"
}
type JobState = (typeof JobState)[keyof typeof JobState]

declare const LiveEventType: {
  readonly created: "created"
  readonly updated: "updated"
  readonly removed: "removed"
  readonly restored: "restored"
  readonly invalidate: "invalidate"
}
type LiveEventType = (typeof LiveEventType)[keyof typeof LiveEventType]
```

<!-- /reference -->

## 13. Files: import, export and upload

Files never pass through a server of App SDK's: an import reads the file in the browser and writes through the resource's service, an export reads pages from the service and builds the file in the browser, and an upload sends each file to storage your app signs or serves. Neither the CSV nor the `.xlsx` code has a dependency, and the `.xlsx` reader and writer load on first use, so an app that only touches CSV never downloads them.

### 13.1 `defineImport`: CSV and Excel into a resource

`defineImport(resource, options)` returns a headless controller for the four steps of an import: read the file, pair its columns with fields, check every row against the create schema, then run in batches. The `resource-import` block (`ResourceImport`, or `ResourcePage importer`) draws those steps.

```ts
import { defineImport, ImportMode } from "@eskais/app-sdk/files"

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Country: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})
```

From code of your own:

```ts
const file = await customerImport.readFile(picked, { sheet: "Customers" })
const mapping = customerImport.match(file.table.header)
const preview = await customerImport.check(customerImport.recordsOf(file.table, mapping))
const summary = await customerImport.run(preview.valid, {
  signal: controller.signal,
  onProgress: (done, total) => setProgress(done / total),
})
```

- `formats` defaults to `[FileFormat.csv, FileFormat.xlsx]`; `checkFormat(format)` refuses a format the import doesn't take, and `accept` feeds a file input's `accept`.
- `readFile(file, { sheet })` reads CSV or `.xlsx` (the sheet by name or position, the first by default) into `{ format, table, sheets, sheet }`. It rejects with a `FileReadError` when the file is damaged or isn't what its name says. `read(text)` parses CSV text.
- `match(header)` pairs headers with fields by key, label and `match`, ignoring case, accents and punctuation; a header mapped to `undefined` is left out. `fields` limits the importable fields (the create form's by default).
- `check(records, firstLine?, options?)` validates against the create schema and gives `{ rows, valid, invalid }`, each row with its `line` (the header is line 1) and its `issues`. With `options.context`, relation ids are checked with one `getMany` per relation, and `titles` names what they point at.
- `run(rows, options?)` saves `chunk` rows per batch (100 by default) through `options.run` or the service's `create` (`update` for `ImportMode.upsert`, by `key`), reports progress, and stops between batches once `signal` aborts. It resolves with `{ total, created, updated, failed, cancelled }`.
- `errorsCsv(invalid, errorColumn, lineColumn)` gives the invalid rows back as a CSV to fix. An agent's error says how many and quotes the first three.

The CSV parser handles quoted cells, line breaks inside them, a byte order mark, and a comma, semicolon or tab delimiter. The `.xlsx` reader (`readXlsx`) reads the zip with `DecompressionStream`, so it runs in Node too, and gives each cell as a CSV's text: shared and inline strings, numbers, booleans, formulas by their value, and dates by their style in the 1900 and 1904 systems, as `2026-03-05` or an ISO instant. ZIP64 and encrypted workbooks reject with a `FileReadError`.

#### A server's dry run

A server that validates the whole file before saving it (`POST /import?dryRun=true`, then `dryRun=false`) is the import's `server`: `check` validates without saving and answers each issue by the row's index in the rows sent, and `commit` saves every row or none.

```ts
export const productImport = defineImport(products, {
  server: {
    async check(rows, { signal }) {
      const answer = await sendImport(rows, true, signal)
      return {
        created: answer.created,
        updated: answer.updated,
        issues: answer.errors.map((error) => ({ index: error.row - 1, field: error.property, message: error.message })),
      }
    },
    async commit(rows, { signal }) {
      const { created, updated } = await sendImport(rows, false, signal)
      return { created, updated }
    },
  },
})
```

- `dryRun(preview, context)` sends the valid rows to `check` and joins its issues to the rows they name, with `created` and `updated` (`ImportDryRun`); without `server` it returns the preview. `ResourceImport` runs it after the schema check, so the preview shows both, and says what saving would do.
- A server that decides creates and updates says so per row: `check` returns `actions: [{ index, action: ImportRowAction.update }]`, and each row of the dry run gets its `action` (a preview's "New" or "Update"). `localCheck: false` skips the create schema in the browser, so an upsert's update row that carries only the fields it changes reaches the server's dry run instead of being dropped as invalid. A number column keeps a cell that isn't a number as its text (`"n/a"`), for the server to word.
- With `server`, `run` commits every row in one call. A commit refused with field errors that name rows (`rows[2].sku`, under `collection`, `rows` by default) fails those rows by their line; any other failure fails every row.

<!-- reference /files import -->

```ts
type CsvTable = {
  header: string[]
  rows: string[][]
}

type ImportChunkResult = {
  ok: number
  failed: {
    index: number
    error: ServiceError
  }[]
}

type ImportOptions<T> = {
  /** CSV and `.xlsx` by default. The `.xlsx` reader loads on the first workbook read. */
  formats?: readonly FileFormat[]
  /** Other headers a column may have, to its field: `{ "E-mail": "email" }`. */
  match?: Readonly<Record<string, string>>
  /** Default `ImportMode.create`. `upsert` updates the record whose `key` matches. */
  mode?: ImportMode
  key?: string
  /** Rows per batch. Default 100. */
  chunk?: number
  /** The create form's fields by default. */
  fields?: readonly string[]
  /** Saves one batch; by default each row is created through the service. */
  run?: (rows: Partial<T>[], context: CallContext) => Promise<ImportChunkResult>
  /** A server that checks the file in a dry run, then saves it whole: `run` then commits, `dryRun` checks. */
  server?: ServerImport<T>
  /**
   * Checks each row against the create schema in the browser. Default true. `false` leaves every row to the server's
   * dry run: an upsert whose update rows carry only the fields they change.
   */
  localCheck?: boolean
}

/** By header; `undefined` leaves the column out. */
type ImportMapping = Readonly<Record<string, string | undefined>>

type ImportIssue = {
  field: string
  message: string
}

/** `line` counts the header as line 1. `titles` has the titles of the records its relation fields point at. */
type ImportRow<T> = {
  line: number
  values: Partial<T>
  issues: readonly ImportIssue[]
  titles?: Readonly<Record<string, string>>
  /** The related records its amounts are in the currency of, by their relation: `{ invoice }`. */
  related?: Readonly<Record<string, unknown>>
  /** What the server's dry run said saving the row would do. */
  action?: ImportRowAction
  /** The fields that came with a value and aren't saved, since a `hidden` rule leaves them out of this row. */
  leftOut?: readonly string[]
}

/** The values of one field an import didn't save, since a `hidden` rule leaves it out of their rows. */
type ImportLeftOut = {
  field: string
  count: number
  lines: readonly number[]
}

type ImportCheckOptions = {
  /** The schema's own message by default. */
  describe?: (issue: StandardIssue, values: unknown) => string
  missing?: (id: string) => string
  /**
   * One `getMany` per relation; without it, relation ids aren't checked, and an amount in a related record's currency
   * is taken in the app's.
   */
  context?: RelationContext
}

type ImportPreview<T> = {
  rows: readonly ImportRow<T>[]
  valid: readonly ImportRow<T>[]
  invalid: readonly ImportRow<T>[]
}

type ImportSummary = {
  total: number
  created: number
  updated: number
  failed: readonly {
    line: number
    error: ServiceError
  }[]
  /** The rows after the batch that was running weren't sent. */
  cancelled: boolean
  /** What the rows it saved came with and it didn't save, by field; empty when it saved every value. */
  leftOut: readonly ImportLeftOut[]
}

/** A call's context with its own signal when none is given. */
type ImportCallOptions = Omit<CallContext, "signal"> & {
  signal?: AbortSignal | undefined
}

type ImportRunOptions = ImportCallOptions & {
  onProgress?: (done: number, total: number) => void
  /** Records the import as one entry, with how many rows it had: the `DataLayer`'s `audit`. */
  audit?: Audit | undefined
}

type Import<T, Id = unknown, F = unknown> = {
  readonly resource: Resource<T, Id, F>
  readonly options: ImportOptions<T>
  readonly formats: readonly FileFormat[]
  readonly mode: ImportMode
  checkFormat(format: FileFormat): Decision
  /** In the app's language unless given a `locale`. */
  fields(locale?: Locale): ResolvedField<T>[]
  read(text: string): CsvTable
  /**
   * The first sheet by default. Rejects with a `FileReadError` when the file is damaged or isn't what its name says,
   * and with a refusal's reason when this import doesn't take its format.
   */
  readFile(
    file: Blob & {
      name?: string
    },
    options?: ReadFileOptions,
  ): Promise<ImportFile>
  accept: readonly string[]
  /** By key, label and `match`, ignoring case, accents and punctuation. */
  match(header: readonly string[], locale?: Locale): ImportMapping
  /** Each text turned into its field's type: 12.34 in a file is 1234 for an amount in minor units. */
  recordsOf(table: CsvTable, mapping: ImportMapping): Record<string, unknown>[]
  /** Against the create schema; `firstLine` defaults to 2, under a header. */
  check(records: readonly unknown[], firstLine?: number, options?: ImportCheckOptions): Promise<ImportPreview<T>>
  /** Stops between batches once `signal` aborts; with `server`, commits every row in one call. */
  run(rows: readonly ImportRow<T>[], options?: ImportRunOptions): Promise<ImportSummary>
  /** With `server`, its dry run over the valid rows, joined to the preview; without, the preview as it is. */
  dryRun(preview: ImportPreview<T>, options?: ImportCallOptions): Promise<ImportDryRun<T>>
  errorsCsv(invalid: readonly ImportRow<T>[], errorColumn: string, lineColumn: string): string
}

declare function defineImport<T, Id, F>(resource: Resource<T, Id, F>, options?: ImportOptions<T>): Import<T, Id, F>

/** What saving a row would do, as a server's dry run reports it per row. */
declare const ImportRowAction: {
  readonly create: "create"
  readonly update: "update"
}
type ImportRowAction = (typeof ImportRowAction)[keyof typeof ImportRowAction]

/** What a server's dry run found: each issue by the row's index in the rows sent, and what saving would do. */
type ServerImportCheck = {
  issues: readonly RowFieldError[]
  created?: number
  updated?: number
  /** Each row's outcome by its index in the rows sent; a preview's "New" or "Update" column. */
  actions?: readonly {
    index: number
    action: ImportRowAction
  }[]
}

/**
 * A server that validates the whole file before saving it, then saves every row or none: `POST /import?dryRun=true`,
 * then `dryRun=false`.
 */
type ServerImport<T> = {
  /** Validates without saving. */
  check(rows: Partial<T>[], context: CallContext): Promise<ServerImportCheck>
  /** Saves every row or none. Field errors that name a row (`rows[2].sku`) become that row's failure. */
  commit(
    rows: Partial<T>[],
    context: CallContext,
  ): Promise<{
    created: number
    updated: number
  }>
  /** Where the field errors name a row: `rows` (default) reads `rows[2].sku` and `rows.2.sku`. */
  collection?: string
}

/** The preview after the server's check: its issues joined to the rows they name, and what saving would do. */
type ImportDryRun<T> = ImportPreview<T> & {
  created?: number
  updated?: number
}

type XlsxBook = {
  readonly sheets: readonly string[]
  /** The first sheet by default. */
  table(sheet?: string | number): CsvTable
}

type ImportFile = {
  format: FileFormat
  table: CsvTable
  sheets: readonly string[]
  sheet: string | undefined
}

type ReadFileOptions = {
  /** The first sheet by default. */
  sheet?: string | number
}

/**
 * Cells come as text, as a CSV's would; dates as `2026-03-05` or an ISO instant. The reader loads on the first call.
 * Rejects with a `FileReadError`.
 */
declare function readXlsx(input: Uint8Array<ArrayBuffer> | ArrayBuffer | Blob): Promise<XlsxBook>
```

<!-- /reference -->

### 13.2 Export: CSV, Excel and JSON from a resource

`exportCsv` and `exportXlsx` read a resource's pages with a query (its filter and sort, without the position) and give the file's contents. `ResourceTable` and `ResourcePage` use them for their Export button (`exporter`), with the visible columns and their labels in the `DataLayer`'s language.

```ts
import { exportXlsx, xlsxMediaType } from "@eskais/app-sdk/files"
import { SortDirection } from "@eskais/app-sdk"

const file = await exportXlsx(
  orders,
  { filter: { status: [orderStatus.values.paid] }, sort: [{ field: "placedAt", direction: SortDirection.desc }] },
  {
    columns: [
      { key: "number", label: "Number" },
      { key: "total", label: "Total", value: (row) => row.total },
    ],
    context: { signal },
    sheet: "Orders",
  },
  (count, limit) => `${String(count)} orders; exports stop at ${String(limit)}.`,
)
if (file instanceof Blob) download(file, xlsxMediaType)
```

- Both read at most the resource's `exportLimit` rows (10 000 by default). Over it, they answer with a refusal worded by `tooLarge(count, limit)` before reading the rest.
- `pageSize` is 500 by default; `paths` names the relations to read with each page (the columns' keys by default).
- `toCsv(rows, columns)` writes RFC 4180 with CRLF line ends. `toXlsx(rows, columns, { sheet })` gives a `Blob`: a header row in bold and frozen with a filter, numbers, booleans and dates as typed cells (`SheetColumn.value`), and text as inline strings, never as a formula. A sheet name has at most 31 characters.

#### `defineExport`: the current view as a file, a link or a job

`defineExport` says how a resource exports: the formats it offers, its columns, the file's name, how many rows it allows and when it runs as a background job. The same definition serves the browser (`ResourceTable exporter`, the agents' `export`) and the backend, which answers the contract's `?export=` query (see the OpenAPI contract).

```ts
import { defineExport, ExportFormat, type ExportJobInput } from "@eskais/app-sdk/files"
import { defineJob } from "@eskais/app-sdk/live"

const exportJob = defineJob<ExportJobInput<OrderFilter>, { download: string }>({
  id: "orders.export",
  start: (input, context) => api.post("/api/jobs/export", input, context),
  status: (id, context) => api.get(`/api/jobs/export/${id}`, context),
})

export const ordersExport = defineExport(orders, {
  formats: [ExportFormat.csv, ExportFormat.xlsx, ExportFormat.json],
  columns: [
    { key: "number" },
    { key: "total", value: (row) => row.total },
    { key: "margin", label: "fields.margin", can: ({ has }) => has(Permission.ordersFinance) },
  ],
  filename: ({ format, date }) => `orders-${date.toISOString().slice(0, 10)}.${format}`,
  limit: 50_000,
  background: { job: exportJob, over: 5_000 },
})

const outcome = await ordersExport.run(view.query(), { format: ExportFormat.csv, session, locale, signal })
if (outcome.kind === ExportOutcomeKind.file) download(outcome.file, outcome.filename)
```

- `run(query, options)` exports the query a list shows (its filter, search, sort and scope; never its page) and answers with one of three outcomes: `file` (a `Blob` with its name, media type and row count), `link` (a URL from the service's `export`, with `server: true`) or `job` (the run's id, when the count is over `background.over`, 2 000 by default).
- It refuses with the tagged refusal before reading anything when the resource's `can` refuses `export` for the session, when the format isn't one of `formats`, or when the count is over `limit` (the resource's `exportLimit` by default), worded by `refusals.exportTooLarge` in the session's language. A job is started only within the limit.
- Columns are the resource's columns in the given language, or the ones listed, each with a header from the catalogs (`label` is a key or text); a column whose `can({ has, user })` answers `false` is left out, from the header and every row. `columns(options)` lists them; `keys` picks and orders them as a table shows them.
- `stream(query, options)` gives a `ReadableStream` of the file, one page at a time (`pageSize`, 500 by default): CSV and JSON never hold more than a page, Excel writes once it has the rows. The handler uses it.
- A job gets `ExportJobInput`: the export's id, the resource's key, the format, the query, the columns, the file name and the language, everything a worker needs to make the same file with `stream`. Its progress, Cancel and Download are `defineJob`'s (12.5), so `NavJobs` shows it.
- `exportParams` is the query params `restService` sends and the OpenAPI contract describes (`export`, `columns`).

<!-- reference /files export -->

```ts
type CsvColumn<T> = {
  key: string
  label: string
  format?: (row: T) => string
}

/** RFC 4180, with CRLF line ends. */
declare function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string

type ExportQuery<F> = Omit<Query<F>, "position" | "size">

type CsvExportOptions<T> = {
  columns: readonly CsvColumn<T>[]
  context: RelationContext
  /** The relations to read with each page. Default: the columns' keys. */
  paths?: readonly string[]
  /** Default 500. */
  pageSize?: number
  onProgress?: (done: number, total: number | undefined) => void
}

/** Reads up to the resource's `exportLimit`; over it, answers with a refusal before reading the rest. */
declare function exportCsv<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: CsvExportOptions<T>,
  tooLarge: (count: number, limit: number) => string,
): Promise<string | DeniedDecision>

declare const ExportOutcomeKind: {
  readonly file: "file"
  readonly link: "link"
  readonly job: "job"
}
type ExportOutcomeKind = (typeof ExportOutcomeKind)[keyof typeof ExportOutcomeKind]

type ExportColumnDef<T> = {
  key: string
  /** The resource's column label in the catalog, else its field's, else the key. */
  label?: Text
  /** What JSON keeps and Excel types; the row's value at `key` by default, an amount in minor units as people see it. */
  value?: (row: T) => unknown
  /** What CSV writes; an option's label, else `value` as text, by default. */
  format?: (row: T, locale: Locale | undefined) => string
  /** Whether the session may see the column, like a resource column's `can`: `({ has }) => has(Permission.x) || Hidden`. */
  can?: FieldCan | undefined
}

/** What a background export's job gets: enough for the server to make the same file with `stream`. */
type ExportJobInput<F> = {
  export: string
  resource: string
  format: ExportFormat
  query: ExportQuery<F>
  columns: readonly string[]
  filename: string
  /** The language code the headers are worded in. */
  locale: string | undefined
}

type ExportBackground<F> = {
  /** Started with an `ExportJobInput`: its `download` is the file. */
  job: Job<ExportJobInput<F>, unknown>
  /** An export of more rows runs as the job. Default 2 000. */
  over?: number
}

type ExportFilenameContext = {
  format: ExportFormat
  resource: string /** `2026-12-12`. */
  date: string
}

type ExportOptions<T, F> = {
  /** Default `<resource key>.export`. */
  id?: string
  /** The first is the default. */
  formats: readonly ExportFormat[]
  /** By key (`"customer.name"`) or with its own label and cells. Default: the resource's shown columns. */
  columns?: readonly (string | ExportColumnDef<T>)[]
  /** Default `<resource key>-<date>.<format>`. */
  filename?: string | ((context: ExportFilenameContext) => string)
  /** The most rows an export reads. Default the resource's `exportLimit`. */
  limit?: number
  /** Default 500. */
  pageSize?: number
  /** Exports over `over` rows start this job instead. */
  background?: ExportBackground<F>
  /**
   * The service exports on the server (its `export`): `run` answers the file, or the link or job it gives instead.
   * `restService` reads the list URL with `export` and `columns`, as the OpenAPI contract describes it.
   */
  server?: boolean
}

type ExportColumn<T> = ExportBodyColumn<T> & {
  /** The resource's column it shows, when it is one. */
  column: ResolvedColumn<T> | undefined
  /** Its definition gives its own `value` or `format`, which a block's `cell` leaves as they are. */
  custom: boolean
}

type ExportColumnsOptions = CheckContext & {
  locale?: Locale | undefined
  /** The view's shown columns, in their order; all the export's by default. */
  keys?: readonly string[] | undefined
}

type ExportRunOptions<T> = RunOptions & {
  /** Default the first of `formats`. */
  format?: ExportFormat | undefined
  /** The view's shown columns, in their order; all the export's by default. */
  columns?: readonly string[] | undefined
  /** The headers' language; the app's by default. */
  locale?: Locale | undefined
  /** A cell of a block's own, for a column it shows: `undefined` keeps the export's. */
  cell?: ((column: ExportColumn<T>, row: T) => ExportCell | undefined) | undefined
  /** The `DataLayer`'s cache, to read related records from. */
  context?: Omit<RelationContext, "signal" | "session"> | undefined
  onProgress?: ((done: number, total: number | undefined) => void) | undefined
  /** The `notAllowed` wording for a refused permission. */
  notAllowed?: string | undefined
}

type ExportStreamOptions<T, F> = ExportRunOptions<T> & {
  /** Reads one page: the resource's `listWith` by default; a route handler passes its own, scoped to the request. */
  list?: ((query: Query<F>, context: CallContext) => Promise<Page<T>>) | undefined
}

type ExportFile = {
  kind: typeof ExportOutcomeKind.file
  file: Blob
  filename: string
  mediaType: string
  /** How many it holds, when the app made it. */
  rows?: number | undefined
}

type ExportLink = {
  kind: typeof ExportOutcomeKind.link
  url: string
  filename: string
  mediaType: string
}

/** `run` is the `background` job's run; a service's own job has only its `id`. */
type ExportJob = {
  kind: typeof ExportOutcomeKind.job
  id: string
  run: JobRun | undefined
}

type ExportOutcome = ExportFile | ExportLink | ExportJob

type ExportStream = {
  body: ReadableStream<Uint8Array>
  filename: string
  mediaType: string
  total: number | undefined
}

type Export<T, Id = unknown, F = unknown> = {
  readonly id: string
  readonly resource: Resource<T, Id, F>
  readonly options: ExportOptions<T, F>
  readonly formats: readonly ExportFormat[]
  readonly limit: number
  /** The resource's `export` permission. */
  check(context?: CheckContext): Decision
  checkFormat(format: ExportFormat): Decision
  /** Worded in `locale`, the ones the session may see, in the order of `keys`. */
  columns(options?: ExportColumnsOptions): ExportColumn<T>[]
  filename(format: ExportFormat, now?: Date): string
  /**
   * The file made here, the service's link or job with `server`, or the `background` job once there are more than
   * `over` rows. Rejects with an `ActionRefusedError` for a refused permission or format, or more rows than `limit`.
   */
  run(query: ExportQuery<F>, options?: ExportRunOptions<T>): Promise<ExportOutcome>
  /** The file as a stream, for a route handler or a job: reads the first page before it answers, to refuse the same. */
  stream(query: ExportQuery<F>, options?: ExportStreamOptions<T, F>): Promise<ExportStream>
}

type AnyExport = Export<any, any, any>

/**
 * An export of a resource's list, the current view's filter, search, sort and columns: CSV, Excel or JSON, made in the
 * browser, downloaded from the backend, or run as a job when it's large. Headers come from the catalogs.
 */
declare function defineExport<T, Id, F>(resource: Resource<T, Id, F>, options: ExportOptions<T, F>): Export<T, Id, F>

/** The params a list URL names an export with: `?export=csv&columns=number,total`. */
declare const exportParams: {
  readonly format: string
  readonly columns: string
}

/** `text` is what CSV writes; `value` what JSON keeps and what Excel types (a number, a boolean, a `Date`). */
type ExportCell = {
  text: string
  value: unknown
}

/** `value` keeps a number, a boolean or a `Date` as a typed cell. */
type SheetColumn<T> = CsvColumn<T> & {
  value?: (row: T) => unknown
  /** In characters; from the longest value by default, 8 to 60. */
  width?: number
}

type XlsxExportOptions<T> = Omit<CsvExportOptions<T>, "columns"> & {
  columns: readonly SheetColumn<T>[]
  /** At most 31 characters. Default "Sheet1". */
  sheet?: string
}

/**
 * Text cells are inline strings, never formulas. The writer loads on the first call. A `Date` is written as its
 * wall-clock time here.
 */
declare function toXlsx<T>(
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
  options?: {
    sheet?: string
  },
): Promise<Blob>

/** Reads up to the resource's `exportLimit`; over it, answers with a refusal before reading the rest. */
declare function exportXlsx<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: XlsxExportOptions<T>,
  tooLarge: (count: number, limit: number) => string,
): Promise<Blob | DeniedDecision>
```

<!-- /reference -->

<!-- reference /files files -->

```ts
declare class FileReadError extends Error {
  name: string
}

/** Saves a file made in the page, as a click on a download link does. */
declare function saveFile(file: Blob, filename: string): void

type SaveDownloadOptions = {
  /** Default the server's `Content-Disposition`, else the URL's last segment. */
  filename?: string | undefined
  /** What the file is, so another type in its place fails. */
  mediaType?: string | undefined
  signal?: AbortSignal | undefined
  fetch?: typeof fetch | undefined
}

declare const xlsxMediaType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
```

<!-- /reference -->

<!-- reference /files core -->

```ts
declare const FileFormat: {
  readonly csv: "csv"
  readonly xlsx: "xlsx"
}
type FileFormat = (typeof FileFormat)[keyof typeof FileFormat]

/** What `defineExport` writes: `FileFormat` and JSON. */
declare const ExportFormat: {
  readonly csv: "csv"
  readonly xlsx: "xlsx"
  readonly json: "json"
}
type ExportFormat = (typeof ExportFormat)[keyof typeof ExportFormat]

declare const ImportMode: {
  readonly create: "create"
  readonly upsert: "upsert"
}
type ImportMode = (typeof ImportMode)[keyof typeof ImportMode]
```

<!-- /reference -->

### 13.3 `defineUpload`: files with progress, cancel and retry

A field that holds a file holds the reference to the stored file, never its bytes. `defineUpload` says what a field accepts and how each file reaches storage; a field takes it with `upload` (`invoice: file({ label: "Invoice", upload: invoicePdf })`), which makes it a `FieldKind.file` (`as: FieldKind.image` for pictures, `multiple` for a list).

```ts
import { defineUpload, signedUrlTransport, type SignedTarget } from "@eskais/app-sdk/files"
import { problemDetailError } from "@eskais/app-sdk"

export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: 10_000_000,
  maxFiles: 1,
  transport: signedUrlTransport({
    async sign(file, { signal }) {
      const response = await fetch("/api/uploads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
        signal,
      })
      if (!response.ok) throw await problemDetailError(response)
      const target: SignedTarget<string> = await response.json()
      return target
    },
  }),
})
```

#### Which transport

| Where the file goes                                                      | Transport                            | Notes                                                             |
| ------------------------------------------------------------------------ | ------------------------------------ | ----------------------------------------------------------------- |
| S3, R2, GCS (V4), Azure Blob (SAS), Supabase's signed upload URL         | `signedUrlTransport`                 | one `PUT` up to the store's single-request limit (5 GB on S3)     |
| S3 or R2 with a presigned POST policy                                    | `signedPostTransport`                | the policy's fields, then the file                                |
| Your backend, `multipart/form-data` (Spring `MultipartFile`, Next route) | `multipartTransport`                 | the session goes along; `{ json }` parts for `@RequestPart`       |
| Your backend, the bytes as the body (`PUT /api/products/7/image`)        | `rawTransport`                       | name the file with `contentDisposition(file.name)` in `headers`   |
| A file over about 100 MB: S3 or R2 multipart, GCS resumable, Azure       | `chunkedTransport` (`ChunkProtocol`) | parts in parallel; a retry sends only what's missing              |
| A tus server: tusd, Supabase's resumable endpoint                        | `tusTransport`                       | resumes from the server's offset, no dependency                   |
| A legacy API that takes the file inside the record's JSON                | `inlineTransport` (`InlineEncoding`) | no request: a `data:` URL or base64 in the value; 1 MB by default |
| A provider's SDK: Firebase, UploadThing, Cloudinary's own                | `customTransport`                    | your `send`, honouring `signal` and calling `onProgress`          |

Eight kinds (`UploadTransportKind`), one contract: every transport is `{ kind, send, remove? }`. `send(file, context)` stores one file and resolves with its reference; `remove(ref, context)`, when there is one, deletes a stored file that no record kept (below). Each factory (`signedUrlTransport`, `signedPostTransport`, `multipartTransport`, `rawTransport`, `chunkedTransport`, `tusTransport`, `inlineTransport`, `customTransport`) returns that object with its `kind` and `send`; a literal object of a built-in kind (`{ kind: UploadTransportKind.raw, url, read }`) gets the same `send`.

`send` gets an `UploadTransportContext`: `signal` (cancel), `session`, `idempotencyKey` (one per file, the same on every try), `onProgress(loaded, total)` in bytes, `target` (the record the file belongs to), `backend` (the upload's), `request(request)`, which is `uploadRequest` with this context, and `resume` (`get`, `set`, `clear`), a JSON state kept for the file across its tries. A `custom` transport that sends through `request` gets progress, cancel, the backend client and the session rules below without code of its own.

Who gets the session (`UploadAuth`): `multipart`, `raw` and `tus` send the session's token as `Authorization: Bearer …`, the idempotency key as `Idempotency-Key`, and the backend client's headers only to the app's own origin, a relative URL or one on the page's or the backend's origin (`UploadAuth.session`). Any other origin, like Cloudinary's or UploadThing's, gets only the transport's own `headers` (`UploadAuth.none`). The transport's `auth` overrides it either way: `auth: UploadAuth.none` for a third party served from your own domain, `auth: UploadAuth.session` for your API on another origin that isn't the backend client's. `signedUrl`, `signedPost` and `chunked` never send the session to the store.

`backend` (a `createBackendClient`) sends uploads through the app's backend client: a relative transport URL is joined to its `baseUrl`, and a request with `UploadAuth.session` carries its `headers` (a CSRF token, a tenant) and, with `credentials: "include"`, its cookies to another origin. `uploadRequest({ method, url, body, headers, auth, accept }, context)` is that request outside a transport: it reports progress through `context.onProgress`, resolves with `{ status, headers, body }` (an S3 part's `ETag`), and resolves on a status in `accept` instead of rejecting (GCS's `308 Resume Incomplete`). `method` is an `UploadMethod`: `HttpMethod`'s and `HEAD`.

Contracts:

- `check` refuses a file by type, size, count (`maxFiles` counts the files the field already holds) and `validate`, each with an `UploadIssue` worded from the catalog's `upload.issues.*` (`UploadIssueCode`). With `transform` (your compression or HEIC conversion; nothing is bundled), the size is checked on what it produces. `accept` matches the declared type and the extension, never the bytes: a file with an empty type (common on Windows) passes only an extension rule.
- `issues` gives this upload its own sentence for a refusal, over the catalog's: `issues: { [UploadIssueCode.type]: words.imageType, [UploadIssueCode.size]: words.imageSize }`. A message gets `{ file, max }`, the file's name and the size ("2 MB") or count limit. The `resource-upload` block takes `labels` (`browse`, `drop`, `remove`) and `alt` (a stored file's text alternative, like the record's name) for the field's own words.
- Each file is sent `concurrency` at a time (3 by default), with its own progress, cancel and retry. A failed send retries with backoff through `defineErrors`' machinery (2 retries by default, `retry: false` for none) with one idempotency key for every try, also on a retry by hand. An error that retrying can't fix (`forbidden`, `validation`) fails at once. A retry starts the file again, except with `chunked` and `tus`, which keep their session in `resume` and send only what the store doesn't hold.
- `describe(ref)` names a stored file for the field (`{ name, url, size, type }`); a URL string or `{ url, name }` reads as it is by default.
- `upload.open(options)` is the queue without React: `add`, `cancel`, `retry`, `remove`, `clear`, `idle()`, which resolves once nothing waits or is being sent, and `close()`, which cancels everything once nothing shows the queue. Each `UploadItem` has its `status` (`JobState`), `progress` (0 to 1), `attempts`, `ref` or `error`.
- `upload.send(file, context)` runs the transport once without retry, and `upload.remove(ref, { session })` runs its `remove`, resolving `false` when it has none.

#### Presigned PUT: S3, R2, GCS, Azure, Supabase

Your backend signs, the browser sends the file straight to the store with progress, and the store never sees the session. `sign(file, context)` resolves with `{ url, method, headers, ref }`; the file goes there as the raw body with `Content-Type: file.type`, and `headers` overrides any of it (a name is matched in any case). `method` is `PUT` by default.

- S3 and R2: sign with the `Content-Type` the browser will send. One `PUT` takes up to 5 GB (R2 slightly less); past that, `chunkedTransport`.
- GCS V4: the signed `content-type` must match `file.type`; when the server signed another, return it in `headers`.
- Azure Blob with a SAS: Put Blob needs `x-ms-blob-type: BlockBlob`. It's added for a `*.blob.core.windows.net` URL; a custom domain returns it in `headers`. One request takes up to 5000 MiB on recent service versions.
- Supabase: `createSignedUploadUrl` on the server, then this transport (`headers: { "x-upsert": "true" }` to overwrite).
- `complete(target, { response, file }, context)` runs after the store answers, for a backend that confirms (`POST /api/uploads/{id}/complete` resolving with the record) or a reference read from the store's answer. Without it, the reference is `target.ref`.
- `sign` runs on every try, so an expired URL is signed again.

CORS: the bucket allows `PUT` from the app's origin and the headers you sign (`Content-Type`, `x-ms-blob-type` on Azure, `x-upsert` on Supabase).

#### Presigned POST: S3 and R2 form policies

`createPresignedPost` (AWS SDK) returns a URL and form fields. `signedPostTransport({ sign })` posts them as `multipart/form-data`, the fields first and the file last under `field` (`file` by default): S3 ignores every field after the file. `sign` resolves with `{ url, fields, field, ref }`; `complete` reads the answer the same way as above (S3 answers `204` by default, or the XML of `success_action_status: "201"`).

```ts
export const avatar = defineUpload<string>({
  accept: ["image/*"],
  maxSize: 5_000_000,
  maxFiles: 1,
  transport: signedPostTransport({
    sign: (file, { signal }) => backend.post("/api/uploads/policy", { name: file.name, type: file.type }, { signal }),
  }),
})
```

CORS: the bucket allows `POST` from the app's origin.

#### Your backend: Spring, Next and multipart

`multipartTransport({ url, field, fields, method, headers, read })` sends `multipart/form-data` to your own API, `POST` by default or `PUT`. `fields(file, target)` gives the parts sent before the file: a string, a `Blob`, or `{ json }`, sent as an `application/json` part, which is what Spring's `@RequestPart("meta") Meta meta` reads. `headers(context, file)` adds your own; `read(body, file)` turns the answer into the reference.

```ts
export const contract = defineUpload<{ id: number; name: string }>({
  backend,
  transport: multipartTransport({
    url: (_file, id) => `/api/contracts/${String(id)}/files`,
    fields: (file, id) => ({ meta: { json: { contractId: id, originalName: file.name } } }),
    headers: () => ({ "x-xsrf-token": readCookie("XSRF-TOKEN") }),
    read: (body) => storedFile.parse(body),
  }),
})
```

- Auth: the bearer token goes along by itself (above). A cookie session needs the backend on the page's origin, or `backend` with `credentials: "include"` and a CORS policy that allows credentials. Spring's `CookieCsrfTokenRepository` wants the `X-XSRF-TOKEN` header, from `headers` or the backend client's `headers`.
- Server limits to raise or work around: Spring allows 1 MB per file and 10 MB per request by default (`spring.servlet.multipart.max-file-size`, `max-request-size`); a Next server action takes 1 MB (`serverActions.bodySizeLimit`); a Vercel function takes 4.5 MB of request body. Past those, send the file to the store with a signed URL and save only its reference.
- `rawTransport` sends the bytes themselves; name the file with `headers: (_context, file) => ({ "content-disposition": contentDisposition(file.name) })`, which encodes any name (`attachment; filename*=UTF-8''informe%20q3.pdf`).

#### A raw `PUT` that answers with the record

`UploadTransportKind.raw` sends the file itself as the body with its type as `Content-Type` (`PUT` by default, or `POST` and `PATCH`), with the session as `UploadAuth` says, and `read(body, file)` turns the answer into the reference. With `resource`, the reference is the record the server answered with, and `useUpload` and `ResourceUpload` write it into that resource's cache.

```ts
export const productImage = defineUpload<Product>({
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 2_000_000,
  maxFiles: 1,
  resource: () => products,
  describe: (row) => ({ name: row.name, ...(row.imageUrl ? { url: row.imageUrl } : {}) }),
  transport: rawTransport({
    url: (_file, id) => `/api/products/${String(id)}/image`,
    read: (body) => product.parse(body),
  }),
})

<ResourceUpload upload={productImage} target={row.id} value={row.imageUrl ? row : undefined} onValueChange={…} label="Image" image />
```

`target` (on `useUpload`, `ResourceUpload` or the queue's options) is what the `raw` and `multipart` transports' `url(file, target)` and a `custom` transport's `context.target` get: the record the file belongs to. `ResourceForm` gives each upload field the `id` it edits; a create form has no record yet, so a field whose URL needs one shows only when editing (`only: FormStage.edit`). While a field's files wait or are being sent, `ResourceForm` holds Save with the catalog's `upload.busy` beside it ("Wait for the files to finish uploading."), and an agent's `submit` fails with that reason.

#### Through a Next.js route

`backendProxy` streams a request body to the backend without holding it in memory, keeping `content-length`. A route handler of your own that passes the file on to a store does the same with `duplex: "half"`; S3 needs the length of a streamed `PUT`, and the browser's `rawTransport` sends it.

```ts
// app/api/files/route.ts
export async function PUT(request: Request) {
  const { url, key } = await presign(request.headers.get("content-type"))
  const stored = await fetch(url, {
    method: "PUT",
    body: request.body,
    duplex: "half",
    headers: {
      "content-type": request.headers.get("content-type") ?? "application/octet-stream",
      "content-length": request.headers.get("content-length") ?? "",
    },
  })
  return Response.json({ key }, { status: stored.ok ? 201 : 502 })
}
```

On Vercel the 4.5 MB function limit still applies, so proxying a file is for a self-hosted Node server; elsewhere, sign and let the browser send it.

#### Big files: `chunkedTransport` and `tusTransport`

`chunkedTransport({ protocol, partSize, parallel, start, signPart, complete, abort })` sends a file in parts straight to the store, with the whole file's progress. `start(file, context)` asks your backend to open the upload and resolves with a JSON session; a retry, by the queue or by hand, sends only the parts the store doesn't hold yet, and a cancel calls `abort`.

| `ChunkProtocol` | `start` resolves with                                             | Each part                                                          | `complete` gets                                         |
| --------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------- |
| `s3`            | `{ uploadId, key }` from `CreateMultipartUpload`                  | `PUT` to `signPart(session, part)`'s presigned `UploadPart` URL    | `parts` with each `ETag`, for `CompleteMultipartUpload` |
| `gcsResumable`  | `{ url }`: a session started server-side with the page's `Origin` | `PUT` with `Content-Range` to the session, in order; `308` goes on | the last `response` (the object's metadata)             |
| `azureBlocks`   | `{ url }`: the blob's SAS URL                                     | `PUT` with `comp=block&blockid=…`; the block list is committed     | `parts` with each `blockId`, the commit's `response`    |

```ts
export const footage = defineUpload<string>({
  maxSize: 50_000_000_000,
  resume: localResumeStore(),
  transport: chunkedTransport({
    protocol: ChunkProtocol.s3,
    start: (file, { signal }) => backend.post<Multipart>("/api/uploads/multipart", meta(file), { signal }),
    signPart: (session, part, { signal }) =>
      backend.post(`/api/uploads/multipart/${session.uploadId}/parts/${String(part.number)}`, {}, { signal }),
    complete: (session, { parts }, { signal }) =>
      backend.post(`/api/uploads/multipart/${session.uploadId}/complete`, { key: session.key, parts }, { signal }),
    abort: (session) => backend.delete(`/api/uploads/multipart/${session.uploadId}`),
  }),
})
```

- `partSize` is 8 MiB by default. S3 wants at least 5 MiB for every part but the last and at most 10 000 parts; GCS rounds it up to a multiple of 256 KiB; an Azure block takes up to 4000 MiB, 50 000 per blob. `parallel` is 4 by default; GCS sends one chunk after another.
- `resume: localResumeStore()` on the upload keeps the session past a reload, by the file's name, size, date and target: the person picks the same file again and it continues. A browser can't read a file again on its own, so nothing resumes until it's picked.
- CORS: S3 and R2 expose `ETag` (`ExposeHeaders: ["ETag"]`) and allow `PUT`; GCS exposes `Range`; Azure allows `PUT` and `x-ms-blob-content-type`.

`tusTransport({ endpoint, chunkSize, metadata, headers, auth, read })` speaks tus 1.0 (core, creation, termination) without a dependency: it creates the upload with its length and `filename`/`filetype` metadata, `PATCH`es from the server's offset, asks the offset with `HEAD` on a retry, and deletes the upload on cancel. The reference is the upload's URL unless `read(location, file)` says otherwise, and then `remove` deletes it too. Supabase's resumable endpoint (`/storage/v1/upload/resumable`) is tus. The server exposes `Location`, `Upload-Offset` and `Tus-Resumable` to the page.

#### Inline: the file inside the record

`inlineTransport({ encoding, maxSize })` sends nothing: it reads the file into the value, a `data:` URL with `InlineEncoding.dataUrl` or `{ name, type, size, data }` (an `InlineFile`, `data` in base64) with `InlineEncoding.base64`, and the service saves it in the record's JSON. Base64 adds a third, and JSON bodies have limits (1 MB for a Next server action), so a file over `maxSize` (1 MB by default, also the upload's limit unless it sets `maxSize`) is refused with the catalog's size issue. Give `describe` a `url` for a picture: `describe: (file) => ({ name: file.name, url: `data:${file.type};base64,${file.data}` })`.

#### Provider SDKs

A provider's SDK goes in `customTransport({ send })`, honouring `signal` and calling `onProgress`:

```ts
// Firebase Storage
transport: customTransport({
  send: (file, { signal, onProgress, target }) =>
    new Promise((resolve, reject) => {
      const task = uploadBytesResumable(ref(storage, `products/${String(target)}/${file.name}`), file, {
        contentType: file.type,
      })
      signal.addEventListener("abort", () => task.cancel(), { once: true })
      task.on(
        "state_changed",
        (snapshot) => onProgress(snapshot.bytesTransferred, snapshot.totalBytes),
        reject,
        () => {
          getDownloadURL(task.snapshot.ref).then(resolve, reject)
        },
      )
    }),
})
```

- UploadThing: `uploadFiles(endpoint, { files: [file], signal, onUploadProgress })` from `genUploader`, resolving with the file's `ufsUrl` or `key`. Don't point `multipart` at its ingest.
- Cloudinary with an unsigned preset: `multipartTransport({ url: "https://api.cloudinary.com/v1_1/<cloud>/auto/upload", fields: () => ({ upload_preset }), read: (body) => … })`; another origin never gets the session.
- Supabase: `signedUrlTransport` with its signed upload URL for progress, or `tusTransport` for big files.

#### Files no record kept

A file sent from a form that is then cancelled, or taken out of the field, stays in storage unless something deletes it. Two ways, best used together:

- **A temporary prefix, committed on save** (the robust one): sign uploads under `tmp/`, let the store's lifecycle rule expire that prefix after a day, and have the server move or tag the file when the record that points at it is saved. Nothing depends on the browser.
- **`remove` on the transport**: `ResourceForm` keeps track of what it sent and calls the transport's `remove(ref, context)` for a file this form sent and no save kept, when the person takes it out of the field or replaces it, and, for a form without a draft (`draft={false}`), when the form closes without saving. A file stored before the form opened is never deleted, and a save keeps everything sent. A failed removal is left to the prefix rule. `ResourceUpload` alone deletes nothing unless it's given a `tracker`; with one, call `tracker.commit()` once the record saves and `tracker.discard()` when the form is abandoned.

```ts
transport: signedUrlTransport({
  sign: (file, { signal }) => backend.post("/api/uploads", { name: file.name, type: file.type }, { signal }),
  remove: (key, { request }) => request({ method: HttpMethod.delete, url: `/api/uploads/${key}` }).then(() => undefined),
}),
```

#### A file field without `upload`

Without `upload`, a file field puts the `File` itself in the form's value. `restService` refuses to send it inside JSON, where it would arrive as `{}`: the create or update fails with a validation error on that field. `restService(base, { body: BodyEncoding.multipart })` sends creates and updates as `multipart/form-data` instead: the record as a JSON part named `data` (`dataPart` renames it, for Spring's `@RequestPart("product")`) and each `File` or `Blob` value, or list of them, as parts under its field's key, so a Spring `@RequestPart` DTO and its `MultipartFile` arrive in one request.

<!-- reference /files upload -->

```ts
/** A big file in parts straight to the store: S3 or R2 multipart, a GCS resumable session, an Azure block list. */
declare function chunkedTransport<Ref, State>(
  options: TransportOptions<ChunkedTransport<Ref, State>>,
): ChunkedTransport<Ref, State> & Sending<Ref>

/**
 * The file read into the record, for a legacy API that takes it in the JSON body: a `data:` URL, or
 * `{ name, type, size, data }` in base64. Refuses a file over `maxSize` (1 MB by default).
 */
declare function inlineTransport(
  options: InlineOptions<string> & {
    encoding: typeof InlineEncoding.dataUrl
  },
): InlineTransport<string> & Sending<string>
declare function inlineTransport(
  options: InlineOptions<InlineFile> & {
    encoding: typeof InlineEncoding.base64
  },
): InlineTransport<InlineFile> & Sending<InlineFile>

type UploadItem<Ref> = {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly type: string
  readonly status: JobState
  readonly loaded: number
  readonly total: number
  /** From 0 to 1. */
  readonly progress: number
  readonly attempts: number
  readonly ref?: Ref
  readonly error?: AppError
  /** In the queue's language. */
  readonly message?: string
}

type UploadSnapshot<Ref> = {
  readonly items: readonly UploadItem<Ref>[]
  /** From the last `add`. */
  readonly rejected: readonly UploadIssue[]
  readonly isPending: boolean
  /** In the order the files were added. */
  readonly refs: readonly Ref[]
}

type UploadQueueOptions<Ref> = {
  /**
   * Classifies and words failures, and re-authenticates a `401` or an expired session as every other call does; the
   * upload's `retry` still decides the tries.
   */
  errors?: Errors
  session?: Session
  locale?: Locale
  /** From `locale`, or English, by default. */
  labels?: UploadLabels
  /** Counts toward `maxFiles`. */
  existing?: () => number
  /** Passed to the transport with each file added from now on: the record the files belong to. */
  target?: unknown
  /** Each file the transport accepted. */
  onSuccess?: (item: UploadItem<Ref>) => void
}

type UploadQueue<Ref> = {
  getSnapshot(): UploadSnapshot<Ref>
  subscribe(listener: () => void): () => void
  /** Sending starts at once. */
  add(files: readonly File[]): UploadCheck
  cancel(id: string): Decision
  /** With the same idempotency key. */
  retry(id: string): Decision
  /** Cancels it first when it's being sent. */
  remove(id: string): Decision
  clear(): void
  /** Ends the queue: cancels what's being sent and empties it, as an unmounted field does. */
  close(): void
  /** Resolves once nothing is waiting or being sent. */
  idle(): Promise<UploadSnapshot<Ref>>
  configure(options: UploadQueueOptions<Ref>): void
}

/**
 * Who a request carries the session to: `session` sends the backend client's headers and credentials, the session's
 * bearer token and the idempotency key; `none` sends only the transport's own headers, for a third-party store.
 */
declare const UploadAuth: {
  readonly session: "with-session"
  readonly none: "without-session"
}
type UploadAuth = (typeof UploadAuth)[keyof typeof UploadAuth]

/** `HttpMethod` and `HEAD`, which asks a tus server for an upload's offset. */
declare const UploadMethod: {
  readonly get: "GET"
  readonly post: "POST"
  readonly put: "PUT"
  readonly patch: "PATCH"
  readonly delete: "DELETE"
  readonly head: "HEAD"
}
type UploadMethod = (typeof UploadMethod)[keyof typeof UploadMethod]

type UploadRequest = {
  method: UploadMethod
  /** A relative URL is joined to the backend client's `baseUrl`. */
  url: string
  /** None for a `HEAD` or a status query; a string for an XML or JSON body (Azure's block list). */
  body?: Blob | FormData | string | undefined
  headers?: Readonly<Record<string, string>>
  /**
   * `UploadAuth.session` by default for a relative URL or one on the page's or the backend's origin, `none` for any
   * other: a third party never gets the session's token unless this says so.
   */
  auth?: UploadAuth
  /** Statuses outside 200–299 that resolve instead of rejecting, like GCS's `308 Resume Incomplete`. */
  accept?: readonly number[]
}

type UploadResponse = XhrResponse

type UploadRequestContext = CallContext & {
  /** The app's backend client: its `baseUrl`, headers (CSRF) and credentials. */
  backend?: Backend | undefined
  onProgress?: (loaded: number, total?: number) => void
}

/**
 * One request with upload progress, for a transport of your own: a relative URL goes to the backend client's
 * `baseUrl`, and `UploadAuth.session` (the default for the app's own origin) adds the client's headers and
 * credentials, the session's bearer token and the idempotency key. Resolves with the status, the headers and the body
 * (JSON when it parses, else text); a status outside 200–299 and `accept` rejects with a `ServiceFailure`.
 */
declare function uploadRequest(request: UploadRequest, context: UploadRequestContext): Promise<UploadResponse>

/** A `Content-Disposition` that names the file in any language: `attachment; filename*=UTF-8''informe%20q3.pdf`. */
declare function contentDisposition(name: string): string

/** Where `chunked` and `tus` keep a file's session past a reload, by the file's fingerprint and target. */
type UploadResumeStore = {
  get(key: string): unknown
  set(key: string, state: unknown): void
  delete(key: string): void
}

/**
 * `localStorage` under `prefix`: a person who reloads mid-upload and picks the same file again continues where it
 * stopped. A browser can't read the file again by itself, so the person picks it. Without storage it keeps nothing.
 */
declare function localResumeStore(prefix?: string): UploadResumeStore

/**
 * The files a form sent that no save has kept yet. `drop` removes one from storage once the person takes it out of the
 * field or replaces it, `commit` keeps them all once the form saves, and `discard` removes what's left when the form
 * closes without saving. Only a transport with `remove` deletes anything; a file stored before stays.
 */
type UploadTracker = {
  /** A file this form's field sent. */
  created<Ref>(upload: Upload<Ref>, ref: Ref, context?: UploadRemoveContext): void
  /** The person took it out of the field: removed from storage when this form sent it and nothing saved it. */
  drop(ref: unknown): void
  /** The form saved: what it sent stays. */
  commit(): void
  /** The form closed without saving: removes every file it sent. */
  discard(): void
  /** How many sent files no save has kept. */
  readonly size: number
}

declare const UploadTransportKind: {
  readonly signedUrl: "signed-url"
  readonly multipart: "multipart"
  readonly raw: "raw"
  readonly custom: "custom"
  readonly signedPost: "signed-post"
  readonly chunked: "chunked"
  readonly tus: "tus"
  readonly inline: "inline"
}
type UploadTransportKind = (typeof UploadTransportKind)[keyof typeof UploadTransportKind]

/** How `chunked` talks to the store: S3 or R2 multipart, a GCS resumable session, an Azure block list. */
declare const ChunkProtocol: {
  readonly s3: "s3"
  readonly gcsResumable: "gcs-resumable"
  readonly azureBlocks: "azure-blocks"
}
type ChunkProtocol = (typeof ChunkProtocol)[keyof typeof ChunkProtocol]

/** What `inline` keeps: the data URL itself, or `{ name, type, size, data }` with the bytes in base64. */
declare const InlineEncoding: {
  readonly dataUrl: "data-url"
  readonly base64: "base64"
}
type InlineEncoding = (typeof InlineEncoding)[keyof typeof InlineEncoding]

/**
 * `onProgress` takes bytes; `target` is the queue's when the file was added (the record it belongs to); `backend` is
 * the upload's, for `uploadRequest`.
 */
type UploadSendContext = CallContext & {
  onProgress: (loaded: number, total?: number) => void
  target?: unknown
  backend?: Backend | undefined
  /** Where `chunked` and `tus` keep their session between tries; `upload.send` makes one when it's missing. */
  resume?: UploadResume | undefined
}

/**
 * What every transport's `send` gets: `request` is `uploadRequest` with this context (progress, the backend client,
 * the session as `UploadAuth` says), and `resume` keeps a state across the tries of one file.
 */
type UploadTransportContext = UploadSendContext & {
  request(request: UploadRequest): Promise<UploadResponse>
  resume: UploadResume
}

/**
 * A state kept for one file across its tries, and across reloads with the upload's `resume` store: a multipart
 * upload's id and the parts already stored. It holds JSON.
 */
type UploadResume = {
  get(): unknown
  set(state: unknown): void
  clear(): void
}

type UploadRemoveContext = {
  signal?: AbortSignal | undefined
  session?: Session | undefined
}

/** What `remove` gets: `request` is `uploadRequest` with the upload's backend and the session. */
type UploadTransportRemoveContext = CallContext & {
  backend?: Backend | undefined
  request(request: UploadRequest): Promise<UploadResponse>
}

/**
 * The one contract every transport keeps: `send` stores one file and resolves with its reference, and `remove`
 * deletes a stored one that no record kept. The built-in factories (`signedUrlTransport`…) return both; a literal
 * object of a built-in kind gets its `send` from the kind.
 */
type UploadTransportBase<Ref> = {
  send?(file: File, context: UploadTransportContext): Promise<Ref>
  /**
   * Deletes a file this field sent that the form never saved: dropped from the field, replaced, or left in a form
   * that closed without saving. The robust way is still a temporary prefix the server moves on save.
   */
  remove?(ref: Ref, context: UploadTransportRemoveContext): Promise<void>
}

type SignedTarget<Ref> = {
  url: string
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post
  /**
   * Over `Content-Type: file.type`. Azure's Put Blob needs `x-ms-blob-type: BlockBlob`, added for a
   * `*.blob.core.windows.net` URL; a custom domain returns it here.
   */
  headers?: Readonly<Record<string, string>>
  ref: Ref
}

type SignedUrlTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.signedUrl
  sign(file: File, context: CallContext): Promise<SignedTarget<Ref>>
  /** After the store answers: confirm with the backend (`POST /api/uploads/{id}/complete`) or read the answer. */
  complete?(target: SignedTarget<Ref>, result: UploadResult, context: CallContext): Promise<Ref> | Ref
}

/** What the store answered for one file: the response and the file it took. */
type UploadResult = {
  response: UploadResponse
  file: File
}

/** An S3 or R2 presigned POST (`createPresignedPost`): the policy's fields go before the file. */
type SignedPostTarget<Ref> = {
  url: string
  fields: Readonly<Record<string, string>>
  /** Default `file`. */
  field?: string
  ref: Ref
}

type SignedPostTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.signedPost
  sign(file: File, context: CallContext): Promise<SignedPostTarget<Ref>>
  complete?(target: SignedPostTarget<Ref>, result: UploadResult, context: CallContext): Promise<Ref> | Ref
}

/** A part's value: text, a file, or `{ json }`, sent as an `application/json` part (Spring's `@RequestPart` DTO). */
type MultipartValue =
  | string
  | Blob
  | {
      json: unknown
    }

type MultipartTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.multipart
  url: string | ((file: File, target: unknown) => string)
  /** Default `POST`. */
  method?: typeof HttpMethod.post | typeof HttpMethod.put
  /** Default `file`. */
  field?: string
  /** Sent before the file. */
  fields?: (file: File, target: unknown) => Readonly<Record<string, MultipartValue>>
  /** By the URL's origin by default: `session` for the app's own, `none` for another (see `UploadAuth`). */
  auth?: UploadAuth
  /** With `UploadAuth.session`, `session.token()` goes as `Authorization: Bearer …`, the key as `Idempotency-Key`. */
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

/**
 * The file itself as the body, with its type as `Content-Type`: `PUT /api/products/7/image`. `read` turns the answer
 * into the reference, which may be the updated record.
 */
type RawTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.raw
  /** `target` is what the field or `useUpload` was given: the record's id. */
  url: string | ((file: File, target: unknown) => string)
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post | typeof HttpMethod.patch
  /** By the URL's origin by default: `session` for the app's own, `none` for another (see `UploadAuth`). */
  auth?: UploadAuth
  /**
   * With `UploadAuth.session`, `session.token()` goes as `Authorization: Bearer …`, the key as `Idempotency-Key`. The
   * file's name goes here when the server wants it: `{ "content-disposition": contentDisposition(file.name) }`.
   */
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

type CustomTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.custom
  send(file: File, context: UploadTransportContext): Promise<Ref>
}

/** Where one part goes: a presigned `UploadPart` URL, or an Azure `comp=block` URL. */
type ChunkTarget = {
  url: string
  headers?: Readonly<Record<string, string>>
}

/** One stored part: S3's `ETag`, Azure's block id. Numbers start at 1. */
type ChunkPart = {
  number: number
  size: number
  etag?: string
  blockId?: string
}

type ChunkedResult = {
  parts: readonly ChunkPart[]
  file: File
  response?: UploadResponse | undefined
}

/**
 * A big file in parts, to the store itself. `start` asks your backend to open the upload (S3's
 * `CreateMultipartUpload`, a GCS resumable session started with the page's `Origin`, an Azure SAS URL) and resolves
 * with a JSON session; GCS and Azure need its `url`. A retry sends only the parts that aren't stored.
 */
type ChunkedTransport<Ref, State = unknown> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.chunked
  protocol: ChunkProtocol
  /** In bytes, 8 MiB by default. S3 wants 5 MiB or more but the last; GCS rounds up to a multiple of 256 KiB. */
  partSize?: number
  /** Parts in flight, 4 by default; GCS sends one after another. */
  parallel?: number
  start(file: File, context: CallContext): Promise<State>
  /** S3: presign `UploadPart` for this part. Azure: by default the session's `url` with `comp=block`. */
  signPart?(session: State, part: ChunkPart, context: CallContext): Promise<ChunkTarget> | ChunkTarget
  /**
   * S3: `CompleteMultipartUpload` with the parts. GCS: read the last chunk's `response`. Azure: the block list is
   * already committed. Resolves with the reference.
   */
  complete(session: State, result: ChunkedResult, context: CallContext): Promise<Ref> | Ref
  /** On cancel: S3's `AbortMultipartUpload`. GCS and Azure sessions expire on their own. */
  abort?(session: State, context: CallContext): Promise<void> | void
}

/** tus 1.0 (core, creation, termination): Supabase's resumable endpoint, tusd, any tus server. */
type TusTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.tus
  endpoint: string
  /** One `PATCH` for the whole file by default. */
  chunkSize?: number
  /** `filename` and `filetype` by default. */
  metadata?: (file: File, target: unknown) => Readonly<Record<string, string>>
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  auth?: UploadAuth
  /** The reference: `tusTransport` makes it the upload's URL when this is left out. */
  read(location: string, file: File): Ref
}

/** A file read into the record: a legacy API that takes it in the JSON body. */
type InlineFile = {
  name: string
  type: string
  size: number
  data: string
}

type InlineTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.inline
  /** `dataUrl` resolves with a `data:` URL, `base64` with an `InlineFile`. */
  encoding: InlineEncoding
  /** In bytes, 1 MB by default: base64 adds a third, and JSON bodies have limits. */
  maxSize?: number
  /** The reference from what was read: `inlineTransport` keeps it as it is when this is left out. */
  read(value: string | InlineFile, file: File): Ref
}

type UploadTransport<Ref> =
  | SignedUrlTransport<Ref>
  | MultipartTransport<Ref>
  | RawTransport<Ref>
  | CustomTransport<Ref>
  | SignedPostTransport<Ref>
  | ChunkedTransport<Ref>
  | TusTransport<Ref>
  | InlineTransport<Ref>

/** A transport with its `send`, as every factory returns it. */
type Sending<Ref> = {
  send(file: File, context: UploadTransportContext): Promise<Ref>
}

/** A transport's options: everything but the `kind` its factory sets and the `send` it makes. */
type TransportOptions<T> = Omit<T, "kind" | "send">

/** A presigned `PUT` (S3, R2, GCS V4, Azure SAS, Supabase's signed upload URL), with progress. */
declare function signedUrlTransport<Ref>(
  options: TransportOptions<SignedUrlTransport<Ref>>,
): SignedUrlTransport<Ref> & Sending<Ref>

/** An S3 or R2 presigned POST policy: the signed fields, then the file. */
declare function signedPostTransport<Ref>(
  options: TransportOptions<SignedPostTransport<Ref>>,
): SignedPostTransport<Ref> & Sending<Ref>

/** A `multipart/form-data` request to your backend: Spring's `MultipartFile`, a Next route handler. */
declare function multipartTransport<Ref>(
  options: TransportOptions<MultipartTransport<Ref>>,
): MultipartTransport<Ref> & Sending<Ref>

/** The file itself as the body of a request to your backend. */
declare function rawTransport<Ref>(options: TransportOptions<RawTransport<Ref>>): RawTransport<Ref> & Sending<Ref>

/** Your own `send`: a provider's SDK (Firebase, UploadThing) or a protocol of your own. */
declare function customTransport<Ref>(
  options: TransportOptions<CustomTransport<Ref>> & Sending<Ref>,
): CustomTransport<Ref>

/**
 * tus 1.0 with creation and termination, no dependency: a retry resumes from the server's offset and a cancel deletes
 * the upload. Without `read` the reference is the upload's URL, and `remove` deletes it too.
 */
declare function tusTransport(options: Omit<TusOptions<string>, "read">): TusTransport<string> & Sending<string>
declare function tusTransport<Ref>(options: TusOptions<Ref>): TusTransport<Ref> & Sending<Ref>

declare const UploadIssueCode: {
  readonly type: "file-type"
  readonly size: "file-too-large"
  readonly count: "too-many-files"
  readonly invalid: "invalid"
}
type UploadIssueCode = (typeof UploadIssueCode)[keyof typeof UploadIssueCode]

/** The words of an upload field that an upload may give its own: `defineUpload({ labels })`. */
declare const UploadLabel: {
  readonly drop: "drop"
  readonly browse: "browse"
  readonly remove: "remove"
  readonly retry: "retry"
  readonly cancel: "cancel"
}
type UploadLabel = (typeof UploadLabel)[keyof typeof UploadLabel]

type UploadedFile = {
  name: string
  url?: string
  size?: number
  type?: string
}

type UploadOptions<Ref> = {
  /** As a file input's `accept`: `.pdf`, `application/pdf`, `image/*`. */
  accept?: readonly string[]
  /** In bytes, after `transform`. */
  maxSize?: number
  /** Counts the files the field already holds; 1 makes it a single file. */
  maxFiles?: number
  /** Runs after the type and size checks. */
  validate?(file: File): boolean | TextRefusal
  transform?(
    file: File,
    context: {
      signal: AbortSignal
    },
  ): Promise<File | Blob> | File | Blob
  transport: UploadTransport<Ref>
  /**
   * The app's backend client (`createBackendClient`): a relative transport URL is joined to its `baseUrl`, and a
   * request with `UploadAuth.session` carries its headers (CSRF) and, with `credentials: "include"`, its cookies.
   */
  backend?: Backend
  /** One idempotency key for every try. 2 retries by default; `false` for none. */
  retry?: RetryOptions | false
  /** Default 3. */
  concurrency?: number
  /**
   * Keeps a `chunked` or `tus` session past a reload (`localResumeStore()`), by the file's name, size, date and
   * target: picked again, the same file continues where it stopped. Without it a session lasts as long as the queue.
   */
  resume?: UploadResumeStore
  /** A URL string or `{ url, name }` reads as it is by default. */
  describe?(ref: Ref): UploadedFile
  /**
   * The transport answers with a record of this resource (an image `PUT` that returns the product): `useUpload` and
   * `ResourceUpload` write it into the resource's cache.
   */
  resource?: () => AnyResource
  /**
   * This upload's own sentence for a refused file, over the catalog's `upload.issues.*`: `msg("products.imageType")`
   * for "Image must be PNG, JPEG or WebP.". A message gets `{ file, max }`: the file's name and the size or count limit.
   */
  issues?: Readonly<Partial<Record<UploadIssueCode, Text>>>
  /**
   * This upload's own words over the catalog's `dropFile`, `browseFiles` and `upload.*`: `drop` beside the picker,
   * `browse` its button (`msg("products.chooseImage")` for "Choose an image"), and a file's `remove`, `retry` and
   * `cancel` buttons, whose message gets `{ name }`, the file's name.
   */
  labels?: Readonly<Partial<Record<UploadLabel, Text>>>
  /** A stored image's text alternative, like the record's name or a caption it keeps; the file's name by default. */
  alt?: (file: UploadedFile) => Text
}

/** `message` is in the language of the labels it was checked with. */
type UploadIssue = {
  code: UploadIssueCode
  file: string
  message: string
}

type UploadCheckOptions = {
  /** Counts toward `maxFiles`. */
  existing?: number
  /** Default the app's language. */
  locale?: Locale
  /** From `locale` by default. */
  labels?: UploadLabels
}

type UploadCheck = {
  accepted: File[]
  rejected: UploadIssue[]
}

type Upload<Ref> = {
  readonly options: UploadOptions<Ref>
  readonly accept: readonly string[]
  readonly multiple: boolean
  readonly concurrency: number
  /** The files it takes and why it refuses the others. The size is checked here only when there's no `transform`. */
  partition(files: readonly File[], options?: UploadCheckOptions): UploadCheck
  /** Why a prepared file is too large; `undefined` when it fits. */
  issueOf(
    file: Blob & {
      name?: string
    },
    options?: UploadCheckOptions,
  ): UploadIssue | undefined
  /** Runs `transform`, once. */
  prepare(
    file: File,
    options?: {
      signal?: AbortSignal | undefined
    },
  ): Promise<File>
  /** Runs the transport once, without retry. */
  send(file: File, context: UploadSendContext): Promise<Ref>
  describe(ref: Ref): UploadedFile
  /**
   * This upload's own `labels` word, for the file `name`, in `locale` (the app's language by default); `undefined`
   * when it has none, so the catalog's shows.
   */
  labelOf(
    label: UploadLabel,
    context?: {
      name?: string
      locale?: Locale
    },
  ): string | undefined
  /** A stored file's text alternative from `alt`; `undefined` without one. */
  altOf(
    file: UploadedFile,
    context?: {
      locale?: Locale
    },
  ): string | undefined
  /**
   * Deletes a stored file through the transport's `remove`: `false` when it has none. For a file no record kept;
   * `createUploadTracker` decides when.
   */
  remove(ref: Ref, context?: UploadRemoveContext): Promise<boolean>
  /** A queue for one field or record; `close()` it once nothing shows it. */
  open(context?: UploadQueueOptions<Ref>): UploadQueue<Ref>
}

/** A record keeps the reference the transport resolves with, never the bytes. */
declare function defineUpload<Ref>(options: UploadOptions<Ref>): Upload<Ref>
```

<!-- /reference -->

`useUpload(upload, { existing, onSuccess })` gives a component the queue (`upload.open()`) with the `DataLayer`'s error policy, session and language. Unmounting closes it, which cancels what's still being sent. The `resource-upload` block (`ResourceUpload`) draws it, and `ResourceForm` uses it for every field with `upload`.

<!-- reference /files/react use-upload -->

```ts
type UseUploadOptions<Ref> = {
  /** How many files the field already holds, toward `maxFiles`. */
  existing?: number
  /** Runs once a file is stored, with its reference. */
  onSuccess?: (item: UploadItem<Ref>) => void
  /** Given to the transport with each file chosen from now on: the id of the record the file belongs to. */
  target?: unknown
}

type UploadState<Ref> = UploadSnapshot<Ref> &
  Omit<UploadQueue<Ref>, "getSnapshot" | "subscribe" | "configure" | "close">

/**
 * Failures go through the `DataLayer`'s `errors` policy; unmounting cancels what's still being sent. With the upload's
 * `resource`, each reference (the record the server answered with) is written into that resource's cache.
 */
declare function useUpload<Ref>(upload: Upload<Ref>, options?: UseUploadOptions<Ref>): UploadState<Ref>
```

<!-- /reference -->

## 14. Settings, idle timeout and dialogs

### 14.1 `defineSettings`

Typed preferences: their fields, their defaults and a store. Writes show at once, the fields check every value, and changes show in the app's other tabs.

```ts
import { defineValues, TextFormat } from "@eskais/app-sdk"
import { cookiePreferences, defineSettings, SettingsScope } from "@eskais/app-sdk/settings"

import { choice, number, text } from "@/components/ui/fields"

export const density = defineValues({ default: "Comfortable", compact: "Compact" })

export const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density" }),
    pageSize: number({ label: "Rows per page", integer: true, min: 10, max: 100 }),
    notificationEmail: text({ label: "Email for notices", format: TextFormat.email }),
  },
  defaults: { density: density.values.default, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences({ prefix: "backoffice" }),
})

export const invoicing = defineSettings({
  id: "invoicing",
  label: "Invoicing",
  fields: { dueDays: number({ label: "Days to pay", integer: true, min: 0 }) },
  defaults: { dueDays: 30 },
  scope: SettingsScope.app,
})
```

- Values are stored under `settings.<key>` in `storage`: `localPreferences()` by default, or any `PreferencesStore` (see [Views and preferences](#10-views-and-preferences)). With `cookiePreferences()` a Next.js server reads the chosen values; with `servicePreferences(service)` they live on your server.
- A stored value is checked by its field: one that fails takes its default, so a renamed option never breaks the screen. `loaded` stays false, with the defaults (or the server's values), until `load` or `attach` has read the store.
- `set(patch)` shows the values before the store answers. If the store fails, the change rolls back and the snapshot keeps the `error`. It resolves to `true`, or to a refusal with the reason for a value its field rejects or a session that may not.
- `apply(input)` is `set` for values from outside TypeScript (a form, an agent), and `checkApply(input)` answers synchronously, without writing. `reset()` writes the defaults.
- `SettingsScope.user` (the default) is the person's own; `SettingsScope.app` writes ask the settings' `can` first, `can: ({ has }) => has(Permission.settingsUpdate)`; without it anyone may, and the server decides.
- The words are `label` and the fields' own; `translate(preferences, "es", { title, fields })` gives another language. `settingsItem(settings, { to: "/settings" })` makes its nav item.
- `NavSettings` draws the fields' controls, and `check: (values) => ({ … })` holds a rule over several. A save the server refuses with field errors (a 422) shows each at its field, and the sentence only for those the form doesn't show.

Settings kept as one backend record with a version take `version: "version"`, the record's version field. A write sends the version it read (`{ ...values, version }`) and takes the one the store answers, so `PreferencesStore.set` and `remotePreferences`' `set` may resolve with the saved record. A newer version on the server (a 409 with `current`, or a 412) fails the write as a `conflict` in the snapshot (`{ mine, current }`, with the newer `version` when the answer carried it): `reload()` reads the settings and their version again and drops it, and `saveAnyway()` sends `mine` again over the newer version. `NavSettings` shows `ConflictAlert` for it ("These settings were changed by someone else.").

```ts
export const storeSettings = defineSettings({
  id: "store",
  label: "Store",
  fields: { opening: time({ label: "Opens" }), closing: time({ label: "Closes" }) },
  defaults: { opening: "09:00", closing: "18:00" },
  scope: SettingsScope.app,
  version: "version",
  storage: remotePreferences({
    get: () => backend.get("/api/settings"),
    set: (_key, value) => backend.put("/api/settings", value),
  }),
})
```

In React, `useSettings(settings)` gives the snapshot with `allowed`, `set`, `reset`, `reload` and `saveAnyway`, and attaches while mounted:

```tsx
import { useSettings } from "@eskais/app-sdk/settings/react"

function DensityToggle() {
  const { values, set, allowed } = useSettings(preferences)
  return (
    <Switch
      checked={values.density === density.values.compact}
      disabled={allowed !== true}
      onCheckedChange={(compact) => void set({ density: compact ? Density.compact : Density.comfortable })}
    />
  )
}
```

With `cookiePreferences`, a Next.js layout reads the values with `readSettings` and hands them to `SettingsHydration`, so the first render, on the server and in the browser, already shows the chosen ones:

```tsx
import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const settings = await readSettings(preferences)
  return <SettingsHydration values={settings}>{children}</SettingsHydration>
}
```

A store other than cookies reads as the defaults on the server. The `nav-settings` block draws the screen from the schema with `ResourceForm`'s fields (`<NavSettings settings={preferences} fields={["density", "pageSize"]} layout="grid" />`); settings the session may not change show read-only, with the reason. Agents read the values and call `set`, which fails with the schema's or the permission's reason.

<!-- reference /settings settings -->

```ts
declare const SettingsScope: {
  readonly user: "user"
  readonly app: "app"
}
type SettingsScope = (typeof SettingsScope)[keyof typeof SettingsScope]

type SettingsOptions<Values> = {
  /** Stored under `settings.<id>`; worded by the catalog's `settings.<id>.fields`. */
  id: string
  /** Checks every write, and a stored value as it's read: a field that fails takes its default. */
  schema: StandardSchema<unknown, Values>
  defaults: Values
  /** The field functions `defineSettings` was given. */
  readonly inputFields?: Fields
  /** Default `localPreferences()`. `cookiePreferences()` lets a Next.js server render the chosen value. */
  storage?: PreferencesStore
  /** Default `SettingsScope.user`. An `app` scope's writes ask `can`. */
  scope?: SettingsScope
  /** Whether the person may change app-scoped settings: `({ has }) => has(Permission.settingsUpdate)`. Everyone without it. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** A change shows in the app's other tabs. Default true. */
  crossTab?: boolean
  /** Default the catalog's `settings.<id>.title`. */
  label?: Text
  channel?: TabChannel
  /**
   * The stored record's version field, for settings kept as one backend record: a write sends the version it read and
   * takes the one the store answers; a newer one on the server fails it as a `conflict`, which `reload` or
   * `saveAnyway` settles.
   */
  version?: string
}

/** A versioned write that found newer settings on the server. */
type SettingsConflict<Values> = {
  /** The values the write sent, which `saveAnyway` sends again. */
  mine: Values
  /** The server's settings, when the failure carried them. */
  current: Values | undefined
}

type SettingsSnapshot<Values> = {
  readonly values: Values
  /** Until then `values` are the defaults, or the server's. */
  readonly loaded: boolean
  readonly isPending: boolean
  /** The last write's failure; its change was rolled back. */
  readonly error: AppError | undefined
  /** With `version`, the one the next write sends. */
  readonly version: Version | undefined
  /** With `version`, a write over newer settings until `reload` or `saveAnyway`. */
  readonly conflict: SettingsConflict<Values> | undefined
}

type SettingsWriteOptions = {
  session?: Session | undefined
  notAllowed?: string
}

type Settings<Values> = {
  readonly id: string
  readonly options: SettingsOptions<Values>
  readonly scope: SettingsScope
  readonly storage: PreferencesStore
  getSnapshot(): SettingsSnapshot<Values>
  subscribe(listener: () => void): () => void
  /** A field the schema rejects keeps its default. */
  read(raw: unknown): Values
  /** The defaults unless `storage` is `cookiePreferences`. */
  fromCookies(cookies: CookieReader): Values
  load(): Promise<Values>
  check(options?: SettingsWriteOptions): Decision
  /**
   * Shows the values before the store answers; a failed write puts them back and keeps the error in the snapshot.
   * Refused, with the reason, for a value the schema rejects or a session that may not.
   */
  set(patch: Partial<Values>, options?: SettingsWriteOptions): Promise<Decision>
  /** `set` for values from outside TypeScript, which the schema checks. */
  apply(input: unknown, options?: SettingsWriteOptions): Promise<Decision>
  /** Whether `apply(input)` would be accepted, synchronously and without writing. */
  checkApply(input: unknown, options?: SettingsWriteOptions): Decision
  reset(options?: SettingsWriteOptions): Promise<Decision>
  /** Reads the server's settings and version again, dropping the conflict and the edit it held. */
  reload(): Promise<Values>
  /** Sends the conflict's values again over the newer version; refused without a conflict. */
  saveAnyway(options?: SettingsWriteOptions): Promise<Decision>
  /** Browser only. Returns the cleanup. Attached twice, it reads the store and opens the tab channel once. */
  attach(): () => void
}

type SettingsTitled = {
  readonly id: string
  readonly options: {
    readonly label?: Text | undefined
  }
}

/** Its label is `settingsTitle` in the `DataLayer`'s language. */
declare function settingsItem(
  settings: SettingsTitled,
  item: Partial<NavItem> & {
    to: string
  },
): NavItem

/** The values of settings, from their fields: each one always there, since it has a default. */
type SettingsValues<Fs> = {
  [K in keyof FieldsRow<Fs>]: FieldsRow<Fs>[K]
}

/** Settings from their fields: what each holds, its limits, its words and its control, said once. */
type SettingsDeclaration<Fs extends Fields> = Omit<SettingsOptions<SettingsValues<Fs>>, "schema" | "inputFields"> & {
  /** Field functions, in the order the screen shows them; each value is checked on a write and as it's read. */
  fields: Fs
  /** The rules that read several values; each answer shows beside the field it names. */
  check?: (values: SettingsValues<Fs>) =>
    | {
        readonly [K in keyof Fs]?: Text | undefined
      }
    | undefined
}

/** What `translate` words in another language: the settings' title and their fields' words. */
type SettingsWorded<Fs> = {
  readonly "~words": {
    readonly title: string
    readonly fields: FieldsWords<Fs>
  }
  readonly "~catalog": CatalogPlace
}

/**
 * The person's or the app's settings, from their fields:
 * `defineSettings({ id: "store", fields: { rows: number({ label: "Rows", min: 10 }) }, defaults: { rows: 25 } })`.
 */
declare function defineSettings<const Fs extends Fields>(
  options: SettingsDeclaration<Fs> & NeedsMatch<Fs>,
): Settings<SettingsValues<Fs>> & SettingsWorded<Fs>
```

<!-- /reference -->

<!-- reference /settings/react use-settings -->

```ts
type SettingsState<Values> = SettingsSnapshot<Values> & {
  /** Whether the session may change them; refused with the catalog's `notAllowed` otherwise. */
  decision: Decision
  set(patch: Partial<Values>): Promise<Decision>
  reset(): Promise<Decision>
  /** With `version`: reads the server's settings again and drops the conflict. */
  reload(): Promise<Values>
  /** With `version`: sends the conflict's values again over the newer version. */
  saveAnyway(): Promise<Decision>
}

/**
 * Writes show at once and roll back if the store fails; changes in other tabs show too. Under `SettingsHydration` the
 * server's values render first.
 */
declare function useSettings<Values>(settings: Settings<Values>): SettingsState<Values>
```

<!-- /reference -->

<!-- reference /settings/react settings-hydration -->

```ts
type SettingsHydrationProps = {
  /** The values a server component read, by settings key: `{ [appearance.key]: appearance.fromCookies(jar) }`. */
  values: Readonly<Record<string, unknown>>
  children: ReactNode
}

/** Hands the server's settings to `useSettings` below it, so the first render in the browser matches the server's. */
declare function SettingsHydration({ values, children }: SettingsHydrationProps): import("react").JSX.Element
```

<!-- /reference -->

<!-- reference /settings/react use-appearance -->

```ts
/**
 * The look in effect, previews included, without a `DataLayer`. Under `SettingsHydration` the server's values render
 * first, so the first render in the browser matches the server's `<html>`.
 */
declare function useAppearance<Theme extends string, Palette extends string>(
  appearance: AppearanceSettings<Theme, Palette>,
): AppearanceValues<Theme, Palette>
```

<!-- /reference -->

On a page the server doesn't render with `attributes()` (static, client-only or cached), `appearance.script()` is an inline script for `<head>` that puts the stored look on `<html>` before the first paint. It reads the levels kept in `localPreferences`, `sessionPreferences` or `cookiePreferences`; a level kept elsewhere (`remotePreferences`) shows the defaults until `attach`. The script is the same for every visitor, so a CSP allows it by `await appearance.scriptHash()` in `script-src`, or by the request's nonce:

```tsx
import { AppearanceScript } from "@eskais/app-sdk/settings/react"

export function Head({ nonce }: { nonce?: string }) {
  return (
    <head>
      <AppearanceScript appearance={appearance} nonce={nonce} />
    </head>
  )
}
```

In development, `attach` warns once about an offered theme or palette that no stylesheet on the page styles: pass `themes` and `palettes` with the ones the app installs (`themes: ["default", "glass"]`).

`@eskais/app-sdk/appearance` is the same `defineAppearance` without the package's catalog and error policy in the first bytes (about 7 KB gzip instead of 18). They load the first time a text is asked for, a refused value's reason or a failed write's error; a refusal worded before they arrive is in English.

```ts
import { defineAppearance } from "@eskais/app-sdk/appearance"
import { cookiePreferences } from "@eskais/app-sdk/settings"

export const appearance = defineAppearance({ storage: cookiePreferences(), themes: ["default", "glass"] })
```

<!-- reference /settings/react appearance-script -->

```ts
type AppearanceScriptProps = {
  /** A `defineAppearance(…)`. */
  appearance: {
    script(): string
  }
  /** The request's CSP nonce, for a `script-src` that allows inline scripts by nonce rather than by hash. */
  nonce?: string
}

/**
 * The look's inline script, for `<head>`: it puts the stored look on `<html>` before the first paint, on a page the
 * server doesn't render with `attributes()` (a static or client-only page). A server component as well as a client one.
 */
declare function AppearanceScript({ appearance, nonce }: AppearanceScriptProps): import("react").JSX.Element
```

<!-- /reference -->

<!-- reference /appearance appearance/light.d.ts -->

```ts
/** `system` follows the browser's `prefers-color-scheme`. */
declare const AppearanceColorScheme: {
  readonly system: "system"
  readonly light: "light"
  readonly dark: "dark"
}
type AppearanceColorScheme = (typeof AppearanceColorScheme)[keyof typeof AppearanceColorScheme]

/** Eskais UI's themes, the `data-theme` on `<html>`; `default` leaves it off. */
declare const AppearanceTheme: {
  readonly default: "default"
  readonly compact: "compact"
  readonly glass: "glass"
  readonly liquid: "liquid"
}
type AppearanceTheme = (typeof AppearanceTheme)[keyof typeof AppearanceTheme]

/** Eskais UI's palettes, the `data-palette` on `<html>`; `default` leaves it off and keeps your own seeds. */
declare const AppearancePalette: {
  readonly default: "default"
  readonly neutral: "neutral"
  readonly blue: "blue"
  readonly violet: "violet"
  readonly green: "green"
  readonly orange: "orange"
}
type AppearancePalette = (typeof AppearancePalette)[keyof typeof AppearancePalette]

/** The `data-density` on `<html>`; `default` leaves it off. */
declare const AppearanceDensity: {
  readonly default: "default"
  readonly compact: "compact"
}
type AppearanceDensity = (typeof AppearanceDensity)[keyof typeof AppearanceDensity]

type AppearanceValues<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  colorScheme: AppearanceColorScheme
  theme: Theme
  palette: Palette
  density: AppearanceDensity
  radius: AppearanceRadius
}

/** A person's appearance: each field a value, or `AppearanceChoice.inherit` to follow the organisation's. */
type AppearanceChoices<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  [Field in keyof AppearanceValues<Theme, Palette>]: AppearanceValues<Theme, Palette>[Field] | AppearanceChoice
}

type AppearanceOrganizationOptions = {
  /** Where the organisation's look is kept: the backend's, through `remotePreferences` or `servicePreferences`. */
  storage: PreferencesStore
  /** Default `<id>-organization`. */
  id?: string
  /** The stored record's version field, as `defineSettings`'s `version`. */
  version?: string
  label?: Text
  /** Who may change it: `({ has }) => has(Permission.appearanceUpdate)`. Everyone without it; the server decides. */
  can?: ((context: CanContext) => CanAnswer) | undefined
}

type AppearanceOptions<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  /** Default `appearance`: stored under `settings.<id>`. */
  id?: string
  /** What a field shows until someone chooses: `system`, the first theme and palette, the default density and radius. */
  defaults?: Partial<AppearanceValues<NoInfer<Theme>, NoInfer<Palette>>>
  /** The `data-theme` values the app ships. Default every Eskais UI theme. */
  themes?: readonly Theme[]
  /** The `data-palette` values the app ships. Default every Eskais UI palette. */
  palettes?: readonly Palette[]
  /** Where the person's choice is kept. Default `localPreferences()`; `cookiePreferences()` lets a server render it. */
  storage?: PreferencesStore
  /**
   * Without `organization`: `SettingsScope.app` makes the one look the organisation's, which only a person its `can`
   * allows changes. Default `SettingsScope.user`.
   */
  scope?: SettingsScope
  /** With `SettingsScope.app`, who may change the look: `({ has }) => has(Permission.appearanceUpdate)`. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** An organisation's look under the person's: it sets the defaults, and each field a person leaves to it follows it. */
  organization?: AppearanceOrganizationOptions
  /** The person's stored record's version field, as `defineSettings`'s `version`. */
  version?: string
  label?: Text
  /** A change shows in the app's other tabs. Default true. */
  crossTab?: boolean
  channel?: TabChannel
}

/**
 * What `attach` keeps in step with the look: the registry's `createAppearance(…)`, or anything with a `set` per
 * field.
 */
type AppearanceTarget = {
  readonly [Field in AppearanceField]: {
    set(value: string): unknown
  }
}

/** The attributes `<html>` carries for a look, as React props: spread them on the server-rendered `<html>`. */
type AppearanceAttributes = {
  className?: string
  "data-color-scheme": AppearanceColorScheme
  "data-theme"?: string
  "data-palette"?: string
  "data-density"?: string
  "data-radius"?: string
}

type AppearanceLevels = {
  /** The person's choice, as stored or read from cookies. */
  user?: unknown
  /** The organisation's look, as stored or read from cookies. */
  organization?: unknown
}

type AppearanceChoiceLists<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  readonly [Field in keyof AppearanceValues<Theme, Palette>]: readonly AppearanceValues<Theme, Palette>[Field][]
}

type AppearanceSettings<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  readonly id: string
  readonly options: AppearanceOptions<Theme, Palette>
  /** The person's choice; undefined when the look is the organisation's alone (`scope: SettingsScope.app`). */
  readonly user: Settings<AppearanceChoices<Theme, Palette>> | undefined
  /** The organisation's look, app-scoped: changing it asks its `can`. */
  readonly organization: Settings<AppearanceValues<Theme, Palette>> | undefined
  readonly defaults: AppearanceValues<Theme, Palette>
  /** Every value each field takes. */
  readonly choices: AppearanceChoiceLists<Theme, Palette>
  /** The look in effect: the person's choice over the organisation's over the defaults, previews included. */
  getSnapshot(this: void): AppearanceValues<Theme, Palette>
  subscribe(this: void, listener: () => void): () => void
  /** The look the given levels make; a field missing or not one of its choices falls through to the next level. */
  resolve(levels?: AppearanceLevels): AppearanceValues<Theme, Palette>
  /** The look in effect from the request's cookies: the defaults for a level stored elsewhere. */
  fromCookies(cookies: CookieReader): AppearanceValues<Theme, Palette>
  /** What `<html>` carries for `values`, the look in effect by default. */
  attributes(values?: AppearanceValues<Theme, Palette>): AppearanceAttributes
  /**
   * Shows unsaved values of one level (`SettingsScope.user` or `SettingsScope.app`) in the look until they're saved
   * or `undefined` drops them.
   */
  preview(scope: SettingsScope, values: Readonly<Partial<Record<AppearanceField, string>>> | undefined): void
  /**
   * Reads the stores and follows other tabs; with a `target`, keeps it set to the look in effect. Browser only. In
   * development it warns about an offered theme or palette the page has no CSS for.
   */
  attach(options?: { target?: AppearanceTarget }): () => void
  /**
   * An inline script for `<head>` that puts the stored look on `<html>` before the first paint, as `attach` will: it
   * reads each level kept in `localPreferences`, `sessionPreferences` or `cookiePreferences`, and a level kept
   * elsewhere shows the defaults until `attach`. The same for every visitor, so a CSP can allow it by `scriptHash()`.
   */
  script(): string
  /** The script's CSP source, `'sha256-…'`, for a `script-src` that allows it without a nonce. */
  scriptHash(): Promise<string>
}

/**
 * An app's look as App SDK settings: colour scheme, theme, palette, density and radius, checked against the app's lists
 * and kept in its storage; with `organization`, the organisation's look is the default a person's `inherit` follows.
 * The package's catalog loads the first time a text is asked for; a refusal worded before it arrives is in English.
 */
declare function defineAppearance<
  const Theme extends string = AppearanceTheme,
  const Palette extends string = AppearancePalette,
>(options?: AppearanceOptions<Theme, Palette>): AppearanceSettings<Theme, Palette>
```

<!-- /reference -->

### 14.2 `useIdleTimeout`

`useIdleTimeout(options)` runs a `createIdleTimeout` (see [Ending the session and the idle timeout](#52-ending-the-session-and-the-idle-timeout)) while the component is mounted, or uses a `createIdleTimeout` of yours as given. It returns the snapshot (`status`, `deadline`, `holds`) with `secondsLeft`, `stay`, `end` and `hold`.

```tsx
import { IdleStatus } from "@eskais/app-sdk/auth"
import { useIdleHold, useIdleTimeout } from "@eskais/app-sdk/auth/react"

function IdleBanner() {
  const idle = useIdleTimeout({ after: 15 * 60_000, warnFor: 60_000, onIdle: () => authClient.signOut() })
  if (idle.status !== IdleStatus.warning) return null
  return <Button onClick={() => idle.stay()}>Stay signed in ({idle.secondsLeft})</Button>
}

function InvoiceUpload({ uploading }: { uploading: boolean }) {
  useIdleHold("invoice-upload", uploading)
  return null
}
```

- `secondsLeft` is 0 outside the warning. While the warning shows it counts down in whole seconds on the shared clock (`subscribeNow`, the one `useNow` uses), so it never starts a timer of its own; the rest of the time one timer waits for the next phase.
- The server render and hydration see `IdleStatus.active`.
- The `nav-idle-timeout` block draws the warning: `<NavIdleTimeout after={15 * 60_000} warnFor={60_000} onIdle={signOut} />`, or `timeout={createIdleTimeout(…)}`. It shows the countdown ("You'll be signed out in 0:42"), "Stay signed in" and "Sign out" in the catalog's `session.*` words, and Sign out carries `data-agent-confirm`.

<!-- reference /auth/react use-idle-timeout -->

```ts
type IdleTimeoutState = IdleSnapshot & {
  /** Whole seconds left of the warning; 0 outside it. */
  secondsLeft: number
  stay(): Decision
  end(reason?: SessionEndReason): Promise<void>
  hold(name: string): () => void
  timeout: IdleTimeout
}

/**
 * Ticks once a second, on the shared clock, only while the warning shows. Takes the options, or a `createIdleTimeout`
 * result, which it uses as given.
 */
declare function useIdleTimeout(given: IdleTimeoutOptions | IdleTimeout): IdleTimeoutState

type UseIdleHoldOptions = {
  /** Default true. */
  enabled?: boolean
  /** Default the app's shared holds. */
  holds?: SessionHolds
}

/** Holds the session under `name` while enabled and mounted; every idle timeout waits for it. */
declare function useIdleHold(name: string, { enabled, holds }?: UseIdleHoldOptions): void
```

<!-- /reference -->

### 14.3 Dialogs

`useDialogs()` gives promise-based `confirm`, `alert` and `prompt` in the `DataLayer`'s language, for code that needs an answer before it goes on:

```tsx
import { useDialogs } from "@eskais/app-sdk/react"

function VoidInvoiceButton({ invoice }: { invoice: Invoice }) {
  const dialogs = useDialogs()
  const voidInvoice = async () => {
    const confirmed = await dialogs.confirm({
      title: "Void this invoice?",
      description: words.voidDescription({ number: invoice.number }),
      tone: "destructive",
    })
    if (!confirmed) return
    const reason = await dialogs.prompt({ title: "Why?", required: true })
    if (reason !== null) await api.voidInvoice(invoice.id, reason)
  }
  return <Button onClick={() => void voidInvoice()}>Void</Button>
}
```

- `confirm` resolves `true`, or `false` on Cancel and Escape; `prompt` resolves the text, or `null` when dismissed; `alert` resolves once dismissed.
- One dialog shows at a time; a request made while one is open waits its turn, in order. A dialog answered twice keeps its first answer, and `clear()` dismisses every one.
- Each text is a `Text`, worded in the `DataLayer`'s language. The confirm button defaults to the catalog's `confirm` (`ok` for an alert).
- A `destructive` confirm is red and its button carries `data-agent-confirm`, so an agent shows a person `agentConfirm` (its description, or its title, by default) before pressing it.
- The `nav-dialogs` block's `NavDialogs` draws them with alert dialog parts, and `NavShell` renders it. Only the first host attached under the `DataLayer` draws.
- A host of your own calls `useDialogHost()` from `@eskais/app-sdk/react`: it draws `current` while there is one and answers it with `settle(current.id, answer)`, `true`/`false` for a confirm, the text or `null` for a prompt.
- In development, an action that confirms mounted under a `DataLayer` with no host fails its render and says to render `<NavDialogs />` under it; in production its press refuses and never runs unconfirmed. Likewise an error notice with no `ToastStack`, `FeedbackRegion` or `notify` to show it logs a `console.error` in development; the run's result still carries the failure.

<!-- reference . dialogs -->

```ts
declare const DialogKind: {
  readonly confirm: "confirm"
  readonly alert: "alert"
  readonly prompt: "prompt"
  readonly action: "action"
}
type DialogKind = (typeof DialogKind)[keyof typeof DialogKind]

/** Each text may be a message (`msg("orders.approveTitle")`), worded in the `DataLayer`'s locale. */
type DialogTexts = {
  title: Text
  description?: Text
  /** Default the catalog's `confirm`, or `ok` for an alert. */
  confirmLabel?: Text
}

type ConfirmRequest = DialogTexts & {
  /** `destructive`: red, and the confirm button carries `data-agent-confirm`, so an agent asks a person first. */
  tone?: ToneName
  /**
   * The sentence an agent shows its person before confirming: a destructive one's description, or its title, by default;
   * given, any confirm's button carries it.
   */
  agentConfirm?: Text
  cancelLabel?: Text
  /** Kept out of agents' view: the confirmation of an action they may not run (`AgentPolicy.never`). */
  agentHidden?: boolean
}

type AlertRequest = DialogTexts

type PromptRequest = DialogTexts & {
  /** Default the title. */
  label?: Text
  defaultValue?: string
  placeholder?: Text
  /** Confirming needs some text. Default false. */
  required?: boolean
  cancelLabel?: Text
}

/** An action's form, opened by a `success` or `error` that runs it: what it runs on, and its input over the defaults. */
type ActionDialogRequest = {
  action: AnyAction
  on?: ActionOn<unknown>
  input?: unknown
}

type DialogEntry =
  | {
      id: number
      kind: typeof DialogKind.confirm
      request: ConfirmRequest
    }
  | {
      id: number
      kind: typeof DialogKind.alert
      request: AlertRequest
    }
  | {
      id: number
      kind: typeof DialogKind.prompt
      request: PromptRequest
    }
  | {
      id: number
      kind: typeof DialogKind.action
      request: ActionDialogRequest
    }

/** What a dialog resolves with: `confirm` true or false, `prompt` the text or `null`, `alert` and `action` nothing. */
type DialogAnswer = boolean | string | null | undefined

type DialogsSnapshot = {
  /** One at a time; the others wait in order. */
  current: DialogEntry | undefined
  waiting: number
  /** The first host attached. */
  host: object | undefined
}

type Dialogs = {
  confirm(request: ConfirmRequest): Promise<boolean>
  alert(request: AlertRequest): Promise<void>
  prompt(request: PromptRequest): Promise<string | null>
  /** Opens an action's form, which runs it through its own checks and confirmation; resolves once it closes. */
  action(request: ActionDialogRequest): Promise<void>
}

type DialogQueue = Dialogs & {
  getSnapshot(): DialogsSnapshot
  subscribe(listener: () => void): () => void
  /** A dialog answered twice keeps its first answer. */
  settle(id: number, answer: DialogAnswer): void
  /** Only the first host attached draws. Returns detach. */
  attach(host: object): () => void
  /** Answers every dialog as dismissed: `false`, `null` or nothing. */
  clear(): void
}
```

<!-- /reference -->

<!-- reference /react use-dialogs -->

```ts
/**
 * `confirm` resolves false on Cancel and Escape, `prompt` resolves `null` when dismissed, and `alert` once dismissed.
 * One shows at a time; the rest wait in order.
 */
declare function useDialogs(): Dialogs

type DialogHost = {
  /** The dialog to draw, when this host is the one that draws (the first attached under the `DataLayer`). */
  current: DialogEntry | undefined
  settle: (id: number, answer: DialogAnswer) => void
}

/** Attaches while mounted; only the first host attached under the `DataLayer` draws. */
declare function useDialogHost(): DialogHost
```

<!-- /reference -->

### 14.4 Notifications

`defineNotifications` is an in-app inbox: a read-only resource of notifications, the acts that change them, their wording from the catalog, where each leads and which kinds show a toast. It works over any backend that keeps the contract below.

```ts
import { defineNotificationPreferences, defineNotifications, restNotifications } from "@eskais/app-sdk/live"

export const NotificationKind = { invoicePaid: "invoicePaid", mention: "mention", digest: "digest" } as const

const kinds = {
  [NotificationKind.invoicePaid]: { tone: "success", actions: [sendReceipt] },
  [NotificationKind.mention]: { link: (n) => `/threads/${String(n.values?.thread)}` },
  [NotificationKind.digest]: { toast: false },
}

export const notificationPreferences = defineNotificationPreferences({
  id: "notifications",
  kinds,
  channels: ["email"],
  storage: cookiePreferences({ prefix: "backoffice" }),
})

export const notifications = defineNotifications({
  id: "inbox",
  kinds,
  backend: restNotifications("/api/notifications"),
  nav,
  preferences: notificationPreferences,
})
```

- A notification is `{ id, kind, at, seenAt?, readAt?, archivedAt?, snoozedUntil?, values?, title?, body?, link?, actor?, actions? }`, times as ISO text. A kind's `icon` is an element (`<ReceiptIcon />`) and its `tone` one of the `Tone`s. `link` is `{ resource, id, tab? }` (a record the nav knows) or `{ to }`; a kind's `link(n)` wins over it.
- Its wording is the catalog's `notifications.<id>.kinds.<kind>.{label,title,body}` with the notification's `values` and `{actor}`; without one, the server's `title` and `body`, then the kind's id. `notifications.in(locale)` words another language.
- Seen and read are apart: the bell's badge counts the unseen, opening the popover marks them seen (`markSeen({ until })`), and each stays unread until it's opened or marked read. `badge({ count })` gives a nav item's `NavCount`, the unread inbox by default.
- `actions` has `markSeen`, `markRead`, `markUnread`, `markAllRead` (sends `until`, so one arriving meanwhile stays unread), `archive`, `unarchive` and `snooze` (`{ until }`; the block offers presets such as tomorrow). Each is a `defineAction` with an `optimistic` change and no `can`: anyone may act on their own notifications.
- A kind's `actions` are `defineAction`s of the linked resource: the bell runs them on the linked record with their checks, confirms and agent exposure, then marks the notification read (`readOnAction: false` keeps it unread).
- `pathOf(n)`, `checkOpen(n, { session })` (the nav's `checkPath`, with the reason) and `open(n, { router })`, which marks it read and navigates, or throws `ActionRefusedError` with the reason.
- `checkMute(kind)` and `mute(kind)` add a kind to the muted ones, refused without `preferences`. `isMuted(kind)` and `shouldToast(n)` read `preferences`: `defineNotificationPreferences` is a `defineSettings` with `toasts`, `muted` and one list of kinds per channel, so `NavSettings` draws it as a switch and checkbox groups.
- `attach()` opens the tab channel (`app-sdk-notifications:<id>`): seen, read and archived reach the app's other tabs, and a toast shows once, in the visible tab.

Delivery is polling, through the resource's `RefreshPolicy` (every 60 seconds, polite, and on focus; `refresh` changes it), or pushed through `backend.live`. `restNotifications` opens `<base>/stream` with `eventSourceLive`, and polls while it reconnects.

`eventSourceLive({ url, events })` is a `defineLive` source over server-sent events for any resource: each named event's JSON data read into live events, ready once the stream opens, and a dropped stream subscribed again with `defineLive`'s backoff.

In React, `useNotifications(notifications, { enabled, filter, size, onArrive })` gives the feed, `unseen` and `unread`, the live status and every act, each shown at once and put back if it fails. `onArrive` gets the ones that arrived since the last read, unseen and not muted, once across the app's tabs.

```tsx
const inbox = useNotifications(notifications, {
  onArrive: (arrived) => arrived.forEach((n) => toast.add({ title: notifications.title(n) })),
})
```

The REST contract (`restNotifications`; `springNotifications` reads the list as Spring Data's `Page<T>` and errors as `ProblemDetail`). The server scopes every call to the signed-in user and leaves out the kinds they muted:

| Request                                                                   | Answer                                                                            |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET <base>?archived=false&read=false&unseen=true&kind=a&cursor=&size=20` | `{ "items": [Notification], "nextCursor": "…" \| null }`, newest first            |
| `GET <base>/<id>`                                                         | `Notification`                                                                    |
| `GET <base>/count`                                                        | `{ "unseen": 3, "unread": 7 }`, over the inbox                                    |
| `POST <base>/seen` `{ "until": "2026-12-10T09:00:00Z" }`                  | 204                                                                               |
| `POST <base>/read` `{ "ids": ["n1"] }` or `{ "until": "…" }`              | 204                                                                               |
| `POST <base>/unread`, `/archive`, `/unarchive` `{ "ids": ["n1"] }`        | 204                                                                               |
| `POST <base>/snooze` `{ "ids": ["n1"], "until": "…" }`                    | 204                                                                               |
| `GET <base>/stream`                                                       | `text/event-stream`: `notification` (the new one), `changed` (`{ "ids": [...] }`) |

In Next.js, `notificationsHandler({ store, session })` serves that contract from `app/api/notifications/[[...path]]/route.ts`, and `eventStream(open, { signal })` answers any route with server-sent events, with a heartbeat and the headers that keep proxies from buffering. `backendProxy` passes an upstream event stream through unbuffered.

```ts
export const { GET, POST } = notificationsHandler({ store: notificationStore, session: getSession })
```

<!-- reference /live notifications -->

```ts
type MemoryNotificationsOptions<Kind extends string> = {
  rows?: readonly Notification<Kind>[] | undefined
  /** Each call waits this long, in ms. Default 0. */
  latency?: number | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
  /** The acts it has besides `markRead`, to stand in for a backend that lacks some: every one by default. */
  supports?: readonly NotificationAct[] | undefined
}

type MemoryNotifications<Kind extends string = string> = NotificationsBackend<Kind> & {
  /** Adds one, newest first, and pushes it to every live subscriber and stream. */
  push(notification: Notification<Kind>): void
  rows(): readonly Notification<Kind>[]
  /** What `notificationsHandler` streams: each change as a server-sent event. Returns the stop. */
  stream(send: (event: NotificationStreamEvent) => void, context: CallContext): () => void
}

/**
 * A notifications backend in memory, for demos, tests and a prototype before the API exists: filters, cursor pages,
 * counts, every act (or those `supports` lists), and live pushes of what `push` adds and the acts change.
 */
declare function memoryNotifications<Kind extends string = string>(
  options?: MemoryNotificationsOptions<Kind>,
): MemoryNotifications<Kind>

/** The acts on notifications, each a `defineAction` whose id is `<notifications id>.<act>`. */
declare const NotificationAct: {
  readonly markSeen: "markSeen"
  readonly markRead: "markRead"
  readonly markUnread: "markUnread"
  readonly markAllRead: "markAllRead"
  readonly archive: "archive"
  readonly unarchive: "unarchive"
  readonly snooze: "snooze"
  readonly remove: "remove"
  readonly removeAll: "removeAll"
}
type NotificationAct = (typeof NotificationAct)[keyof typeof NotificationAct]

type NotificationActions<Kind extends string> = {
  readonly markSeen: Action<Row<Kind>, NotificationUntil, void>
  readonly markRead: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly markUnread: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly markAllRead: Action<Row<Kind>, NotificationUntil, void>
  readonly archive: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly unarchive: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly snooze: Action<Row<Kind>, NotificationUntil, BulkResult<Row<Kind>>>
  readonly remove: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly removeAll: Action<Row<Kind>, NotificationRemoveAll, void>
}

/** Toasts on or off, the kinds muted everywhere, and per channel (`email`, `push`) the kinds it delivers. */
type NotificationPreferenceValues<Kind extends string = string, Channel extends string = never> = {
  toasts: boolean
  muted: Kind[]
} & {
  [C in Channel]: Kind[]
}

type NotificationPreferencesOptions<Kind extends string, Channel extends string = never> = {
  /** Stored under `settings.<id>`, worded by the catalog's `settings.<id>`, like any `defineSettings`. */
  id: string
  /** The kinds, as a list or the `kinds` object of `defineNotifications`. */
  kinds:
    | readonly Kind[]
    | {
        readonly [K in Kind]: unknown
      }
  /** Where else notifications go besides the app; each lists the kinds it delivers, all of them by default. */
  channels?: readonly Channel[] | undefined
  /** Default `localPreferences()`; the backend's store when its server honours the mutes. */
  storage?: PreferencesStore | undefined
  label?: Text | undefined
}

type NotificationPreferences<Kind extends string = string, Channel extends string = never> = Settings<
  NotificationPreferenceValues<Kind, Channel>
>

/**
 * A `defineSettings` of a person's notification preferences, so `NavSettings` shows it and `useSettings` reads it:
 * `toasts`, the `muted` kinds and one list of kinds per channel. `defineNotifications({ preferences })` hides the
 * toasts of muted kinds; the backend reads the same values to stop sending them.
 */
declare function defineNotificationPreferences<Kind extends string, Channel extends string = never>(
  options: NotificationPreferencesOptions<Kind, Channel>,
): NotificationPreferences<Kind, Channel>

/** Where a notification leads: a record of a resource (by its key), or a path. */
type NotificationLink =
  | {
      resource: string
      id: string | number
      tab?: string | undefined
    }
  | {
      to: string
    }

/**
 * One notification as the server sends it, in JSON: times are ISO 8601 text. `seenAt` is set once the bell showed it,
 * `readAt` once it was opened or marked read.
 */
type Notification<Kind extends string = string> = {
  id: string
  kind: Kind
  at: string
  seenAt?: string | null | undefined
  readAt?: string | null | undefined
  archivedAt?: string | null | undefined
  /** Out of the inbox until then. */
  snoozedUntil?: string | null | undefined
  /** What the catalog's title and body put in: `{ order }`, `{ count }`; `actor` is added from `actor.name`. */
  values?: Readonly<Record<string, unknown>> | undefined
  /** Shown when the catalog has no title for its kind. */
  title?: string | undefined
  body?: string | undefined
  link?: NotificationLink | undefined
  actor?:
    | {
        id: string
        name?: string | undefined
      }
    | undefined
  /** The ids of its kind's actions that still apply: an approval already decided lists none. All of them when absent. */
  actions?: readonly string[] | undefined
}

/** `archived` false (the default) is the inbox; snoozed ones stay out of it until their time. */
type NotificationFilter<Kind extends string = string> = {
  archived?: boolean | undefined
  read?: boolean | undefined
  unseen?: boolean | undefined
  kind?: readonly Kind[] | undefined
}

type NotificationCounts = {
  unseen: number
  unread: number
}

/** A kind's own link: a path, or a record of a resource. */
type NotificationTarget =
  | string
  | {
      resource: AnyResource
      id: unknown
      tab?: string | undefined
    }

type NotificationKind<Kind extends string = string> = {
  tone?: ToneName | undefined
  icon?: RegisteredIcon
  /** Whether one arriving shows a toast. Default true. */
  toast?: boolean | undefined
  /** Over the notification's own `link`. */
  link?: ((notification: Notification<Kind>) => NotificationTarget | undefined) | undefined
  /**
   * `defineAction`s on the linked record (approve, reject) that run from the bell and the page with their own checks,
   * confirmation and agent tools. The notification's `actions` narrows them by id.
   */
  actions?: readonly AnyAction[] | undefined
}

type NotificationKinds<Kind extends string> = {
  readonly [K in Kind]: NotificationKind<Kind>
}

/** The ids a notification act changes, or everything up to `until` (the newest one shown). */
type NotificationIds = {
  ids: readonly string[]
}

type NotificationUntil = {
  until: string
}

/** Every one in a box up to `until`: the inbox (snoozed ones stay) by default, the archived ones with `archived`. */
type NotificationRemoveAll = NotificationUntil & {
  archived?: boolean | undefined
}

/**
 * What a notifications backend does. `restNotifications` and `springNotifications` write one for an HTTP API, and
 * `memoryNotifications` one in memory. The server scopes every call to the signed-in user and honours their mutes.
 */
type NotificationsBackend<Kind extends string = string> = NotificationActs<Kind> & {
  /** Pushes new notifications and changes from other devices; without it the bell polls. */
  live?: LiveOptions<Notification<Kind>, string> | undefined
}

/**
 * The reads and acts a backend and a server store share. Only `markRead` is required: the bell and the page leave out
 * what a backend lacks, and its act refuses with why. Without `markSeen` nothing is ever seen, so the badge and
 * `unseen` count the unread ones.
 */
type NotificationActs<Kind extends string = string> = {
  service: ReadService<Notification<Kind>, string, NotificationFilter<Kind>> & {
    list: ResourceService<Notification<Kind>, string, NotificationFilter<Kind>>["list"]
    get: ResourceService<Notification<Kind>, string, NotificationFilter<Kind>>["get"]
  }
  /** Both counts in one call; two `service.count` calls by default. */
  counts?: ((context: CallContext) => Promise<NotificationCounts>) | undefined
  markRead(input: NotificationIds | NotificationUntil, context: CallContext): Promise<void>
  markSeen?: ((input: NotificationUntil, context: CallContext) => Promise<void>) | undefined
  markUnread?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  archive?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  unarchive?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  snooze?: ((input: NotificationIds & NotificationUntil, context: CallContext) => Promise<void>) | undefined
  /** Deletes them for good. */
  remove?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  removeAll?: ((input: NotificationRemoveAll, context: CallContext) => Promise<void>) | undefined
}

/** What `checkOpen` asks with: the nav whose `checkPath` decides, over the definition's own. */
type NotificationCheckContext = CheckContext & {
  nav?: Nav | undefined
}

/** What `open` goes with: it checks, marks it read, then navigates with `router`. */
type NotificationOpenOptions = RunOptions &
  NotificationCheckContext & {
    router?: RouterAdapter | undefined
  }

/** What the definition's own `open` gets in place of the navigation: the router, the nav and where it leads. */
type NotificationOpenContext = {
  router: RouterAdapter | undefined
  nav: Nav | undefined
  /** `pathOf(notification)`, already checked against the nav. */
  path: string
}

/** What one tab tells the others: something changed (read, seen, archived), which ones it delivered, or a bid. */
type NotificationSync = {
  type: NotificationSyncType
  ids?: readonly string[] | undefined
  /** A hidden tab's bid to deliver `ids`: the lowest delivers. */
  token?: string | undefined
}

/** Where a batch arrived: a hidden tab, or a visible one behind another window, calls for a system notification. */
type NotificationArrival = {
  hidden: boolean
  focused: boolean
}

/** One server-sent event of a notification stream: its `event:` name and its JSON `data`. */
type NotificationStreamEvent = {
  event: NotificationEvent
  data: unknown
}

/**
 * What `notificationsHandler` serves on the server: the backend's acts, with the request's session in each context,
 * and `stream` for `GET <base>/stream`. A route whose act the store lacks answers 404.
 */
type NotificationStore<Kind extends string = string> = NotificationActs<Kind> & {
  /** Sends each change for the context's session; returns the stop. Without it the stream only beats. */
  stream?: ((send: (event: NotificationStreamEvent) => void, context: CallContext) => () => void) | undefined
}

/** What it reads and writes of `defineNotificationPreferences`: any `Settings` with `toasts` and `muted`. */
type NotificationMutes = {
  getSnapshot(): {
    readonly values: {
      readonly toasts: boolean
      readonly muted: readonly string[]
    }
  }
  apply(input: unknown): Promise<Decision>
}

type NotificationsOptions<Kind extends string> = {
  /** Names the resource, the actions (`<id>.markRead`) and the catalog's `notifications.<id>`. */
  id: string
  kinds: NotificationKinds<Kind>
  backend: NotificationsBackend<Kind>
  /** The resources a notification's `link: { resource }` names by key; the nav's by default. */
  resources?: readonly AnyResource[] | (() => readonly AnyResource[]) | undefined
  /** Whose `checkPath` decides whether a link opens; a function when the two modules import each other. */
  nav?: Nav | (() => Nav) | undefined
  /** Polls every 60 s while the page is visible, and when the window gets focus, unless `backend.live` pushes. */
  refresh?: RefreshPolicy | undefined
  /** Muted kinds and toasts off show no toast. */
  preferences?: NotificationMutes | undefined
  /** A kind's action that ran marks its notification read. Default true. */
  readOnAction?: boolean | undefined
  /** Reads, archives and toasts shown reach the app's other tabs. Default true. */
  crossTab?: boolean | undefined
  channel?: TabChannel | undefined
  /** Default the catalog's `notifications.<id>.title`, else `notificationsScreen.title`. */
  label?: Text | undefined
  /**
   * Goes to an opened notification in place of `router.navigate(path)`: to reveal a record with filters first. It runs
   * after the check and the read; a rejection fails `open` like a failed act.
   */
  open?: ((notification: Notification<Kind>, context: NotificationOpenContext) => void | Promise<void>) | undefined
}

type Notifications<Kind extends string = string> = {
  readonly id: string
  readonly options: NotificationsOptions<Kind>
  /** A read-only resource: tables, feeds, counts and agents read notifications through it. */
  readonly resource: Resource<Row<Kind>, string, NotificationFilter<Kind>>
  /** `backend.live` as a `defineLive` of the resource. */
  readonly live: Live<Row<Kind>, string, NotificationFilter<Kind>> | undefined
  readonly kinds: readonly Kind[]
  readonly actions: NotificationActions<Kind>
  /** Whether the backend has the act: `markRead` and `markAllRead` always. */
  supports(act: NotificationAct): boolean
  /** Refuses an act the backend lacks, with why. */
  checkAct(act: NotificationAct): Decision
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Notifications<Kind>
  readonly label: string
  /** The catalog's `notifications.<id>.kinds.<kind>.label`, else the kind. */
  kindLabel(kind: Kind): string
  /** The catalog's `….kinds.<kind>.title` with its `values` and `actor`, else the server's `title`, else the kind's label. */
  title(notification: Row<Kind>): string
  /** The catalog's `….kinds.<kind>.body`, else the server's `body`. */
  body(notification: Row<Kind>): string | undefined
  kindOf(notification: Row<Kind>): NotificationKind<Kind> | undefined
  tone(notification: Row<Kind>): ToneName | undefined
  icon(notification: Row<Kind>): unknown
  /** Its kind's actions that still apply: those its `actions` lists, or all of them. */
  actionsFor(notification: Row<Kind>): readonly AnyAction[]
  /** The linked record (the target an action runs on), when the link names a resource this definition knows. */
  targetOf(notification: Row<Kind>):
    | {
        resource: AnyResource
        id: unknown
      }
    | undefined
  /** Where it leads: the kind's `link`, else its own. */
  pathOf(notification: Row<Kind>): string | undefined
  /** Refuses one with no link, and one the nav's `checkPath` (or the record's `get`) refuses for the session. */
  checkOpen(notification: Row<Kind>, context?: NotificationCheckContext): Decision
  /**
   * Marks it read and goes to its path (through the definition's `open` when it has one); rejects a refusal of
   * `checkOpen`. Resolves with the path.
   */
  open(notification: Row<Kind>, options?: NotificationOpenOptions): Promise<string>
  isMuted(kind: string): boolean
  /** Refuses without `preferences`, and a kind it doesn't define. */
  checkMute(kind: string): Decision
  /** Adds the kind to `preferences`' muted ones; true when it already is, and rejects a refusal of `checkMute`. */
  mute(kind: string): Promise<true>
  /**
   * Whether `preferences` sends a kind through a channel of its own (`sound`, `native`): listed there and not muted.
   * True for every kind without preferences or that channel.
   */
  delivers(channel: string, kind: string): boolean
  /** Not muted, its kind toasts, and toasts are on. */
  shouldToast(notification: Row<Kind>): boolean
  isUnread(notification: Row<Kind>): boolean
  /** Unread and not seen; without the backend's `markSeen`, unread. */
  isUnseen(notification: Row<Kind>): boolean
  isArchived(notification: Row<Kind>): boolean
  /** Snoozed until a time after `now`. */
  isSnoozed(notification: Row<Kind>, now?: number): boolean
  /** In the inbox: not archived and not snoozed. */
  inInbox(notification: Row<Kind>, now?: number): boolean
  /** `unseen` is `unread` without the backend's `markSeen`. */
  counts(options?: RunOptions): Promise<NotificationCounts>
  /** The filter a count asks the service with; `unseen` asks for the unread without the backend's `markSeen`. */
  countFilter(count: NotificationCount): NotificationFilter<Kind>
  /** A nav item's badge: the unread count by default, polled as the resource refreshes. */
  badge(options?: { count?: NotificationCount; tone?: ToneName; refresh?: number }): NavCount
  /** Listens to the other tabs while attached; each attach returns its detach. */
  attach(context?: AttachContext): () => void
  /** What another tab says. Returns the remover. */
  onSync(listener: (sync: NotificationSync) => void): () => void
  /** Tells the other tabs, while attached. */
  announce(sync: NotificationSync): void
  /** Goes where an opened notification leads: the definition's `open`, else `router.navigate(path)`. */
  goTo(notification: Row<Kind>, context: NotificationOpenContext): Promise<void>
}

/**
 * An in-app notification inbox over any backend: a read-only resource of notifications (so tables, feeds, counts,
 * live updates and agents work), the acts on them as `defineAction`s with optimistic changes, each kind's wording from
 * the catalog's `notifications.<id>.kinds.<kind>` and its own actions, and links checked against the nav. Seen and
 * read differ: the bell's badge counts what it hasn't shown, and each notification stays unread until it's opened.
 */
declare function defineNotifications<const Kind extends string>(
  options: NotificationsOptions<Kind>,
): Notifications<Kind>

/** Each endpoint's path when it isn't `<base>/<name>`: `{ stream: "/events/notifications" }`. */
type NotificationPaths = {
  count?: string
  seen?: string
  read?: string
  unread?: string
  archive?: string
  unarchive?: string
  snooze?: string
  stream?: string
  /** `DELETE` with `{ ids }` or `{ until, archived? }`; `<base>` itself by default. */
  remove?: string
}

type RestNotificationsOptions = Omit<RestClientOptions, "backend"> & {
  paths?: NotificationPaths | undefined
  /** `false` when the backend has no stream: the bell polls. */
  stream?: boolean | undefined
  /** Sends cookies with the stream to another origin. */
  withCredentials?: boolean | undefined
  /** The `EventSource` the stream opens; the browser's by default. */
  openStream?: EventSourceLiveOptions<Notification, string>["open"]
  /** How the stream subscribes again after it drops. */
  retry?: RetryOptions | undefined
  /**
   * The acts the API has besides `markRead`: `markSeen`, `markUnread`, `archive`, `unarchive` and `snooze` by
   * default. List `remove` and `removeAll` when it answers `DELETE`.
   */
  supports?: readonly NotificationAct[] | undefined
}

/**
 * A REST notifications backend at `base`: `GET <base>` (cursor pages) and `/count`, `POST <base>/seen`, `/read`,
 * `/unread`, `/archive`, `/unarchive`, `/snooze`, `DELETE <base>` (those `supports` lists) and `GET <base>/stream`.
 * The API reference has the JSON; the server scopes every call to the signed-in user and leaves out muted kinds.
 */
declare function restNotifications<Kind extends string = string>(
  base: string,
  options?: RestNotificationsOptions,
): NotificationsBackend<Kind>

/**
 * `restNotifications` for Spring: the list is Spring Data's `Page<T>` (`?page=0&size=20&sort=at,desc`), errors are
 * `ProblemDetail`s, and the other endpoints are the same.
 */
declare function springNotifications<Kind extends string = string>(
  base: string,
  options?: RestNotificationsOptions,
): NotificationsBackend<Kind>
```

<!-- /reference -->

<!-- reference /live/react use-notifications -->

```ts
type UseNotificationsOptions<Kind extends string> = {
  enabled?: boolean | undefined
  /** The inbox (`{ archived: false }`) by default. */
  filter?: NotificationFilter<Kind> | undefined
  /** Default 20. */
  size?: number | undefined
  /**
   * The ones that arrived since the last read, unseen and not muted, once across the app's tabs: a visible tab gets
   * them and tells the others. The first read arrives nothing. `shouldToast` tells which of them toast.
   */
  onArrive?: ((arrived: readonly Notification<Kind>[], context: NotificationArrival) => void) | undefined
  /**
   * Hidden tabs get them too, still once across the tabs: for a system notification while the person is elsewhere.
   * Only what a hidden tab hears reaches it: a live stream pushes, polling waits until the tab shows. Default false.
   */
  arriveWhileHidden?: boolean | undefined
}

/** One id or several. */
type NotificationIdsInput = string | readonly string[]

type NotificationsState<Kind extends string> = {
  /** Newest first, each once; one archived or snoozed here leaves the inbox at once. */
  rows: readonly Notification<Kind>[]
  hasMore: boolean
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  /** What the bell's badge counts. `undefined` until read. */
  unseen: number | undefined
  unread: number | undefined
  /** `undefined` without `backend.live`. */
  liveStatus: LiveStatus | undefined
  /** What a person reads while the stream reconnects. */
  liveErrorText: string | undefined
  /** Marks every shown one seen (`until` the newest); true at once when none is unseen. */
  markSeen(): Promise<true>
  /** Each act resolves true when they're already there, and rejects an id it doesn't show with why. */
  markRead(ids: NotificationIdsInput): Promise<true>
  markUnread(ids: NotificationIdsInput): Promise<true>
  /** Up to the newest shown, so one arriving meanwhile stays unread. */
  markAllRead(): Promise<true>
  /** Deletes them for good; they leave the list at once. */
  remove(ids: NotificationIdsInput): Promise<true>
  /** Deletes every one in this list's box (the inbox or the archived ones) up to the newest shown. */
  removeAll(): Promise<true>
  /** Whether the backend has the act; an act it lacks rejects with why. */
  supports(act: NotificationAct): boolean
  archive(ids: NotificationIdsInput): Promise<true>
  unarchive(ids: NotificationIdsInput): Promise<true>
  /** Until a time (ISO text, a `Date`) or a `SnoozePreset`. */
  snooze(ids: NotificationIdsInput, until: string | Date | SnoozePreset): Promise<true>
  checkOpen(notification: Notification<Kind>): Decision
  /**
   * Marks it read and goes to its path with the `DataLayer`'s router, or through the definition's `open`; rejects with
   * why `checkOpen` refuses, and with the error of a failed `open`.
   */
  open(notification: Notification<Kind>): Promise<true>
  pathOf(notification: Notification<Kind>): string | undefined
  refetch: () => void
}

/**
 * A notification inbox: the feed (polled as the resource refreshes, or pushed by `backend.live`), the unseen and
 * unread counts, and every act with its change shown at once and put back if it fails. Reads, archives and toasts
 * shown reach the other tabs.
 */
declare function useNotifications<Kind extends string>(
  notifications: Notifications<Kind>,
  options?: UseNotificationsOptions<Kind>,
): NotificationsState<Kind>
```

<!-- /reference -->

## 15. React: DataLayer and data hooks

`@eskais/app-sdk/react` reads and writes resources through TanStack Query. Every hook and block reads the `DataLayer` above it.

### 15.1 `DataLayer`

```tsx
"use client"

import { defineErrors, type Locale, type RouterAdapter } from "@eskais/app-sdk"
import { localPreferences } from "@eskais/app-sdk/settings"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState, type ReactNode } from "react"

import { app, type User } from "./app"

const errors = defineErrors()

export function Providers(props: { user: User; router: RouterAdapter; locale: Locale; children: ReactNode }) {
  const [preferences] = useState(() => localPreferences("backoffice"))
  return (
    <DataLayer
      app={app}
      user={props.user}
      router={props.router}
      locale={props.locale}
      preferences={preferences}
      errors={errors}
    >
      {props.children}
    </DataLayer>
  )
}
```

| Prop          | Default                                                       | Meaning                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client`      | the `QueryClient` already provided, or a new one              | the new one retries a read twice when it may succeed (a network failure, a 5xx, a 429) and never a write; pass `server-data`'s so a `ServerDataTable` and the hooks share one cache |
| `app`         | none, which acts as an open `defineApp()`                     | the app whose actions, permissions, `me` and audit every block and hook goes through                                                                                                |
| `user`        | the app's `me()` once it answers; `unknown` checks until then | who is signed in: the layer acts as `app.as(user)`; `null` is anonymous                                                                                                             |
| `router`      | none                                                          | the `RouterAdapter` views, nav, drafts and URL state follow ([Routers and navigation](#6-routers-and-navigation))                                                                   |
| `locale`      | `locales`' current one, or the app's                          | a `Locale`, or the code the server resolved ([Languages and formatting](#7-languages-and-formatting))                                                                               |
| `timeZone`    | the `Locale`'s, else `UTC`                                    | used when the `Locale` carries none                                                                                                                                                 |
| `preferences` | none                                                          | the `PreferencesStore` for chosen columns and the blocks' preferences, or a name: `"backoffice"` keeps them in `localStorage` under it                                              |
| `errors`      | `defineErrors()`                                              | the error policy every call goes through ([Errors and retries](#4-errors-and-retries))                                                                                              |

- When the session's user or tenant changes, it drops every App SDK read before the browser paints and reads again what's on screen, so nothing cached for one user shows to the next.
- `useDataLayer()` gives the resolved value (`app`, `session`, `router`, `labels`, `preferences`, `locale`, `localeCode`, `timeZone`, `errors`, `dialogs`); `useSession()` the session alone.
- `useLocalized(value)` gives a resource or action in the `DataLayer`'s locale, `useLabels(part, resource)` a feature's labels (`dataLabelsOf`, `historyLabelsOf`…) with `{gender, select, …}` agreeing with the resource, and `useResourceLayer(resource)` both at once, for a block about one resource.

### 15.2 Lists, records and counts

```tsx
import { useResourceList, useResourceMutations, useView } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

function PendingOrders() {
  const { view } = useView(orders, undefined, { url: false, size: 10 })
  const list = useResourceList(orders, { view, filter: { status: [orderStatus.values.pending] } })
  const { update } = useResourceMutations(orders)
  if (list.isLoading) return <Skeleton />
  return (
    <>
      {list.newRows > 0 ? <Button onClick={list.showNewRows}>{list.newRows}</Button> : null}
      {list.rows.map((row) => (
        <OrderRow
          key={row.id}
          order={row}
          onPaid={() => update(row.id, { status: orderStatus.values.paid }, { optimistic: true })}
        />
      ))}
    </>
  )
}
```

- `useResourceList(resource, { view, filter, enabled, refresh })` reads the page the view asks for (without one, its own state: page 1, 25 rows, the resource's `defaultSort`), with `rows`, `total` (`TotalKind.exact`, `estimate` or `none`), `state`, `setState`, `isLoading`, `isFetching`, `error` and `refetch`. Its reads are keyed by the session's scope, and it follows the [refresh policy](#82-refresh-policy): under `NewRows.hold` it reports `newRows` and `showNewRows()` puts them in, keeping the rows already shown in place.
- `useResource(resource, id, { paths })` reads one record (`row`, `version`, `isLoading`, `error`, `refetch`). With `paths`, the related records come with it, one request per relation through the cache.
- `useResourceCount(resource, filter, { search, refresh, refetchIntervalInBackground, enabled, read })` reads a count (`count`, `error`, `isFetching`, `refetch`), for tabs and badges, through the service's `count`, else one row of `list` and its `total`. `search` (or a `q` in `filter`) counts what that search shows. With the service's `count` it shares its cache entry and request with the total of a `ResourceTable` that shows the same filter and search. `refresh` takes the list's policy (`interval`, `onFocus`, `onReconnect`, `staleTime`), and it polls only with an `interval`. Polled with `refresh.interval` it backs a "3 new tickets" notice: a 429 keeps the last count and the next poll waits for its `Retry-After`. A backend's own "new since" endpoint goes in `read: { key, count(filter, context) }`, a count of its own that never becomes the table's total; `NewRows.hold` is for a list that holds back rows it read.
- `useResourceOptions(resource, { filter, label, value, sort, limit, enabled })` gives every matching row of a small resource as `{ value, label }` options (`options`, `rows`, `truncated`, `isLoading`, `error`, `refetch`), for a native select, a radio group or a filter's choices. It reads all the pages at the service's `maxPageSize`, by page number or cursor, up to `limit` (1000), and development builds warn when it stops there. Its rows are cached per filter and session for the resource's `staleTime`.
- The `resource-schedule` block shows one day of a resource on a `DaySchedule`: `ResourceSchedule resource day onDayChange start end column columns` reads the day with `useResourceOptions` and `filter(day)` (by default `{ [start]: { from: day, to: day } }`), and a free slot opens `ResourceForm` with its start and end (an instant on `timeZone`'s clock, or `"09:30"` for a `FieldKind.time` field) and its column (through the field's resource's `parseId`). Its words are `labels.schedule` (`ScheduleLabels`).
- `useResourceMutations(resource)` gives `create`, `update`, `remove` and `restore`. Each asks `resource.check` first, with the cached record when there is one, and fails with the `can`'s reason when the session may not. Each goes through the error policy: an expired session signs in again and the write runs once more, and a network error retries only a write the resource declares `idempotency` for. `update(id, patch, { version, base, optimistic })` sends the version and rejects with an `EditConflict` when the server's record is newer ([Edit conflicts](#84-edit-conflicts)); `optimistic: true` merges the patch into every cached copy at once and puts it back on failure, as an action's `optimistic` does. `remove(target, { version })` sends one too. After a write the resource and its dependents refresh, also after a `remove` of several ids that failed part way, and the change counts as this browser's own, so held lists show it.
- `writeRow(client, resource, row, { scope })` puts a record into every cached copy, and with the session's `scope` caches it in that scope too (`{ own: false }` leaves held lists holding); `invalidateResource(client, resource)` reloads a resource and the resources that show it through a relation.

### 15.3 Feeds

`useResourceFeed(resource, { filter, search, sort, size, enabled, refresh })` reads a resource as an endless list for feeds and narrow screens: by cursor when the service reads by cursor, by page number otherwise, each row once. It returns `rows`, `hasMore`, `loadMore()` (nothing while a page loads or when there's none), `isLoading`, `isFetching`, `isLoadingMore`, `error` and `refetch`. `size` defaults to 25 and `sort` to the resource's `defaultSort`; the session's tenant and user are part of its key. Polled with `refresh.interval`, each tick reads the first page alone and puts it in place, however many pages are loaded; a focus, a reconnect or `refetch()` reads them all.

### 15.4 Cache writes and optimistic changes

Every read is cached under a key with the session's scope, so one user never sees another's rows. The keys are internal; `prefetchScreen` (`@eskais/app-sdk/next/server`) prefetches what a screen reads first. To change the cache from code of your own:

- `writeRow` puts a record into every cached copy and `invalidateResource` reloads a resource ([15.2](#152-lists-records-and-counts)).
- An action's `optimistic` and `update(…, { optimistic })` change every cached copy of the rows at once and put back what still shows the change if the write fails, leaving newer reads as they are.

<!-- reference /react use-me -->

```ts
/** Whether who the `DataLayer` acts as is known: `useMe()`. */
type MeState = {
  readonly status: SessionStatus
  /** Why the app's `me()` failed, while `status` is `failed`. */
  readonly error: unknown
  /** Reads `me()` again. */
  readonly retry: () => void
}
```

<!-- /reference -->

<!-- reference /react data-layer -->

```ts
type DataLayerValue = {
  /** The app the layer serves; `undefined` when it was given none, which acts as an open `defineApp()`. */
  app: AnyApp | undefined
  /** `app.as(user)`: who the screens act as. */
  session: Session | undefined
  router: RouterAdapter | undefined
  preferences: PreferencesStore | undefined
  /** The language's BCP 47 code. */
  localeCode: string
  /** The app's language. Given only a code, the package's English words it and the code formats numbers and dates. */
  locale: Locale
  /** `timeZone`, else the `Locale`'s; `useFormat` falls back to `UTC`. */
  timeZone: string | undefined
  errors: Errors
  dialogs: DialogQueue
  /** The page's notices: what `FeedbackRegion` shows, and where an action's toast goes. */
  feedback: FeedbackStore
  /** Live `Controller` scope for this layer: tracks `useResourceList` and `useController` instances. */
  scope: ControllerScope
  /** Actions and writes are recorded in it. */
  audit: Audit | undefined
  /** The agent that drives the page through its agent tools, and what it may do of what the person may. */
  agent: DataLayerAgent | undefined
  /** Whether who it acts as is known: `loading` while the app's `me()` hasn't answered, `failed` with a retry. */
  me: MeState
}

/** An agent driving the page: its name in refusals and the audit log, and its attenuated permissions. */
type DataLayerAgent = AgentIdentity & {
  permissions?: AgentPermissions | undefined
}

type DataLayerProps = {
  /**
   * Default the client already provided, or a new one: 30 s fresh, no refetch on focus, two retries of a read that may
   * succeed again (a network failure, a 5xx, a 429), none of a write. Pass `server-data`'s so both share one cache.
   */
  client?: QueryClient
  /** The app's `defineApp(…)`: its resources, actions, languages and audit log. Default an app of its own. */
  app?: AnyApp
  /**
   * Who is signed in: the screens act as `app.as(user)`, `null` is anonymous. Without it, the app's `me()` once it
   * answers (`GET /me`); until then every check is `unknown`, and a failure stays `unknown` with a retry (`useMe`).
   */
  user?: unknown
  /** The active tenant's id (`defineTenant`): it scopes every cached read, draft, saved view and job. */
  tenant?: string | undefined
  router?: RouterAdapter
  /**
   * The code the server resolved for the request, or a `Locale`. Default the app's current language, the enclosing
   * `LocaleProvider`'s, else the package's English.
   */
  locale?: Locale | string
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** Where columns, blocks and favourites are kept: a store, or a name for one in the browser's `localStorage`. */
  preferences?: PreferencesStore | string
  /** Default `defineErrors()`. */
  errors?: Errors
  /** Optional `ControllerScope` for atomic resets and settlement checks across this layer. */
  scope?: ControllerScope
  /** Actions and writes from this layer are recorded in it. Default the app's `audit`. */
  audit?: Audit
  /**
   * The agent that drives the page through its agent tools (`ResourceActionAgent`, …): they act as it for the
   * person, with at most `permissions`. Default an agent named by the catalog's `governance.agent`, unattenuated.
   */
  agent?: DataLayerAgent
  /** Shows a toast: the app's `toast`. Without it an action's toast shows in the `FeedbackRegion`. */
  notify?: Notify
  children: ReactNode
}

declare function DataLayer({
  client,
  app,
  user: givenUser,
  tenant,
  router,
  preferences,
  locale: ownLocale,
  timeZone,
  errors,
  scope: givenScope,
  audit,
  agent,
  notify,
  children,
}: DataLayerProps): import("react").JSX.Element

declare function useDataLayer(): DataLayerValue

/**
 * Whether who the `DataLayer` acts as is known: `loading` until the app's `me()` answers (every check is `unknown`
 * and every read waits meanwhile), `failed` with its `error` and a `retry`, else `answered`.
 */
declare function useMe(): MeState

/** An account whose user type `useSession` takes: `backendSession<User>()`, or any that reads a `User`. */
type SessionAccount<User> = {
  read(options?: SessionReadOptions): Promise<User | null>
}

/**
 * The `DataLayer`'s session. Its `user` is typed by the account it came from (`useSession(account)`, the
 * `backendSession<User>()` the app signs in with) or by `useSession<User>()`; `unknown` without either.
 */
declare function useSession<User = unknown>(account?: SessionAccount<User>): Session<User> | undefined

/**
 * A feature's labels in the layer's language: `useLabels(dataLabelsOf)`, `useLabels(historyLabelsOf, resource)`.
 * Given a resource, `{gender, select, …}` messages agree with it, and a text under `resources.<key>` in the catalog
 * (`resources.tasks.notFound`) words it for that resource.
 */
declare function useLabels<Labels>(part: LabelsOf<Labels>, resource?: Localizable<Worded>): Labels

/**
 * `value` worded in the layer's language. While the words it loads with are on their way the nearest `Suspense` shows,
 * so the first render is in the reader's language.
 */
declare function useLocalized<Value extends Localizable<unknown>>(value: Value): Value

/** The `DataLayer` for a block about one resource: the resource in its locale, and the texts in its gender. */
declare function useResourceLayer<Value extends Localizable<unknown> & Worded>(
  resource: Value,
): DataLayerValue & {
  resource: Value
  labels: DataLabels
}
```

<!-- /reference -->

<!-- reference /react use-resource -->

```ts
type ResourceListState<T, F, S = undefined> = {
  rows: T[]
  total: TotalInfo
  /** What the answer says over every row that matches, from the page the rows are of; typed by the resource's `summary.schema`. */
  summary: S | undefined
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch: () => void
  /**
   * Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`, and the rows
   * `refresh.newRowsCount` counts.
   */
  newRows: number
  /** The rows already shown keep their place. */
  showNewRows(): void
}

type UseResourceListOptions<T, F, Id> = {
  view?: View<T, F, Id>
  filter?: Partial<F>
  enabled?: boolean
  refresh?: RefreshPolicy
}

declare function useResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options?: UseResourceListOptions<T, F, Id>,
): ResourceListState<T, F, S>

type ResourceState<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
}

type UseResourceOptions = {
  paths?: readonly string[]
  /**
   * When the record reloads: on focus and on reconnect as the resource's `refresh` by default, and every `interval` ms
   * while the page is visible only when it's given here.
   */
  refresh?: ResourceRefreshPolicy
}

/**
 * With `paths`, the related records come with it, one request per relation through the cache, and the plain record
 * stays cached on its own.
 */
declare function useResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options?: UseResourceOptions,
): ResourceState<T>

declare function useResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>>(
  resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
): ResourceMutations<T, Id, F, Create, Update>
```

<!-- /reference -->

<!-- reference /react list-controller-options -->

```ts
type TotalInfo =
  | {
      kind: typeof TotalKind.exact
      value: number
    }
  | {
      kind: typeof TotalKind.estimate
      value: number
    }
  | {
      kind: typeof TotalKind.none
    }

type ResourceListSnapshot<T, F, S = undefined> = {
  rows: T[]
  total: TotalInfo
  /** What the answer says over every row that matches, from the page the rows are of; typed by the resource's `summary.schema`. */
  summary: S | undefined
  state: ViewState<F>
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  /**
   * Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`, and the rows
   * `refresh.newRowsCount` counts.
   */
  newRows: number
}

type ResourceListControllerOptions<T, Id, F> = {
  client: QueryClient
  session?: CallContext["session"] | undefined
  errors?: Errors | undefined
  view?: View<T, F, Id> | undefined
  filter?: Partial<F> | undefined
  enabled?: boolean | undefined
  refresh?: RefreshPolicy | undefined
  /**
   * `true` (default) subscribes and starts reading immediately, for headless code and tests.
   * `false` waits for the first `subscribe()` listener and stops when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Optional controller scope for atomic test resets and leak checks. */
  scope?: ControllerScope | undefined
}

type ResourceListActions<F> = {
  setState: (patch: Partial<ViewState<F>>) => void
  refetch: () => void
  showNewRows: () => void
}

type ResourceListController<T, Id, F, S = undefined> = Controller<
  ResourceListSnapshot<T, F, S>,
  ResourceListActions<F>
> &
  ResourceListActions<F> & {
    readonly resourceKey: string
    readonly idOf?: ((row: T) => Id) | undefined
  }
```

<!-- /reference -->

<!-- reference /react resource-mutations -->

```ts
/**
 * An expired session signs in again and the write runs once more; a network error retries only for a write the
 * resource declares `idempotency` for. A versioned write that finds a newer record rejects with an `EditConflict`.
 */
type ResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>> = {
  /** `Create` is the resource's create body (its service's): an order with its lines. */
  create(input: Create, options?: WriteOptions): Promise<T>
  update(id: Id, patch: Update, options?: UpdateOptions<T>): Promise<T>
  remove(
    target: Target<Id, F>,
    options?: WriteOptions & {
      version?: Version | undefined
    },
  ): Promise<void>
  restore(target: Target<Id, F>, options?: WriteOptions): Promise<void>
}

type ResourceMutationsSnapshot = {
  /** Writes still running. */
  pending: number
  /** Why the last write that failed failed; cleared by the next one that succeeds. */
  error: ServiceError | undefined
}

type ResourceMutationsControllerOptions = {
  client: QueryClient
  session?: Session | undefined
  errors?: Errors | undefined
  audit?: Audit | undefined
  labels?: DataLabels | undefined
  locale?: Locale | undefined
  scope?: ControllerScope | undefined
  autoStart?: boolean | undefined
}

type ResourceMutationsController<T, Id, F, Create = Partial<T>, Update = Partial<T>> = Controller<
  ResourceMutationsSnapshot,
  ResourceMutations<T, Id, F, Create, Update>
>
```

<!-- /reference -->

<!-- reference /react resource-update -->

```ts
type UpdateOptions<T> = WriteOptions & {
  /** A newer version on the server is an `EditConflict`. */
  version?: Version | undefined
  /** The conflict's `base`; default the cached record. */
  base?: T | undefined
  /** Shows the change in every cached copy at once and puts it back on failure: `true` merges the patch. */
  optimistic?: boolean | ((row: T) => T)
}
```

<!-- /reference -->

<!-- reference /react use-resource-count -->

```ts
type UseResourceCountOptions<F = Record<string, unknown>> = {
  /**
   * `interval` polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last
   * count. No polling by default.
   */
  refresh?: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  /** Polls while the page is hidden too. Default false. */
  refetchIntervalInBackground?: boolean | undefined
  enabled?: boolean | undefined
  /** Counts what a list searching for it shows; a `q` in `filter` is the search too. */
  search?: string | undefined
  /**
   * A count of its own, kept apart from the table's total: a "new since" endpoint the list's filter never carries.
   * `key` names it in the cache.
   */
  read?:
    | {
        key: string
        count: (filter: F, context: CountContext) => Promise<number>
      }
    | undefined
}

type ResourceCountState = {
  count: number | undefined
  error: ServiceError | undefined
  isFetching: boolean
  refetch: () => void
}

/**
 * How many records match `filter` and `search`: the service's `count`, else one row of `list` and its `total`. With
 * the service's `count` it shares the request of a `ResourceTable` showing the same filter, whose total it is. Polled
 * with `refresh.interval`, it backs a "3 new tickets" notice: a rate-limited poll keeps the last count and waits as
 * long as the server says before it asks again; a `read` of its own keeps that count apart from the table's total.
 */
declare function useResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options?: UseResourceCountOptions<F>,
): ResourceCountState
```

<!-- /reference -->

<!-- reference /react use-resource-options -->

```ts
type UseResourceOptionsOptions<T, F> = {
  filter?: Partial<F>
  /** Default the resource's `title`. */
  label?: (row: T) => string
  /** Default the row's id, as text. */
  value?: (row: T) => string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** The most rows it reads; past it, `truncated` is true and development builds warn. Default `listAllLimit`. */
  limit?: number
  enabled?: boolean
}

type ResourceOptionsState<T> = {
  options: readonly Option[]
  rows: readonly T[]
  /** More rows matched than `limit`: the options aren't all of them. */
  truncated: boolean
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * Every row of a small resource as `{ value, label }` options, for a native select, a radio group or a filter's
 * choices: all its pages, cached per filter and session for the resource's `staleTime`.
 */
declare function useResourceOptions<T, Id, F>(
  resource: Resource<T, Id, F>,
  read?: UseResourceOptionsOptions<T, F>,
): ResourceOptionsState<T>
```

<!-- /reference -->

<!-- reference /live/react use-resource-feed -->

```ts
type UseResourceFeedOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** Default 25. */
  size?: number
  enabled?: boolean
  refresh?: RefreshPolicy
}

type ResourceFeedState<T, S = undefined> = {
  /** Every page read so far, each row once. */
  rows: T[]
  /** The first page's, the one a poll reads again. */
  summary: S | undefined
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * Reads by cursor when the service does, by page number otherwise, each row once. The session's organization and
 * user are part of its query key.
 */
declare function useResourceFeed<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options?: UseResourceFeedOptions<F>,
): ResourceFeedState<T, S>
```

<!-- /reference -->

<!-- reference /react optimistic -->

```ts
type CacheSnapshot = {
  readonly queryKey: readonly unknown[]
  /** Each copy the change wrote, with the row it replaced. */
  readonly changes: readonly Change[]
  idOf(row: unknown): string | undefined
}
```

<!-- /reference -->

<!-- reference /react resource-cache -->

```ts
/**
 * Also refreshes the resources that show its records through a relation. `except` are reads left as they are: the
 * copies a write has just put there.
 */
declare function invalidateResource(
  client: QueryClient,
  resource: {
    key?: string
    queryKey: readonly unknown[]
  },
  {
    except,
  }?: {
    except?: readonly QueryKey[]
  },
): Promise<undefined>

declare function writeRow<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  row: T,
  {
    own,
    scope,
    from,
  }?: {
    own?: boolean
    /** Also caches the row as this scope's copy of its record. */
    scope?: SessionScope | undefined
    /** The scope the row was read in (`scope` by default): dropped once the `DataLayer` reads in another. */
    from?: SessionScope | undefined
  },
): void
```

<!-- /reference -->

### 15.5 Queries on the app's TanStack Query: `defineQuery`

`defineQuery({ key, read })` names a read that isn't a resource's (a report, a search, a metric). `queryOptionsOf(query, { me })` from `@eskais/app-sdk/query` gives it to the app's own `useQuery`, `useSuspenseQuery` or `prefetchQuery`, keyed by the actor's tenant and user so two people never share a copy; `mutationOptionsOf(action, { me })` gives `useMutation` an action's run, which refreshes the action's resource and its `invalidates` once it succeeds: an action with no resource refreshes only what `invalidates` names, so give it the keys it changes (`invalidates: [ordersReport.key]`). Unlike `run` it rejects, since TanStack's `onError` and retries need a thrown error: an `ActionMutationError<E>`, a `ServiceFailure` that types `useMutation`'s `error`, with the person's sentence as `message`, the run's `reason` (`ActionFailure` or one of the action's `errors`) and its whole `failure`, so `switch (error.reason)` is exhaustive as over `run`'s result; `decisionOf(error)` from `@eskais/app-sdk` reads the refusal behind it.

Under a `DataLayer` whose app reads `me()`, the session's user is `null` until it answers. Act as the layer's session and wait for `useMe()`, or the figure is read once as nobody and again as the person:

```tsx
const session = useSession<User>()
const me = app.as(session?.user ?? null, { tenant: session?.tenant })
const known = useMe().status === SessionStatus.answered
const { data } = useQuery({ ...queryOptionsOf(revenue, { me }), enabled: known })
```

<!-- reference . query -->

```ts
/** What a query's `read` answers besides its data: `unchanged` on a 304 keeps what was read before. */
declare const QueryAnswer: {
  readonly unchanged: typeof unchanged
}

/** How a query reads again by itself: every `interval` milliseconds, and when the window gets focus. */
type QueryRefresh = {
  interval?: number | undefined
  onFocus?: boolean | undefined
}

type NamedQueryOptions<D> = {
  /** Where its data is kept: the app's own key, so a read moves here without changing it. */
  key: readonly unknown[]
  /** The read, with the call's signal and session: `QueryAnswer.unchanged` on a 304 keeps the last data. */
  read: (context: CallContext) => Promise<D | typeof QueryAnswer.unchanged>
  /** What the data must be: a read the schema refuses fails. */
  schema?: StandardSchema<unknown, D> | undefined
  refresh?: QueryRefresh | undefined
}

/** A named read with no identity: one payload, a computed value, a status to poll. */
type NamedQuery<D> = {
  readonly key: readonly unknown[]
  readonly refresh: QueryRefresh | undefined
  /** Reads it: an `unchanged` answer gives what the same session read last. */
  load(run?: RunOptions): Promise<D>
}

type AnyNamedQuery = NamedQuery<any>

/**
 * A read that isn't a list: an overview, a computed value, a status to poll. Its data is what `read` returns, under
 * `key`; `queryOptionsOf(query, { me })` from `@eskais/app-sdk/query` gives it to the app's TanStack Query.
 */
declare function defineQuery<D>(options: NamedQueryOptions<D>): NamedQuery<D>
```

<!-- /reference -->

<!-- reference /query query -->

```ts
/** The read of who's signed in, for `useQuery`: the `DataLayer` reads the same key, so the two share one request. */
type MeQuery<User> = {
  readonly queryKey: readonly ["app-sdk-me", string]
  readonly queryFn: () => Promise<User>
  readonly staleTime: number
  readonly retry: false
}

/**
 * `GET /me` through the app's `me()`, as `useQuery(meQueryOf(app))` reads it: once, cached until the app invalidates
 * it (after a sign-in). A failure isn't retried on its own: the `DataLayer` offers its person a retry.
 */
declare function meQueryOf<User>(app: App<User>): MeQuery<User>

/** Who reads or runs: `app.as(user)`. */
type ActorOption = {
  me: AppActor
}

/** What `queryOptionsOf` gives `useQuery`, `useSuspenseQuery`, `prefetchQuery` or a `QueryObserver`. */
type AppQueryOptions<D> = {
  queryKey: readonly unknown[]
  queryFn: (context: { signal: AbortSignal }) => Promise<D>
  refetchInterval?: number
  refetchOnWindowFocus?: boolean
}

/** What a mutation of an action takes: its target (a row, its id, rows or ids) and its input, required when the action's is. */
type ActionVariables<T, I> = Pick<ActionRunOptions<T, I>, "on" | "input">

/**
 * What a mutation rejects with: a `ServiceFailure` worded for the person, with the run's `failure` and its `reason`,
 * one of `ActionFailure` or the action's own `errors`' keys, for the same `switch` as `run`'s result.
 */
declare class ActionMutationError<E extends string | number = never> extends ServiceFailure {
  name: string
  readonly failure: ActionFailed<E>
  readonly reason: ActionFailure | E
  constructor(failure: ActionFailed<E>, cause: unknown)
}

/** What `mutationOptionsOf` gives `useMutation` or a `MutationObserver`. */
type AppMutationOptions<T, I, R, E extends string | number = never> = {
  mutationKey: readonly unknown[]
  /** Runs it as `me`, then refreshes its resource, the resources showing it and its `invalidates` in the client. */
  mutationFn: (
    variables: ActionVariables<T, I>,
    context?: {
      client?: Invalidating
    },
  ) => Promise<R>
  /** A write is sent again only when it's safe. Its `error` types `useMutation`'s: an `ActionMutationError<E>`. */
  retry: (failureCount: number, error: ActionMutationError<E>) => boolean
}

/**
 * A query or metric as options for the app's own TanStack Query: its key followed by `me`'s tenant and user, so two
 * people never share a copy (the key alone still invalidates every copy), a `queryFn` that reads as `me` (the server's
 * failure as it is), and its `refresh` as `refetchInterval` and `refetchOnWindowFocus`. Spread your own beside them.
 */
declare function queryOptionsOf<D>(query: NamedQuery<D>, { me }: ActorOption): AppQueryOptions<D>

/**
 * An action as options for `useMutation`: `mutate({ on, input })` runs it as `me`, then refreshes its resource and its
 * `invalidates` (all an action with no resource refreshes). A write is sent again only when idempotent or keyed. It
 * rejects as TanStack's `onError` needs: a `ServiceFailure`; `decisionOf(error)` from `@eskais/app-sdk` reads a refusal.
 */
declare function mutationOptionsOf<T, I, R, E extends string | number = never>(
  action: Action<T, I, R, E>,
  { me, client }: MutationActorOption,
): AppMutationOptions<T, I, R, E>
```

<!-- /reference -->

## 16. Next.js

App Router support has two entries, with `next` (15 or 16) as an optional peer: `@eskais/app-sdk/next` for client components and `@eskais/app-sdk/next/server` for server components and route handlers. The definitions (`defineResource`, `defineNav`, `defineApp`…) hold no React state, so one module loads on the server and in the browser. Every `Resource…` and `Nav…` block is a client component. `apps/next-example` is a complete back office on Next 16, and `node tooling/next-check.mjs` builds it and walks it in Chrome.

### 16.1 The router: `useNextRouter`

`useNextRouter({ base })` is the `RouterAdapter` for the `DataLayer` (see [Routers and navigation](#6-routers-and-navigation)). It is a hook, not a module-level adapter: on the server one would mix different people's requests.

```tsx
"use client"

import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer } from "@eskais/app-sdk/react"

export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  return (
    <DataLayer app={app} user={user} router={router} locale={locale}>
      {children}
    </DataLayer>
  )
}
```

- The location comes from `usePathname` and `useSearchParams`, so the server render and the first client render read the same one.
- A new path goes through `useRouter().push` or `replace`. A change of the query alone (a view's filter, sort or page) goes through the History API, which Next keeps in step with its hooks, without a server round trip.
- `block` guards only the navigations that go through the adapter (a Next `<Link>` doesn't), plus `beforeunload`.
- With a path tenant, give it the tenant model: `useNextRouter({ base: "/app", tenant: tenants })`. It reads the tenant from the pathname (`/app/t/acme/orders`), so its paths are inside the tenant (`/orders`): nav links, breadcrumbs, `view.url` and every navigation keep `/app/t/acme`, and `useTenant`'s switch changes only the segment, landing on the tenant's `home` or the same page as `landing` says. A path outside any tenant (`/app/sign-in`) is only below the base. A subdomain or in-session tenant changes nothing.
- Render it in a dynamic layout (one that reads cookies, headers or `connection()`), not under a `<Suspense>` above the page: a stream that starts before the page's `notFound()` answers 200 instead of 404.

### 16.2 Pages: `navPage` and `resourcePage`

One optional catch-all serves every resource of the navigation manifest:

```tsx
// app/(admin)/[[...path]]/page.tsx
import { fromNextIntl } from "@eskais/app-sdk/i18n"
import { navPage } from "@eskais/app-sdk/next/server"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: backend,
  locale: async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() }),
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

`AdminScreen` is a client component that renders `<NavScreen nav={nav} />` (see [Registry blocks](#17-registry-blocks)). `navPage` reads the catch-all's `path`:

| `path`                      | Screen                                 | Path                  |
| --------------------------- | -------------------------------------- | --------------------- |
| `["customers"]`             | List                                   | `/customers`          |
| `["customers", "new"]`      | Create                                 | `/customers/new`      |
| `["customers", id]`         | Record                                 | `/customers/7`        |
| `["customers", id, "edit"]` | Edit                                   | `/customers/7/edit`   |
| `["customers", id, tab]`    | A record's `hasMany` tab               | `/customers/7/orders` |
| `[]`                        | Redirects to the manifest's first page | `/`                   |

The segments come from each resource's `routes`. A resource with a `scope` adds its nested paths (`["projects", "7", "tasks", ...]`), and the screen's resource is bound to the parent with `at(id)`. An unknown path or record calls `notFound()`, which renders your `not-found.tsx` (`<NavNotFound />` inside the shell); a route of your own (`app/(admin)/settings/page.tsx`) wins over the catch-all.

`resourcePage(resource, options)` serves one resource instead: in a catch-all of its own (`app/customers/[[...slug]]/page.tsx`) it reads the screen from the segments; in a folder per screen (`app/customers/[id]/edit/page.tsx`) give it `screen: ScreenKind.edit` and it reads the id from the `id` param.

Each page, a server component:

1. Resolves the screen and reads the request's session (`session`, read once per request).
2. Prefetches the screen with `prefetchScreen` into a `QueryClient` per request, under the keys the blocks read: the list's first page in the view state the URL says (its relations read with one `getMany` each), or the record with the relations its page shows and the first page of the `hasMany` tab in the path. A screen the session may not open fetches nothing. A record, list row or related record that the resource's `can` refuses with the row stays out of the cache, as `resourceHandler` refuses it: the page renders without it (`forbidden` on `prefetchScreen`'s result) and the title doesn't name it.
3. Hands the cache down with `ScreenHydration`, a `HydrationBoundary` that also fills, during render, the queries a layout above created with no data yet (a breadcrumb asking for the record's title), so the server render shows the record instead of a spinner.
4. Renders `render(screen)`, whose blocks start with the data already cached.

- `services`, by resource key, are the services that answer on the server (your backend, called directly); each resource's own service otherwise. `view` must match the client screen's, so both ask for the same page.
- `generateMetadata` shares the page's fetch: the title is the resource's label, "New …", the record's title or "Edit …", or what `title(screen, row)` returns.
- `locale` takes a `Locale` or a function read once per request.
- `base` is the mount path, as given to `useNextRouter`. With a path tenant the tenant's segment comes after it: `app/app/t/[tenant]/[[...path]]/page.tsx` with `base: "/app"` redirects to `/app/t/acme/orders`.

### 16.3 Route handlers: `resourceHandler`

A resource shared by server and browser usually has a service that calls a route handler (`restService("/api/orders", { batch: true })`). `resourceHandler` serves that handler the way `restService` calls it:

```ts
// app/api/orders/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orders, {
  service: backend.orders,
  session: getSession,
})
```

- Each request asks the resource's `can` with the request's session first, then with the rows: a record it refuses answers 403, a list leaves out the rows it refuses (its `total` is still the service's, so a rule that hides many rows belongs in the service's query too), a create is checked against the row it sends and an update against the record before and after the body.
- The id is the `id` param (`[[...id]]`, or a catch-all of another name; `idParam` names another). Every other route param is the scope: `app/api/projects/[projectId]/tasks/[[...id]]` lists only project 7's tasks at `/api/projects/7/tasks`, answers 404 for a task of another project, and writes `projectId` into every create. The resource's `scope.key` is parsed as its parent's id, any other param stays text.
- An update can't change the id, a route param or the scope's key: it fails as a validation error.
- `GET` with ids (`?ids=1&ids=2`) answers with `getMany`, at most `maxPageSize` ids (the service's, or 100); a list reads its query with `queryOfSearch`, filters by their declared kind. With `query`, the browser service's codec (3.7), it reads that grammar instead; `queryOfSearch(resource, params, maxPageSize, codec)` does the same.
- A list filters only on what the resource shows or declares: its filters, columns, form fields, relation keys, scope and route params, and the keys in `filterable`. Any other key fails as a validation error, so a hidden field can't be guessed by filtering on it.
- A record goes back with its version as an `ETag` (the resource's `concurrency`, or the service's `versionOf`), which `ifMatchVersion()` sends back as `If-Match`. With the resource's `concurrency`, an `If-Match` older than the record's version fails with a 412 that carries the record; otherwise the `If-Match` goes on to the service. Either way a versioned service's write is conditional on the version the handler read, so a write in between fails instead of being lost.
- Every error goes back as an RFC 9457 problem (`problemResponse`): field errors, a conflict's `current` row, a permission's reason. `restService` reads it back into the same `ServiceError`. An unexpected error answers "Something went wrong.", never its internal message. Validating the body's values stays the backend service's job.
- It answers in the request's language: its words (`handler.*` in the catalogs) and the refusals `can` words run in `withLocale`, from `locales` (`app.locales`, by default the app's) read with the request's cookie and `Accept-Language`, or from `locale: requestLocale` (the app's `nextLocale`) when the profile decides it too.
- `errorFormat: ErrorFormat.rest` or `ErrorFormat.spring` answers in that preset instead (`restErrorResponse`, `springErrorResponse`), for a service that reads it with the same `errorFormat`: a stale `If-Match` is then a 409 `version_conflict` with the record, or a Spring 412 without it.

### 16.4 Sessions and settings on the server

- `nextSession(read)` gives a `getSession()` that runs `read({ cookies, headers })` once per request; `undefined` is nobody.
- With an app, `read` returns `app.as(user)`: `nextSession(async ({ cookies }) => { const user = await userOf(cookies); return user === undefined ? undefined : app.as(user) })`. Pages and handlers then decide with every `can` and the user's `permissions` (`(await getSession())?.check(refund, { on: order })`), and the layout passes `session.user`, plain JSON, to the providers' `<DataLayer app={app} user={user}>`, which acts as the same `app.as(user)` in the browser.
- `createBackend({ baseUrl, forwardHeaders })` is a `Backend` that sends the request's `cookie` and `accept-language` (or the headers `forwardHeaders` names) on every call, from server components, route handlers and server actions; answers aren't cached. `backendProxy({ baseUrl })` gives route handlers for `app/api/[...path]/route.ts` that pass requests on, `Set-Cookie` included, when the backend's address is known only at run time.
- `nextSessionGuard(getSession, { signIn, home })` gives `requireSession(path)`, which resolves with the session or redirects to `signIn?next=<path>`, and `signInPage(searchParams)`, which sends a signed-in person on and resolves with a `next` that stays on the app's origin. `isSignedIn(session)` tells a session with a user. `navPage(nav, { signIn })` redirects a signed-out request the same way, and `resourceHandler(resource, { requireSignIn: true })` answers it 401.
- `nextLocale({ locales, profile })` resolves the request's language once per request: the profile's after sign-in, then the locales' cookie, then `Accept-Language`, and makes it the language of the request's server components; `withLocale(locale, run)` does the same for a route handler or a server action (see [The app's language](#77-the-apps-language-definelocales-switching-and-the-request)).
- `readSettings(...settings)` reads the request's cookies for each `defineSettings` stored with `cookiePreferences()`, for `SettingsHydration` in a layout; settings stored elsewhere read as their defaults (see [Settings](#14-settings-idle-timeout-and-dialogs)).

```tsx
// app/(admin)/layout.tsx
import { readSettings } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getSession()
  if (!session?.user) return children
  return (
    <SettingsHydration values={await readSettings(preferences)}>
      <AdminProviders user={session.user}>{children}</AdminProviders>
    </SettingsHydration>
  )
}
```

Set `NavShell documentTitle={false}`: Next's metadata titles the page.

<!-- reference /next next -->

```ts
type ScreenHydrationProps = {
  state: DehydratedState
  children?: ReactNode
}

/**
 * `HydrationBoundary` that also fills, during render rather than in an effect, the queries already in the cache with
 * no data yet, so the server render and the first client render show the record.
 */
declare function ScreenHydration({ state, children }: ScreenHydrationProps): import("react").JSX.Element

type NextScreen = ResourcePlace

type RouteParams = Record<string, string | readonly string[] | undefined>

/** Joins the first array param under `prefix`; an empty optional catch-all gives `prefix` itself. */
declare function pathOfParams(params: RouteParams, prefix?: string): string

declare function resourceScreen(resource: AnyResource, pathname: string): NextScreen | undefined

/** `undefined` when no resource of the manifest has that path; `nav.placeAt` also finds the app's own pages. */
declare function navScreen<Route>(nav: Nav<Route>, pathname: string): NextScreen | undefined

declare function isRecordScreen(screen: NextScreen): boolean

type NextAppRouter = {
  push(
    href: string,
    options?: {
      scroll?: boolean
    },
  ): void
  replace(
    href: string,
    options?: {
      scroll?: boolean
    },
  ): void
}

/** The tenant model's parts the router reads. */
type NextRouterTenant = Pick<Tenant, "location" | "fromUrl" | "within" | "href" | "landing">

type NextRouterOptions = {
  /** Where the app is mounted: `/admin` for `app/admin/[[...path]]`. */
  base?: string
  /**
   * The app's `defineTenant(…)`. With `TenantLocation.path` the router reads the tenant from the pathname
   * (`/admin/t/acme/orders`): its paths are inside the tenant (`/orders`), its links and navigations keep the segment,
   * and a switch changes only the segment. Other locations leave the router as it is without one.
   */
  tenant?: NextRouterTenant | undefined
}

/**
 * A change of the query alone goes through the History API, without a server round trip. Render it in a dynamic
 * layout (one that reads cookies, headers or `connection()`), not under `<Suspense>`: a stream that starts before the
 * page's `notFound()` answers 200.
 */
declare function useNextRouter(options?: NextRouterOptions): RouterAdapter
```

<!-- /reference -->

<!-- reference /next/server next/server -->

```ts
type NextScreen = ResourcePlace

type RouteParams = Record<string, string | readonly string[] | undefined>

/** Joins the first array param under `prefix`; an empty optional catch-all gives `prefix` itself. */
declare function pathOfParams(params: RouteParams, prefix?: string): string

declare function resourceScreen(resource: AnyResource, pathname: string): NextScreen | undefined

/** `undefined` when no resource of the manifest has that path; `nav.placeAt` also finds the app's own pages. */
declare function navScreen<Route>(nav: Nav<Route>, pathname: string): NextScreen | undefined

type ReadAppearanceOptions = {
  /** The organisation's look when the server reads it from elsewhere than cookies, such as the backend. */
  organization?: unknown
}

type RequestAppearance<Theme extends string, Palette extends string> = {
  /** The look in effect for this request. */
  values: AppearanceValues<Theme, Palette>
  /** Spread on `<html>`, so the first paint has the look. */
  attributes: AppearanceAttributes
  /** For `SettingsHydration`, so the browser's first render matches: the levels read here, by settings id. */
  settings: Record<string, unknown>
}

/**
 * The request's look, from the cookies of the levels kept in `cookiePreferences` (and `organization` when the server
 * read it elsewhere): the attributes for `<html>` and the values for `SettingsHydration`.
 */
declare function readAppearance<Theme extends string, Palette extends string>(
  appearance: AppearanceSettings<Theme, Palette>,
  options?: ReadAppearanceOptions,
): Promise<RequestAppearance<Theme, Palette>>

type NextBackendOptions = Omit<BackendClientOptions, "baseUrl" | "credentials"> & {
  /** The backend's origin, with any path prefix: `https://api.example.com`. */
  baseUrl: string
  /** The incoming request's headers sent along, by name: `cookie` and `accept-language` by default. */
  forwardHeaders?: readonly string[]
}

/**
 * The backend as the person calling: every call sends the request's cookie and `accept-language` (from
 * `next/headers`), so it works in server components, route handlers and server actions. Answers aren't cached.
 */
declare function createBackend(options: NextBackendOptions): Backend

type BackendProxyOptions = {
  baseUrl: string
  fetch?: typeof fetch
}

type BackendProxy = Readonly<Record<HttpMethod, (request: Request) => Promise<Response>>>

/**
 * Route handlers for `app/api/[...path]/route.ts` that pass each request on to the same path on `baseUrl`, headers,
 * body and `Set-Cookie` included. For a backend whose address is known only at run time; `backendRewrites` in
 * `next.config` does the same without a handler.
 */
declare function backendProxy(options: BackendProxyOptions): BackendProxy

/**
 * `{ message, code }`, a validation 422 with `errors: [{ field, code, message }]` and an edit conflict as a 409
 * `version_conflict` with the record in `current`: what `ErrorFormat.rest` reads.
 */
declare function restErrorResponse(error: ServiceError): Response

/**
 * Spring Data REST's validation 400 (`errors: [{ entity, property, invalidValue, message }]`), Spring Boot's `{
 * timestamp, status, error, message, path }` for the rest, and an edit conflict as a 412: what `ErrorFormat.spring`
 * reads.
 */
declare function springErrorResponse(
  error: ServiceError,
  request: {
    url: string
  },
  entity?: string,
): Response

/** Sends one server-sent event: its `event:` name and its data as JSON. */
type EventStreamSend = (
  event: string,
  data: unknown,
  options?: {
    id?: string | undefined
  },
) => void

type EventStreamOptions = {
  /** Ends the stream when it aborts: pass the request's `signal`, so a closed tab stops it. */
  signal?: AbortSignal | undefined
  /** How often a comment line keeps proxies from closing an idle stream, in ms. Default 15 000; 0 sends none. */
  heartbeat?: number | undefined
  /** How long the browser waits before it reconnects, in ms (`retry:`). The browser's own by default. */
  retry?: number | undefined
  headers?: Readonly<Record<string, string>> | undefined
}

/** What `open` returns: how to stop sending, run once when the stream ends. */
type EventStreamStop = (() => void) | void

/**
 * A `text/event-stream` response for a route handler: `open` gets `send` and the stream's signal, and returns how to
 * stop. A comment line beats every `heartbeat`; the stream ends when `signal` aborts or the browser goes, and
 * `Cache-Control: no-transform` and `X-Accel-Buffering: no` keep compression and proxies from holding events back.
 */
declare function eventStream(
  open: (send: EventStreamSend, signal: AbortSignal) => EventStreamStop | Promise<EventStreamStop>,
  options?: EventStreamOptions,
): Response

type NextRouteContext = {
  params: Promise<RouteParams>
}

type RouteHandler = (request: Request, context: NextRouteContext) => Promise<Response>

type ResourceHandler = {
  GET: RouteHandler
  POST: RouteHandler
  PATCH: RouteHandler
  PUT: RouteHandler
  DELETE: RouteHandler
}

type ResourceHandlerOptions = {
  /**
   * The app's `defineApp(…)`: its service for the resource (`services[key]`), its tenant unless `shared` lists the
   * resource, and its languages, when these options leave them out.
   */
  app?: AnyApp
  /** The resource's own by default. */
  service?: AnyService
  /** With `tenant`, it gets the tenant the request names, for a session whose roles follow it. */
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /**
   * The app's `defineTenant(…)`: the request's tenant (its `[tenant]` param or URL segment, its subdomain, or the
   * session's) must be one the session belongs to, else it answers 404; the services get the session in that tenant,
   * and with the tenant's `field` every read is filtered by it, every create carries it and no update moves it.
   */
  tenant?: AnyTenant
  /** The route param that holds the tenant with a path location: `tenant` by default. */
  tenantParam?: string
  /** A request without a signed-in `session` answers 401 `unauthorized`, which signs the browser out. */
  requireSignIn?: boolean
  /**
   * Default: the service's `maxPageSize`, or 100. A larger size is served at this one from the same row: with
   * `PageStyle.offset`, `offset=500&limit=500` lists rows 500 to 599 under a cap of 100.
   */
  maxPageSize?: number
  /** How errors go back: RFC 9457 problems by default (`ErrorFormat.auto`), or the `rest` or `spring` preset. */
  errorFormat?: ErrorFormat
  /** The grammar the browser's service writes its list query in (`restService`'s `query`). */
  query?: QueryCodec<unknown>
  /**
   * The route param that holds the id: `id` for `[[...id]]`, the default, which also takes a catch-all of another
   * name. The other params are the scope: `[projectId]` filters every read and is written into every create.
   */
  idParam?: string
  /** Keys a list may filter on besides the resource's filters, columns, fields, relation keys and scope. */
  filterable?: readonly string[]
  /**
   * The app's `locales` (`app.locales`): the handler answers in the request's language (its cookie, then `Accept-Language`),
   * refusals and errors included. Default: the app's, once it defined one.
   */
  locales?: AppLocales
  /** The request's language code when the profile decides it too: the app's `nextLocale(…)`. */
  locale?: () => string | Promise<string>
}

/**
 * An RFC 9457 problem: field errors as `errors[{ field, message, code }]`, a conflict's `current` row. `restService`
 * reads it back into the same error.
 */
declare function problemResponse(error: ServiceError): Response

/**
 * Reads params as `restService` writes them: filters by their declared kind, `q`, `sort`, `size`, `page`. With a
 * `codec`, as that grammar writes them. The size is capped at `maxPageSize` first; with `PageStyle.offset`, the page is
 * the one of that size that holds the offset.
 */
declare function queryOfSearch(
  resource: AnyResource,
  params: URLSearchParams,
  maxPageSize?: number,
  codec?: QueryCodec<unknown>,
): Query<unknown>

/**
 * Serves a service the way `restService` calls it (`If-Match` and `ETag` carry the version). `can` is asked with the
 * session, then with each row: a list drops refused rows (its total still counts them), a create checks the new row,
 * an update the record before and after a body that can't move its id or scope. Lists filter only on the keys the
 * resource shows or declares. With `concurrency`, a stale `If-Match` fails with a 412 that carries the record.
 */
declare function resourceHandler(resource: AnyResource, options?: ResourceHandlerOptions): ResourceHandler

/**
 * Runs `run` in `locale`: what a route handler or a server action words without a locale (an error, a refusal) is in
 * it, and only for this call, whatever runs at the same time.
 */
declare function withLocale<R>(locale: Locale, run: () => R): R

type NextLocalesOptions = {
  /** The app's `locales` (`app.locales`): its languages, its cookie and whether it reads `Accept-Language`. */
  locales: AppLocales
  /** The signed-in person's saved language; `undefined` for nobody. Read the session here (`getSession()`). */
  profile?: Profile
}

/**
 * The request's language, once per request: the profile's after sign-in; before, the saved cookie, then
 * `Accept-Language`, then the default. It's also the language of everything this request's server components word
 * without a locale. Pass it to `LocaleProvider` and `<html lang>`.
 */
declare function nextLocale(options: NextLocalesOptions): () => Promise<string>

type NextTenantLocaleOptions = {
  /** The app's `locales` (`app.locales`). */
  locales: AppLocales
  /** The request's language code: the app's `nextLocale(…)`, called or awaited. */
  locale: string | (() => string | Promise<string>)
  /** The app's `defineTenant(…)` with `messages`, or a `tenantMessages(…)`. */
  messages: AnyTenant | TenantMessages
  /** The request's tenant (`requestTenant`); without one the base language is used. */
  tenant: string | undefined
}

/**
 * The request's language with its tenant's overrides. From then on, this request's server components word with it;
 * pass its `overrides` (plain data) to the browser's `useTenantLocale` as `initial`, so the first paint matches.
 */
declare function nextTenantLocale(options: NextTenantLocaleOptions): Promise<TenantLocale | Locale>

type NotificationsHandlerOptions<Kind extends string = string> = {
  /** Where the notifications live on the server; each call gets the request's session in its context. */
  store: NotificationStore<Kind>
  session?: (() => Session | undefined | Promise<Session | undefined>) | undefined
  /** A request without a signed-in session answers 401. Default true: an inbox is always someone's. */
  requireSignIn?: boolean | undefined
  /** The catch-all route param after the base: `path` for `[[...path]]`, the default. */
  param?: string | undefined
  /** Default 100. */
  maxPageSize?: number | undefined
  /** How often the stream beats, in ms. Default 15 000. */
  heartbeat?: number | undefined
}

type NotificationsHandler = {
  GET: RouteHandler
  POST: RouteHandler
  DELETE: RouteHandler
}

/**
 * Route handlers for `app/api/notifications/[[...path]]/route.ts`, the contract `restNotifications` calls: the list,
 * `count`, one by id, `stream` (server-sent events with a heartbeat) and the acts, `DELETE` included, which answer 204
 * (404 for one the store lacks). Errors are RFC 9457 problems; a request without a session answers 401.
 */
declare function notificationsHandler<Kind extends string = string>(
  options: NotificationsHandlerOptions<Kind>,
): NotificationsHandler

type SearchParams = Record<string, string | readonly string[] | undefined>

type NextPageProps = {
  params: Promise<RouteParams>
  searchParams: Promise<SearchParams>
}

type NextMetadata = {
  title?: string
}

type NextPageOptions<Place extends NavPlace = NextScreen> = {
  render: (screen: Place) => ReactNode
  /** The app's `defineApp(…)`: its `tenant` and `services` when these options leave them out. */
  app?: AnyApp
  /** Services get it in their `CallContext`. With `tenant`, it gets the tenant the request names. */
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /**
   * The app's `defineTenant(…)`: the page's tenant (its `[tenant]` param, its subdomain or the session's) must be one
   * the session belongs to, else `notFound()`; the prefetch reads in that tenant, and redirects stay in it.
   */
  tenant?: AnyTenant
  /** The route param that holds the tenant with a path location: `tenant` by default. */
  tenantParam?: string
  /**
   * A request without a signed-in `session` redirects here, with `next` set to the path asked for, whether or not a
   * screen has it.
   */
  signIn?: string
  /** By resource key; the resources' own otherwise. */
  services?: Readonly<Record<string, AnyService>>
  /** Must match the client screen's. */
  view?: (resource: AnyResource) => ViewOptions<unknown> | undefined
  /** As given to `useNextRouter`. */
  base?: string
  /** A function is read once per request. */
  locale?: Locale | (() => Locale | Promise<Locale>)
  /** `undefined` keeps the default title. A page of the manifest's own is titled by `nav.documentTitle`. */
  title?: (screen: NextScreen, row: unknown) => string | undefined
  /** A new one per request by default. */
  client?: () => QueryClient
}

type NextPage = {
  Page: (props: NextPageProps) => Promise<ReactNode>
  /** Shares the page's fetch. */
  generateMetadata: (props: NextPageProps) => Promise<NextMetadata>
}

/**
 * For an optional catch-all: the nav's resources' screens and its own pages. An unknown path or record is
 * `notFound()`; the bare root redirects to the first page. With `app` (`defineApp`), its tenant and services unless
 * `options` name their own.
 */
declare function navPage<Route>(nav: Nav<Route>, options: NextPageOptions<NavPlace>): NextPage

/** Without `screen` it reads the screen from a catch-all's segments; with it, the record's id from the `id` param. */
declare function resourcePage(
  resource: AnyResource,
  options: NextPageOptions & {
    screen?: ScreenKind
  },
): NextPage

type PrefetchOptions = {
  session?: Session | undefined
  /** The resource's own by default. */
  service?: AnyService | undefined
  /** By resource key, for related resources; their own otherwise. */
  services?: Readonly<Record<string, AnyService>> | undefined
  search?: string
  /** Must match the client screen's, so both ask for the same page. */
  view?: ViewOptions<unknown> | undefined
  /** With the tenant's `field`, a row of another tenant the service returned is kept out, as a row rule's would be. */
  tenant?: AnyTenant | undefined
}

type PrefetchResult = {
  row?: unknown
  /** The service answered `ServiceErrorKind.notFound`. */
  notFound: boolean
  /** The resource's `can` refuses the record to the session (the service did, or the row rule): nothing of it was kept. */
  forbidden?: true
}

/**
 * Fetches under the keys the blocks read. A failed list stays out for the client to show; a missing record is
 * `notFound`; a screen the session may not see fetches nothing.
 */
declare function prefetchScreen(
  client: QueryClient,
  screen: NextScreen,
  options?: PrefetchOptions,
): Promise<PrefetchResult>

type SessionGuardOptions = {
  /** `/sign-in` by default. */
  signIn?: string
  /** Where signing in goes without a `next`: `/` by default. */
  home?: string
}

type SessionGuard<S> = {
  /** The session, or a redirect to the sign-in page with `next` set to `path`. */
  requireSession(path: string): Promise<S>
  /**
   * For the sign-in page: redirects a signed-in person to `next` or `home`, and otherwise resolves with where signing
   * in should go. `next` never leaves the app's origin.
   */
  signInPage(searchParams: SearchParams | Promise<SearchParams>): Promise<string>
}

/** A session with a user. */
declare function isSignedIn(session: Session | null | undefined): boolean

declare function nextSessionGuard<S extends Session>(
  getSession: () => Promise<S | undefined>,
  options?: SessionGuardOptions,
): SessionGuard<S>

type NextRequestScope = {
  cookies: Awaited<ReturnType<typeof cookies>>
  headers: Awaited<ReturnType<typeof headers>>
}

/** `read` runs once per request; it returns `undefined` for nobody. */
declare function nextSession<User>(
  read: (request: NextRequestScope) => Session<User> | undefined | Promise<Session<User> | undefined>,
): () => Promise<Session<User> | undefined>

type CookieSettings = {
  readonly id: string
  fromCookies(cookies: CookieReader): unknown
}

/** Reads the request's cookies, by settings id; settings stored elsewhere than cookies read as their defaults. */
declare function readSettings(...settings: readonly CookieSettings[]): Promise<Record<string, unknown>>

type RequestTenantOptions = {
  /** The route's params: with a path location the tenant is the `param` segment (`app/t/[tenant]/…`). */
  params?: RouteParams | undefined
  /** `tenant` by default. */
  param?: string | undefined
  /** A route handler's request; a server component reads the request's headers. */
  request?: Request | undefined
  /** With `TenantLocation.session`, the session whose tenant it is. */
  session?: Session | undefined
}

/**
 * The tenant a server render or route is for: the route's `[tenant]` param (or the URL's segment) with a path
 * location, the host's label with a subdomain one, and the session's (else the location's cookie or header) with
 * `TenantLocation.session`. `undefined` when it names none or an id that can't be one.
 */
declare function requestTenant(tenant: AnyTenant, options?: RequestTenantOptions): Promise<string | undefined>

/**
 * `session` in tenant `id` once the tenant's `member` (else its `list`) says the session belongs to it; `null` when
 * it doesn't, which a page answers with `notFound()` and a route with a 404, so another tenant's existence stays
 * unknown. Without an id the session is returned as it is.
 */
declare function tenantSession<S extends Session>(
  tenant: AnyTenant,
  session: S | undefined,
  id: string | undefined,
  signal?: AbortSignal,
): Promise<S | undefined | null>
```

<!-- /reference -->

## 17. Registry blocks

The npm package is headless. The screens are registry items, copied into the project with `shadcn add @eskais/<item>` like the rest of Eskais UI, so each app can change them. Each block takes a resource, an action, a manifest or another `define…`, reads the `DataLayer` (session, router, language, error policy), wraps Eskais UI components, and exposes its operations to agents through UI SDK. An operation an agent can't run fails with why; a destructive one carries `data-agent-confirm`.

### 17.1 Resource blocks

| Item                    | Exports                                                            | Renders                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resource-page`         | `ResourcePage`                                                     | A resource's whole screen: header with New and import, scopes as tabs with counts, `ResourceTable` (`ResourceList` on narrow screens), create and edit forms                                                                 |
| `resource-table`        | `ResourceTable`                                                    | `ServerDataTable` with the resource's columns, search, filters, a view kept in the URL, cells that edit in place, "N new rows", and, when asked, saved views, a columns menu, export, row and bulk actions                   |
| `resource-list`         | `ResourceList`                                                     | `ServerList` of `ListItem` cards from the columns' `mobile` slots, loading as it scrolls                                                                                                                                     |
| `resource-board`        | `ResourceBoard`                                                    | A `defineBoard` on `Board`: the table's search, filters and saved views when declared, columns with counts and WIP limits, cards that open the record, keyboard moves saved at once and reverted on failure, its agent group |
| `resource-dashboard`    | `ResourceDashboard`                                                | A `defineDashboard`: stat tiles with change and target, bar and line charts in the series tokens, each linked to its filtered list; agents read the values                                                                   |
| `resource-form`         | `ResourceForm`, `ResourceQuickCreate`                              | Create or edit a record inline, in a dialog or a drawer, with server errors on their fields, a draft, and the conflict dialog or alert; the record's values to a role that can't edit                                        |
| `resource-record`       | `ResourceRecord`                                                   | A record's values formatted as its columns show them, in cards of description lists, without a form                                                                                                                          |
| `resource-action-form`  | `ActionForm`, `ActionFormDialog`                                   | A form bound to a `defineAction` with `input`: the server's field errors on their fields, a partial answer with a retry, the success sentence                                                                                |
| `resource-combobox`     | `ResourceCombobox`                                                 | `ServerCombobox` searched on the server, each option the record's title, with "Create “x”"                                                                                                                                   |
| `resource-detail`       | `ResourceDetail`                                                   | A record's page: title and status, its actions as buttons, or the first and Edit with the rest in a menu, delete behind a destructive confirmation, sections, tabs (its `hasMany` ones too), audit                           |
| `resource-screen`       | `ResourceScreen`                                                   | The screens beside the list, by the path: the record's page, its edit form and the form for a new one, with their missing, forbidden and failed states                                                                       |
| `resource-related-list` | `RelatedList`                                                      | The first few records of a resource that match a filter, under a heading, each a link to its page                                                                                                                            |
| `resource-own-screen`   | `ResourceOwnScreen`                                                | A component of the app's in place of a resource's screen, with the record's loading, missing and forbidden states                                                                                                            |
| `fields`                | `text`, `number`, `money`, `date`, `choice`, `relation`…           | The field functions: each brings its cell, its control and its filter                                                                                                                                                        |
| `resource-actions`      | `ResourceActionButton`, `ResourceActionAgent`                      | Any `defineAction` as a button, behind a `ConfirmDialog` or an `ActionFormDialog`, with a toast and Undo; its agent group                                                                                                    |
| `resource-audit-log`    | `ResourceAuditLog`                                                 | A `defineAudit` log, newest first: who did what and how it ended, filtered by outcome, people or agents and a search, with secrets hidden                                                                                    |
| `resource-status`       | `ResourceStatus`, `ValueBadge`                                     | A `defineWorkflow` record's state as a pill and the transitions leaving it as buttons or a menu, each with its dialog; one `defineValues` value as a pill                                                                    |
| `resource-import`       | `ResourceImport`                                                   | The four import steps of a `defineImport`: file and sheet, columns, preview with errors, run with progress and cancel                                                                                                        |
| `resource-upload`       | `ResourceUpload`                                                   | A `defineUpload` field: drop zone and picker, each file's progress with Cancel, Retry and Remove, stored and refused files                                                                                                   |
| `resource-conflict`     | `ResourceConflictDialog`, `ConflictAlert`, `ResourceConflictAlert` | An `EditConflict`: each differing field with yours, theirs and the original, keep mine, take theirs or merge; or one alert with Reload and Save anyway                                                                       |
| `resource-history`      | `ResourceHistory`, `ResourceHistoryDialog`                         | A record's revisions from `audit.history`, newest first, each opening to the fields it changed; Load more; the row action's dialog and the record page's History tab                                                         |
| `resource-flow`         | `ResourceFlow`                                                     | A `defineFlow` wizard: progress list, one step's fields at a time, Back and Next                                                                                                                                             |
| `resource-consent`      | `ConsentField`, `ConsentCheckbox`                                  | A `defineConsent` checkbox with the document's link inside the catalog's sentence                                                                                                                                            |
| `resource-routes`       | `resourceRoute`, `resourceRoutes`, `tanstackRoutes`                | TanStack Router routes with real paths for each resource's screens                                                                                                                                                           |
| `resource-kit`          | shared                                                             | What the resource blocks share: a resource's `PageSource` with the session, its filters, cells, the view select and agents                                                                                                   |

Main props:

```tsx
<ResourcePage
  resource={customers}
  form={ResourceFormMode.drawer}
  detail={ResourceDetailMode.page}
  baseFilter={{ status: CustomerStatus.active }}
  rowActions={[blockCustomer]}
  bulkActions={[blockCustomer]}
  importer={customerImport}
  exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }}
  refresh={{ interval: 20_000 }}
/>

<ResourceTable resource={orders} filter={{ customerId: customer.id }} columns={["number", "total", "status"]} />

<ResourceForm resource={customers} id={id} mode={ResourceFormMode.dialog} trigger={<Button>Edit</Button>} fields={["name", "email"]} />

<ResourceCombobox resource={countries} value={countryId} onValueChange={setCountryId} create={CreateMode.form} />

<ResourceDetail
  resource={customers}
  id={id}
  sections={[{ title: "Contact", fields: ["email", "country"] }]}
  tabs={[{ id: "notes", label: "Notes", content: (row) => <Notes customer={row} /> }]}
/>

<ResourceActionButton action={markOrderPaid} on={order} />

<ResourceImport importer={customerImport} onSuccess={(summary) => announce(summary.created)} />
```

- `ResourcePage`: `form` is where create and edit happen (`ResourceFormMode.dialog` by default, `drawer`, `page`, or `false`); `detail` is what opening a row does (the record's page by default, `false` edits it, and with `form={false}` too rows don't open). `inlineActions` puts each row's actions in the row as buttons, for a resource with no page per record. A page shows its heading, the search, the declared filters, the table and its pages; everything else shows when declared: `rowActions` (the app's, and `ResourceAction.update`, `.remove` or `.history` by their verb), `bulkActions` (the app's and `ResourceAction.remove`), `exporter` (`true` for CSV, `{ formats }` for a menu, or a `defineExport`), `columnMenu`, `savedViews` (on by default when the view declares `presets`) and `toolbar` (a bar of your own above the table). New, Edit and Delete show when the service writes and `can` doesn't answer `Hidden`: Edit and Delete on the record's page, or in the row's menu when rows open none. `narrow` is what narrow screens show: `NarrowLayout.cards` (a `ResourceList`, the default) or `NarrowLayout.table`, the table scrolling sideways inside its own area. `importer` adds "Import file" ("Import CSV" when it takes CSV only). `view` takes a `defineView` or its options; `scopes`, `title`, `description`, `eyebrow` and `headerActions` fill the header.
- `ResourceTable`: `view`, `filter` (fixed, for master–detail), `columns` (the fields' keys), `rowActions` (`false` for no menu), `bulkActions`, `selection`, `onRowOpen` (the record's page by default, `paths.record(row)`, on a press anywhere on the row but a control, or Enter; `false` for a resource with no page per record), `onRowEdit`, `inlineActions` (the row's edit, actions and delete as buttons in a group named "Actions for …", not a menu), `columnMenu`, `savedViews`, `exporter`, `toolbar` (a bar of your own above the table), a create button of your own at the end of the filters' row, `pageSize`, `refresh`, and `labels` over `ServerDataTable`'s. Its page links' `page(page, pageCount)` label can say "Page 2 of 16". A bound resource (`tasks.at(7)`) lists only its parent's rows. A column with `editable: true` edits in place: text, email, number and currency fields on `InlineEdit`, select, radio, date and `relation` fields through the form's own picker. Enter or F2 opens it, Escape leaves it as it was, and a save refused by the server puts the value back with the reason; a field that is `readOnly` or a session without `update` shows the value alone.
- `ResourceBoard`: `board`, `view`, `filter`, `card(row)` (the card's content; the board's `card` columns by default), `onCardOpen` (the record's page by default), `filterUi` (`none` by default; `chips`, `search` or `bar` for the search and filters), `savedViews` (by default when the view declares `presets`), `toolbar` (controls of your own) and `labels` over the catalog's `board` texts.
- `ResourceList`: `view`, `filter`, `item(row)` (`{ title, description, meta, status, avatar }`; the columns' `mobile` slots by default), `onItemOpen`, `savedViews`.
- `ResourceCombobox`: `value`/`onValueChange` (an id, or ids with `multiple`), `filter`, `placeholder`, `labels`. `all` offers every row of a small resource in a `Select` (`useResourceOptions`) instead of searching the server. `create` (`true` or `CreateMode.text`) creates from the typed text at once, in the resource's `titleField` unless a function prop builds the values from the text; `CreateMode.form` opens a quick-create form, from a `ResourceForm` or under `ResourceQuickCreate`. Either asks the session's `create` first, and the new record is chosen. `controller` and `onOpenChange` open it from your own code.
- `ResourceForm`: without `id` it creates; `defaults`, `mode` (`ResourceFormMode.inline` by default), `trigger`, `open`/`onOpenChange`, `fields`, `layout` (`FormLayout.stack` by default, or `FormLayout.grid`), `draft` (on by default: a warning before changes are lost and a draft to restore), `onSaved`, `onCancel`. A conflicting save opens `ResourceConflictDialog`, or `ResourceConflictAlert` with `conflict={ConflictMode.alert}` (and `saveAnyway`). The submit button and the toast come from the resource's `form` or the catalog's `submit` and `success`. An inline edit the session may not make shows the reason and `ResourceRecord` instead of the form; `refused={RefusedEdit.form}` keeps the form with its fields off.
- `ActionForm`: `action`, `on`, `defaults`, `fields` (keys of the input schema's fields) or `children`, `labels={{ submit }}`, `partial`, `values`, `onSuccess` (`{ action, id, result, is }`, as every `onSuccess` of an action), `onError` (`{ action, id, error }`), `resetOnDone`, `label`. `ActionFormDialog` takes `trigger`, `open`/`onOpenChange`, `title`, `description` and `onSuccess(result, message)` (a toast by default) instead of `label` and `resetOnDone`. Agents use the group named by the action's label: `submit(values)` fills the form and submits it, failing the step with the field errors, and `retry()` goes on after a partial answer; both refuse with the reason when the action isn't allowed.
- `ResourceRecord`: `resource`, `row`, `fields` or `sections` (`{ id, title?, fields? , content? }`).
- `ResourceDetail`: `id`, `actions`, `subtitle` (a field under the heading), `sections` (`{ title?, fields }` or `{ title?, content(row) }`), `after(row)` (below the values and relations), `tabs` (`{ id, label, content(row) }`, before the resource's `detail` tabs and its `hasMany` ones), `onEdit`, `onRemoved`, `headingLevel`, `editable`. The first action is the main button, or Edit while it can't run on the record; with more than three, Edit and Delete included, the rest go in a "More actions" menu, the destructive ones last. With tabs and no `sections`, the facts go in the side column; a single tab is a section under its own heading. A record that doesn't exist and one the session can't see get states of their own. `editable` (the resource's `detail.editable` by default) shows the record's edit form in place of its values, with the actions, delete, history and tabs around it, for a session that may update it; one that can't sees the values. A `lines` field is a table of its own fields, each as its type and options say.
- `ResourceScreen`: `screen` and `id` (the router's path by default), `detail` (`ResourceDetail`'s props), `onCreated` (opens the new record by default) and `screens` (the app's own components in place of these).
- `RelatedList`: `resource`, `title`, `filter`, `size`, `headingLevel`.
- `ResourceActionButton`: `action`, `on`, `variant`, `size`, `open`/`onOpenChange`, `onSuccess`, `onError`, `hideTrigger`. Off with the reason in its tooltip when the action isn't allowed. Agents run an action through the group named by its id: `run({ target, input })`, `target` being `{ id }`, `{ ids }`, `"selection"` (on a detail page, its record) or, for a global action, nothing. A run without a row, with the row outside `target` or with an id no record has fails the step with why, and the step ends once the action has run.
- `ResourceImport`: `importer`, `trigger`, `onSuccess(summary)`.
- `ResourceUpload`: `upload`, `value`, `onValueChange`, `label` (names the group for people and agents), `multiple` (from the upload's `maxFiles` by default), `image`, `disabled`. Agents `cancel`, `retry` and `remove` a file by id or name.
- `ResourceFlow`: `flow`, `label`, `steps` (each step's fields by its id), `completed`, `progressKey` (one person's progress apart from another's), `headingLevel`. Agents `next`, `back`, `goTo` and `complete`; a move that doesn't happen fails with why.
- `ConsentField`: `consent`, `name`, `description`, `showVersion`; it submits `{ document, version, acceptedAt }`, and a required one refuses to submit unchecked.
- `ResourceScreen`: `resource`, `detail` (`ResourceDetail`'s props), `onCreated`. `RelatedList`: `resource`, `title`, `filter`, `size`, `headingLevel`.
- `resourceRoute.list(resource)`, `.create`, `.detail` and `.edit` are the options of a TanStack Router file route (`/customers/$id` takes `resourceRoute.detail(customers)`); `resourceRoutes(resource, { parent })` makes the code-based routes, and `tanstackRoutes({ parent })` is the builder `defineNav({ routes })` takes. The `app-sdk routes` command writes the file routes for each resource.

### 17.2 Navigation blocks

| Item                | Exports                                                           | Renders                                                                                                           |
| ------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `nav-shell`         | `NavShell`                                                        | `Shell` from the manifest: sidebar groups with favourites, live counts, the mobile bar, the palette, the dialogs  |
| `nav-command`       | `NavCommand`, `NavCommandGroups`, `NavShortcuts`, `useNavCommand` | The app's ⌘K palette: favourites, recents, every page, global actions, commands, records, shortcuts               |
| `nav-breadcrumb`    | `NavBreadcrumb`                                                   | The trail to the current page, with a record's title where the path has its id                                    |
| `nav-screen`        | `NavScreen`, `NavGuard`, `NavForbidden`, `NavNotFound`            | The current path's screen for one catch-all route; a guard for pages of your own                                  |
| `nav-dialogs`       | `NavDialogs`                                                      | `useDialogs`' confirms, alerts and prompts with `AlertDialog` parts, one at a time                                |
| `nav-jobs`          | `NavJobs`                                                         | `defineJob` runs in a popover: progress, Cancel, Download, Dismiss, a toast when one ends                         |
| `nav-idle-timeout`  | `NavIdleTimeout`                                                  | The idle warning with its countdown, "Stay signed in" and "Sign out"                                              |
| `nav-settings`      | `NavSettings`                                                     | A `defineSettings` screen with the resource form's fields                                                         |
| `nav-notifications` | `NavNotifications`, `NotificationsPage`                           | A `defineNotifications` bell: unseen badge, Inbox and Archived, kind actions, read, archive, snooze, mute, toasts |
| `nav-locale`        | `NavLocale`                                                       | The app's languages in a select, each named in itself; choosing one switches the app without a reload             |

```tsx
<NavShell
  nav={routed}
  brand={<Logo />}
  actions={
    <>
      <NavLocale />
      <NavJobs jobs={jobs} />
    </>
  }
  documentTitle={false}
>
  <NavBreadcrumb nav={routed} />
  <NavScreen nav={nav} lists={{ customers: <CustomersList /> }} />
  <NavIdleTimeout after={15 * 60_000} warnFor={60_000} onIdle={signOut} />
</NavShell>
```

- `NavShell` takes `Shell`'s props (but its routes, groups and palette, which come from `nav`), plus `actions`, `commands` (global actions and `defineCommand` commands for the palette), `search` (a `defineSearch`: records in the same palette), `account`, and `documentTitle` (`false` where the framework titles pages, as Next.js metadata does). It registers the manifest's shortcuts and renders `NavDialogs`. Agents `navigate`, `pin` and `unpin` by item id and read `pages` through the "Pages" group.
- `NavCommand` is the same palette for an app without `NavShell`: `nav`, `actions`, `commands`, `search`, `trigger`, `shortcut` (`"mod+k"`; none by default), `title`, `placeholder`, and `shortcuts` (registers the pages', actions' and commands' keys; true by default, leave it off beside a `NavShell`). An entry that can't run is off and says why; one that confirms or takes input opens its dialog; records come grouped by resource and open their page. Agents `search(text)` and `run(value)` through "Command palette" and read the matches as `entries`; what asks first is under "Commands that need approval", with a person's say-so.
- `NavBreadcrumb`: `nav`, `className`.
- `NavScreen`: `nav`, `form` (`ResourceFormMode.page` by default), `fallback` for a path no resource has (`NavNotFound`, the catalog's `notFoundPage` heading, by default), `forbidden(reason)` for a screen the session may not open (`NavForbidden` by default), and `lists`, a list screen of your own by resource key. `NavGuard` wraps a page of your own (`/settings`) with the same check. `NavNotFound` takes `title` and `description`, or `resource` for a record's page (the catalog's `notFound`, or `resources.<key>.notFound`); `NavForbidden` takes `title` and `reason`.
- `NavJobs`: `jobs` (keep the array stable), `notify` (a toast when a run ends; true by default). Agents cancel or dismiss a run by its label.
- `NavIdleTimeout` takes `IdleTimeoutOptions` (`after`, `warnFor`, `crossTab`, `onIdle`…) or `timeout`, a `createIdleTimeout` of yours. "Sign out" carries `data-agent-confirm`.
- `NavNotifications`: `notifications`, `href` (the page, linked at the foot), `toasts` (true by default), `size`. Opening it marks what it shows seen. Agents `open`, `markRead`, `markAllRead`, `archive`, `snooze`, `runAction` and `mute` by id or title; a destructive kind action needs a person. `NotificationsPage`: `notifications`, `size`, `filters` (`NotificationsFilter.unread`, `NotificationsFilter.kind`; none by default), `selection` (a checkbox per notification and its bulk acts; off by default).
- `NavSettings`: `settings`, `fields`, `layout`. App-wide settings the session may not change are read-only with the reason; agents read `values()` and `set({ … })`.
- `NavLocale`: `label` (the catalog's `language.label` by default), `size`. Under a `LocaleProvider` given `app.locales` or a `DataLayer` given an app with `locales`, in `NavShell`'s `actions` or anywhere; agents `set("es")` by code or name, and a language the app doesn't ship fails with why.

### 17.3 Navigation in a shell of your own

`defineNav` doesn't need `NavShell`. A layout of the app's keeps the manifest and reads from it:

- the breadcrumb: `NavBreadcrumb nav={nav}` (the `nav-breadcrumb` item needs only `breadcrumb`), or `nav.trail(pathname)`, each entry with its `label`, `to`, and the `record` or `screen` it stands for;
- the document title: `useDocumentTitle(nav, pathname)`, or `nav.documentTitle(pathname, locale)`; `defineNav({ title })` words it from the trail;
- the current page and the menu: `useNav(nav)` attaches the nav to the `DataLayer`'s router and session while mounted and gives `router`, `location`, `current`, `trail`, `items` (only those the session may open) and `navigate(id)`; outside React, `nav.attach({ router, session })` does the same;
- whether a path may open: `nav.checkPath(pathname, { session })`, or `NavGuard` around a page;
- the palette and the shortcuts: `NavCommand nav={nav}` on its own.

```tsx
const { location, current, items } = useNav(nav)
const { locale } = useLocale()
useDocumentTitle(nav, location.pathname)
// items.map((item) => <Link href={item.to}>{resolveText(item.label, locale)}</Link>), with aria-current on `current`
```

## 18. A complete back office

Customers and their orders on Next.js, with the shape `apps/next-example` uses: shared definitions, a route handler per resource, one catch-all page, and the client providers. Every name below is real; the comments in the file paths are the only thing that isn't code.

### 18.1 Definitions, shared by server and browser

```ts
// admin/resources.ts
import {
  defineBulkAction,
  defineResource,
  defineValues,
  Filter,
  hasMany,
  Idempotency,
  MobileSlot,
  restService,
  SortDirection,
  TextFormat,
} from "@eskais/app-sdk"
import { defineImport, ImportMode } from "@eskais/app-sdk/files"

import { choice, datetime, money, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const customerStatus = defineValues({
  active: { label: "Active", tone: Tone.success },
  blocked: { label: "Blocked", tone: Tone.destructive },
})

export const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.success },
  cancelled: "Cancelled",
})

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService("/api/customers", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.email,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    email: text({
      label: "Email",
      format: TextFormat.email,
      required: true,
      column: { mobile: MobileSlot.description },
    }),
    status: choice(customerStatus, { label: "Status", filter: true }),
    createdAt: datetime({ label: "Since", relative: true, readOnly: true, sortable: true }),
  },
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  can: {
    remove: ({ row }) =>
      row?.status !== customerStatus.values.active || { allowed: false, reason: "Block the customer first." },
  },
})

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders", { batch: true }),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true }),
    customer: relation(() => customers, {
      label: "Customer",
      show: "name",
      input: "customerId",
      required: true,
      filter: true,
      column: { mobile: MobileSlot.description },
    }),
    total: money({ label: "Total", required: true, min: 0, sortable: true }),
    status: choice(orderStatus, { label: "Status", filter: Filter.multiple }),
    placedAt: datetime({ label: "Placed", readOnly: true, sortable: true }),
  },
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  actions: () => [markOrderPaid],
  refresh: { interval: 20_000, onFocus: true },
})

export const markOrderPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  can: ({ row }) =>
    row === undefined ||
    row.status === orderStatus.values.pending || { allowed: false, reason: "Only a pending order." },
  each: (row, _input, context) => orders.service.update(row.id, { status: orderStatus.values.paid }, context),
  optimistic: (row) => ({ ...row, status: orderStatus.values.paid }),
  success: "Marked as paid.",
})

export const customerImport = defineImport(customers, { mode: ImportMode.upsert, key: "email" })
```

```ts
// admin/nav.ts
import { count, defineNav, navItem } from "@eskais/app-sdk"

export const nav = defineNav({
  items: [
    {
      group: "sales",
      label: "Sales",
      items: [
        navItem(customers, { shortcut: "g c" }),
        navItem(orders, { shortcut: "g o", badge: count(orders, { status: [orderStatus.values.pending] }) }),
      ],
    },
  ],
})
```

The manifest has no router: it loads on the server too, and the browser binds it to the `DataLayer`'s router with `useRoutedNav`.

```ts
// admin/session.ts
import { nextSession } from "@eskais/app-sdk/next/server"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await userOfToken(cookies.get("session")?.value)
  return user ? app.as(user) : undefined
})
```

### 18.2 Server: route handlers and the page

```ts
// app/api/orders/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orders, {
  service: backend.orders,
  session: getSession,
})
```

```tsx
// app/(admin)/[[...path]]/page.tsx
import { defineLocale } from "@eskais/app-sdk"
import { navPage } from "@eskais/app-sdk/next/server"
import en from "@eskais/app-sdk/locales/en.json"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: backend,
  locale: defineLocale("en", { base: en }),
})

export default page.Page
export const generateMetadata = page.generateMetadata
```

`backend` holds the services that answer on the server, by resource key: the database, called directly, where the browser goes through `/api/…`.

### 18.3 Client: providers and the screen

```tsx
// admin/providers.tsx
"use client"

import { defineLocale } from "@eskais/app-sdk"
import { localPreferences } from "@eskais/app-sdk/settings"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import en from "@eskais/app-sdk/locales/en.json"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { ToastStack } from "@/components/ui/toast"

const locale = defineLocale("en", { base: en })
const preferences = localPreferences("backoffice")

function AdminShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell nav={routed} brand={<span className="text-title-sm">Backoffice</span>} documentTitle={false}>
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children}
      </div>
    </NavShell>
  )
}

export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  return (
    <DataLayer app={app} user={user} router={router} locale={locale} preferences={preferences}>
      <AdminShell>{children}</AdminShell>
      <ToastStack />
    </DataLayer>
  )
}
```

```tsx
// admin/screen.tsx
"use client"

import { FileFormat } from "@eskais/app-sdk/files"
import { ResourceFormMode } from "@eskais/app-sdk"

import { NavScreen } from "@/components/ui/nav-screen"
import { ResourcePage } from "@/components/ui/resource-page"

const spreadsheets = { formats: [FileFormat.csv, FileFormat.xlsx] }

export function AdminScreen() {
  return (
    <NavScreen
      nav={nav}
      lists={{
        customers: (
          <ResourcePage
            resource={customers}
            form={ResourceFormMode.page}
            importer={customerImport}
            exporter={spreadsheets}
            savedViews
          />
        ),
      }}
    />
  )
}
```

`app/(admin)/layout.tsx` reads the session and renders `AdminProviders` around the page. What this gives:

- `/customers`, `/customers/new`, `/customers/7`, `/customers/7/edit` and `/customers/7/orders`, server-rendered with their data and hydrated without a second request; an unknown path or record is a 404.
- Lists with search, filters, sorting, saved views in this browser, Excel import and export, and new orders waiting behind "N new rows" as the list polls every 20 s.
- "Mark paid" on order rows, in bulk and for agents, off with its reason on an order that isn't pending, shown at once and put back if it fails.
- Deleting an active customer refused with "Block the customer first." in the buttons, the palette and an agent's step.
- Creating an order sends one `Idempotency-Key`, so a retry after a network failure doesn't create it twice.

### 18.4 One definition: `defineApp`

`defineApp` gathers what the app defines in one object, with no React in it, so a test, an agent, the server and the CLI read the same app. Every key is optional: `defineApp()` is an open app, and an app adopting App SDK piece by piece adds keys as it goes. Every definition keeps working on its own. The `DataLayer` takes it as `app`, `navPage`, `resourcePage` and `resourceHandler` read it when given, and `app-sdk check` checks it.

```ts
// admin/app.ts
import { defineApp, MoneyUnits } from "@eskais/app-sdk"

export const app = defineApp({
  resources: [customers, orders, countries],
  actions: [exportAll],
  permissions: Permission,
  me: () => api.me(),
  tenant: workspaces,
  shared: [countries],
  locales: [english, spanish],
  money: { currency: "EUR", units: MoneyUnits.minor },
  services: backend,
})
```

| Option        | Means                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `resources`   | every resource of the app                                                                                                                  |
| `actions`     | actions of no resource, and any other the app runs; each resource's own `actions` join them in `app.actions`                               |
| `permissions` | the permission names `GET /me` sends, as an `as const` object: `has` in every `can` takes them ([5.3](#53-who-may-permissions-me-and-can)) |
| `me`          | `() => api.me()`: the signed-in person with their `permissions`; the `DataLayer` reads it when given no `user`                             |
| `tenant`      | the `defineTenant` result: every resource is the tenant's, unless `shared` lists it                                                        |
| `shared`      | resources every tenant reads alike, whose requests carry no tenant                                                                         |
| `locales`     | the languages, the default first; `localeChoice` says how a person's is detected, kept and reported                                        |
| `money`       | `{ currency, units }`: how the backend keeps amounts, for every `money` field ([8.10](#810-money-currencies-and-minor-units))              |
| `audit`       | `defineAudit`: every run as someone is recorded                                                                                            |
| `services`    | the server's services by resource key (the database instead of the browser's REST service); the resources' own otherwise                   |

`app.as(user)` is the app acting for `user` (`null` is anonymous): a session with `check(what, { on })` and `run(what, { on, input })`, where `what` is an action or a resource's verbs (`["update", orders]`). `check` is synchronous and takes the rows it decides on, never ids; `run` takes ids too and reads their rows first. `app.as(user, { agent })` is that user's agent, never allowed more than its person. The same user object gives the same actor, so a render can call it; the `DataLayer` does, with its `user`.

```ts
const ana = app.as(user)
ana.check(markPaid, { on: order }) // a Decision
await ana.run(markPaid, { on: order.id }) // checked, run, recorded in the app's audit
ana.check(["remove", customers], { on: customer })
```

`navPage(nav, { app, … })` reads the app's `tenant` and `services` unless the options name their own; `resourcePage(resource, { app })` does the same. `resourceHandler(resource, { app })` takes `app.serviceOf(resource)`, the app's tenant unless `shared` lists the resource, and its languages:

```tsx
// app/api/orders/[[...id]]/route.ts
export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orders, { app, session: getSession })

// app/(admin)/[[...path]]/page.tsx
const page = navPage(nav, { app, render: () => <AdminScreen />, session: getSession })
```

`restService(base, { tenant })` (and so `springService`) says how it sends the tenant in `capabilities.tenant`, the `TenantTransport` it uses.

<!-- reference . app -->

```ts
/** A row, its id, rows or ids for a bulk run, or nothing for a global action or a header button. */
type On = unknown

/** An action, or a resource's verbs: `refund`, `["update", orders]`, `[["update", "remove"], orders]`. */
type Checked = AnyAction | Verbs

type CheckOptions = {
  /** The row, its id, rows or ids; nothing for a global action. */
  on?: On
}

type ActorRunOptions = CheckOptions & {
  /** What the action runs with, parsed by its schema. */
  input?: unknown
  signal?: AbortSignal | undefined
  /**
   * `false` runs it without the checks: a script or a seed. The input is still parsed, and the audit records the run
   * as unchecked.
   */
  check?: false | undefined
  /** The same on every retry of one run, for an `Idempotency.key` action: a new one per run by default. */
  idempotencyKey?: string | undefined
}

/** The agent that acts for the person: never more than its person, `grant` narrowing it further. */
type AppAgent = AgentIdentity & {
  grant?: AgentPermissions | undefined
}

type AsOptions = {
  agent?: AppAgent | undefined
  /** The active tenant's id: every request and cached read is scoped to it. */
  tenant?: string | undefined
  /** This person's bearer token, over the app's `token`: a server's, from the request it answers. */
  token?: (() => Promise<string | undefined>) | undefined
}

/** Someone the app acts as: the session, with the verbs that decide and run as them. */
type AppActor<User = unknown> = Session<User> & {
  readonly kind: ActorKind
  /**
   * What `can` answers for `what` on the rows in `on`: a `Decision`, never a throw. It decides on the rows it's given:
   * advisory, for the screen, since the server decides every call again.
   */
  check<What extends Checked>(what: What, options?: CheckRowsFor<What>): Decision
  /**
   * The one way an action runs: input parsed (a field error sends nothing), checks, concurrency, the call, a 403 as the
   * server's decision, a 202 as pending, the audit entry. `what` is an action or a resource's `create`, `update` or
   * `remove`; ids in `on` are read first. Never rejects: `{ ok: true, value }`, or `{ ok: false, reason, message }`.
   */
  run<T, I, R, E extends string | number>(
    what: Action<T, I, R, E> & InputOptional<I>,
    options?: RunOptionsBase & {
      on?: TargetOf<NoInfer<T>>
      input?: undefined
    },
  ): Promise<ActionResult<R, E>>
  run<T, I, R, E extends string | number>(
    what: Action<T, I, R, E>,
    options: RunOptionsBase & {
      on?: TargetOf<NoInfer<T>>
      input: NoInfer<I>
    },
  ): Promise<ActionResult<R, E>>
  run<What extends Verbs>(
    what: What,
    options?: Omit<ActorRunOptions, "on"> & {
      on?: OnFor<What>
    },
  ): Promise<RunResult<What>>
  /** `run` that rejects with the failure, for App SDK's own parts. */
  readonly [actorAttempt]: {
    <T, I, R, E extends string | number>(what: Action<T, I, R, E>, options?: ActorRunOptions): Promise<R>
    <What extends Checked>(what: What, options?: ActorRunOptions): Promise<RunValue<What>>
  }
  /** What the app offers, as an agent reads it: the first 100, `text` finds the rest; with `on`, each one's decision. */
  describe(options?: DescribeOptions): Promise<AppDescription>
  readonly [actorOperations]: {
    readonly operations: readonly Operation[]
    read(operation: Operation, on: On, signal: AbortSignal): Promise<On>
  }
}

/** What `me.describe()` lists: one resource's, the ones a `text` matches, and with `on` each one's decision. */
type DescribeOptions = {
  /** A resource's key: its verbs and actions only. */
  resource?: string | undefined
  /** The row, its id, rows or ids: each operation comes with its decision for them. */
  on?: unknown
  /** Only operations whose id or label contains it, case ignored. */
  text?: string | undefined
  /** How many it lists: 100 by default; `text` finds the rest. */
  limit?: number | undefined
}

/** A resource's verb (`orders.update`) or an action (`orders.refund`), as an agent reads it. */
type DescribedOperation = {
  readonly id: string
  readonly label: string
  readonly resource?: string | undefined
  /** An action's `agent`: `ask` when the agent's person must say yes first. */
  readonly agent?: AgentPolicy | undefined
  /** Whether it takes an input. */
  readonly input: boolean
  /** With `on`: whether this actor may run it on those rows. */
  readonly decision?: Decision | undefined
}

type AppDescription = {
  readonly operations: readonly DescribedOperation[]
  /** How many matched, before `limit`. */
  readonly total: number
}

/** One step an agent asks for: an operation's id (`orders.refund`, `orders.update`), its rows or ids, its input. */
type AppStep = {
  readonly id: string
  readonly on?: unknown
  readonly input?: unknown
}

/**
 * Decides each step the agent asks for, in the shape UI SDK's `registerTools` gives its own, so one `allow` serves both:
 * `confirm` is set when a person must agree, and `true` answers for them.
 */
type AppToolsAllow = (
  step: {
    readonly ref: string
    readonly component: string
    readonly label?: string
    readonly action: string
    readonly args: readonly unknown[]
    readonly confirm?: string
  },
  context: {
    readonly signal: AbortSignal
  },
) => boolean | Promise<boolean>

type AppToolsOptions = {
  allow?: AppToolsAllow | undefined
}

/** A WebMCP tool: what `document.modelContext.registerTool` takes. */
type AppTool = {
  readonly name: string
  readonly description: string
  readonly inputSchema: Readonly<Record<string, unknown>>
  readonly annotations: {
    readonly readOnlyHint: boolean
  }
  execute(input: unknown): Promise<unknown>
}

type AppTools = {
  readonly tools: readonly AppTool[]
  /** Registers them where the browser has `document.modelContext`; the function it returns takes them away. */
  register(): () => void
}

/** What `app_run` answers: the result, or the decision that stopped the step. */
type AppStepResult =
  | {
      readonly ok: true
      readonly result: unknown
    }
  | {
      readonly ok: false
      readonly decision: Decision
    }

/**
 * The app's logic as two WebMCP tools beside UI SDK's: `app_describe` (what exists and, with `on`, what this agent may
 * do to those rows) and `app_run` (an `AppStep`: the result or the decision that stopped it). UI tools act on what's
 * on screen, these on the app's actions; one `allow` decides both. A step that needs a person's
 * confirmation asks `allow`, and without one answers `needs-approval`; an action kept from agents isn't there.
 */
declare function appTools(me: AppActor, options?: AppToolsOptions): AppTools

type AppProblem = {
  severity: ProblemSeverity
  code: AppProblemCode
  message: string
  resource?: string
  action?: string
  /** A nav item's id. */
  item?: string
  key?: string
  locales?: readonly string[]
  file?: string
  line?: number
  suggestion?: string
}

type CheckAppOptions = {
  /** The app's `defineNav(…)`: its items' resources must be the app's. */
  nav?: AnyNav | undefined
  /**
   * The modules with the words the app doesn't hold (settings, `defineValues`, `defineWords`, the languages) and the translations,
   * by file: `{ "es.ts": await import("./es") }`. `app-sdk check` finds them by itself.
   */
  modules?: WordModules | undefined
}

/**
 * What the app's definitions leave open: permissions, labels in every language, confirmations, the nav's resources
 * and the tenant's transport. Deterministic, with no I/O; `app-sdk check` adds the catalogs and the sources. An app
 * with no `permissions` is open by design, so only one that declares them is checked for gaps.
 */
declare function checkApp(app: AnyApp, options?: CheckAppOptions): AppProblem[]

type AppOptions<User = unknown> = {
  /** Names the app in reports: `app` by default. */
  id?: string
  resources?: readonly AnyResource[]
  /** Actions of no resource, and any other the app runs; each resource's own `actions` join them. */
  actions?: readonly AnyAction[]
  /** The languages the app ships, the default first: a `Locale`, or a code the package's English words. */
  locales?: readonly (Locale | string)[]
  /** How a person's language is detected and kept: `Accept-Language`, a cookie or a store, and what a switch calls. */
  localeChoice?: LocaleChoice
  /**
   * The permission names the backend sends in `GET /me`, as an `as const` object: `{ ordersRefund: "orders.refund" }`.
   * `can: ({ has }) => has(Permission.ordersRefund)` reads them; register them (`Register`) and `has` takes no other.
   */
  permissions?: Readonly<Record<string, string>>
  /**
   * The currency its money is in and the units the backend keeps it in, both or neither:
   * `{ currency: "EUR", units: MoneyUnits.minor }`. A field says its own with `money({ currency, currencyField, units })`.
   */
  money?: AppMoney
  /**
   * The signed-in person, as `GET /me` answers: `({ token }) => api.me(token)`, with their `permissions: string[]`.
   * The `DataLayer` reads it when it isn't given a `user`; `token` is the app's.
   */
  me?: (context: MeContext) => Promise<User>
  /**
   * The browser's one place for the signed-in person's bearer token, read before each call: every REST service of the
   * app and `me` send it as `Authorization: Bearer …`. `() => auth.getToken()`. A server gives its request's to
   * `app.as(user, { token })`.
   */
  token?: (() => Promise<string | undefined>) | undefined
  /** `defineAudit(…)`: every run as someone is recorded in it. */
  audit?: Audit
  /** The app's `defineTenant(…)`: every resource is the tenant's, unless `shared` lists it. */
  tenant?: AnyTenant
  /** Resources every tenant reads alike (countries, plans), whose requests carry no tenant. */
  shared?: readonly AnyResource[]
  /** The server's services by resource key (a database instead of the browser's REST service); the resources' own otherwise. */
  services?: Readonly<Record<string, AnyService>>
  /** For `app-sdk openapi`: what the backend serves beside the resources, `{ views: true, audit: "/v1/audit" }`. */
  endpoints?: OpenApiEndpoints
  /** For `app-sdk openapi`: the app's `defineThread`s, whose messages the backend serves. */
  threads?: readonly OpenApiThread[]
  /**
   * How a run's end shows when its action says nothing of its own: `{ success: { message, place }, error: { … } }`.
   * The catalog's `done` and `failed` as toasts by default.
   */
  feedback?: AppFeedback
}

/** What `me` gets: the app's bearer token, read for this call. */
type MeContext = {
  readonly token: string | undefined
}

/** One app's definitions together: what the screens, the agents, the tests and the CLI read. Nothing in it is React. */
type App<User = unknown> = {
  readonly id: string
  readonly options: AppOptions<User>
  readonly resources: readonly AnyResource[]
  /** `options.actions`, then each resource's, once each. */
  readonly actions: readonly AnyAction[]
  /** The languages, the default first; `undefined` when the app ships none (the package's English). */
  readonly locales: AppLocales | undefined
  /** The permission names it declares, by key. */
  readonly permissions: Readonly<Record<string, string>>
  /** Reads the signed-in person, when the app says how. */
  readonly me: ((context: MeContext) => Promise<User>) | undefined
  readonly audit: Audit | undefined
  readonly tenant: AnyTenant | undefined
  readonly services: Readonly<Record<string, AnyService>>
  readonly endpoints: OpenApiEndpoints
  readonly threads: readonly OpenApiThread[]
  readonly feedback: AppFeedback
  /**
   * `user` as the app acts for them: `null` is anonymous, decided like anyone else; `{ agent }` is the user's agent,
   * never allowed more than its person. The same user (by id, or the same object) and options give the same actor, so a
   * render can call it with a copy.
   */
  as(user: User | null, options?: AsOptions): AppActor<User>
  resource(key: string): AnyResource | undefined
  /** The server's service for `resource`: `services[resource.key]`, else its own. */
  serviceOf(resource: { readonly key: string; readonly service: AnyService }): AnyService
  /** Whether requests for `resource` belong to the active tenant: with a `tenant`, unless `shared` lists it. */
  tenantScoped(resource: { readonly key: string }): boolean
}

type AnyApp = App<any>

/** Every key is optional: an app adopting piece by piece defines what it has, and every definition keeps working alone. */
declare function defineApp<User = unknown>(
  options: AppOptions<User> & {
    locales: Languages
  },
): App<User> & {
  readonly locales: AppLocales
}
declare function defineApp<User = unknown>(options?: AppOptions<User>): App<User>
```

<!-- /reference -->

### 18.5 Checking the app: `app-sdk check`

`npx app-sdk check` checks an app built on App SDK, offline and deterministically, for CI. It imports the module that exports `defineApp(…)`: `--app <module>`, or the first of `app.ts`, `src/app.ts`, `lib/app.ts`, `src/lib/app.ts`, `admin/app.ts` and `src/admin/app.ts`; its `app` export (`--export <name>` for another), its default one or the first app it exports. The module is bundled before it's imported, as your app's bundler would do it: TypeScript, JSX, JSON, extensionless imports and the `paths` of `tsconfig.json` work, and packages are read from `node_modules`. Nothing is written to the project. Then it runs every check of `app-sdk i18n check`, and reads the sources (`--src`, the project by default, without tests). Errors exit with 1, and warnings too with `--strict`:

| Code                          | Severity      | Means                                                                                                                                                          |
| ----------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action-label`                | error         | an action's label key (`label: msg(…)`, or `resources.<resource>.actions.<id>`) some language lacks, or an action with neither: it shows its id                |
| `literal-label`               | warning       | an action's label, or a field's in an app with several languages, written as text, the same in every language                                                  |
| `nav-missing-resource`        | error         | a nav item for a resource `resources` lacks, or one that asks for a `ResourceAction` at a path no resource has                                                 |
| `destructive-without-confirm` | error/warning | an action whose id starts with a destructive verb (`delete`, `remove`, `purge`, `revoke`, `cancel`…) with neither `confirm` nor `undo`; `confirm: false` warns |
| `action-request`              | error         | an action with a `request` whose resource's service can't send one, or whose path names a placeholder neither the record nor the input has                     |
| `field-label`                 | error/warning | a field or column label (`resources.<key>.fields.<field>`, `fields.<field>`, or its `msg`) some language lacks; a warning when no language has it              |
| `unchecked-id`                | warning       | a record's id that is `data` with no schema: an address gives it as text, whatever its type says                                                               |
| `tenant-transport`            | error         | a tenant's resource whose service sends no tenant (`capabilities.tenant`): pass the tenant to its service, or list the resource in `shared`                    |
| `tenant-field`                | warning       | a tenant's resource with a server service that gets no tenant, and a tenant without the `field` `resourceHandler` filters by                                   |
| `tenant-undeclared`           | warning       | a service sends a tenant, and `defineApp` has none                                                                                                             |
| `raw-fetch`                   | error         | `fetch("/api…")` by hand outside a resource, as `eskais/data-through-resource` reports it, with the same escape hatch                                          |
| `app-module`                  | error         | the app module can't be found or imported, or exports no app                                                                                                   |

```sh
npx app-sdk check
npx app-sdk check --app src/admin/app.ts --src src --strict --json
```

`--json` prints `{ ok, errors, warnings, app, problems }`; a problem has its `severity`, `code`, `message` and `suggestion` and, as they apply, `resource`, `action`, `item` (a nav item's id), `key`, `locales`, `file` and `line`. The i18n problems are those of `i18n check`. The check changes no file: each finding needs a word, a rule or a decision only a person can give. In a test, `checkApp(app)` returns the definitions' problems, with no I/O:

```ts
import { checkApp } from "@eskais/app-sdk"
import { app } from "@/admin/app"

test("the app's definitions are complete", () => {
  expect(checkApp(app)).toEqual([])
})
```

### 18.6 Adopting it in an app that works: `app-sdk adopt`

`npx app-sdk adopt [<path>…]` reads a React project's own code (the paths given, the project by default; never tests, `server/` folders or route handlers, nor a file that already imports App SDK) and lists what an App SDK piece could replace. For each pattern it prints the places, the piece, and what replacing it cost in App SDK's adoption benchmark, where existing apps move onto App SDK one step at a time with their behaviour tests unchanged: the lines of the app's code it removed or added, the page bytes it added gzipped, and the DOM tests that could then move to `createAppTest` (`@eskais/app-sdk/testing`) with the test time that saved. `DataLayer` is paid once before any pattern. A step pays off when it removes more lines than it adds or costs no bytes; otherwise it "doesn't pay off yet". A pattern App SDK has no piece for is listed so it stays by hand.

| Pattern            | Found as                                                    | Replaced by                                                          |
| ------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------- |
| `fetchInEffect`    | a `useEffect` that fetches and sets state                   | `defineResource` + `useResourceList`                                 |
| `urlParams`        | `history.pushState`, `location.search`, `useSearchParams`   | `useView`                                                            |
| `handWrite`        | a `fetch` with `POST`, `PUT`, `PATCH` or `DELETE`           | `useResourceMutations`, or `defineAction` with a `request`           |
| `errorBody`        | an error body read after `!response.ok`                     | `defineErrors()`: the server's sentence shows where it gives one     |
| `optimisticUpdate` | `onMutate`, or a state set before a call and put back after | `useResourceMutations().update(…, { optimistic: true })`             |
| `queryHook`        | TanStack Query's query hooks, suspense and infinite too     | `defineResource` + `useResourceList`                                 |
| `mutationHook`     | TanStack Query's mutation hook                              | `defineAction` + `useAction`                                         |
| `bulkWrite`        | a request with many `ids`, `Promise.all` over a map         | `defineBulkAction(resource, { request })` or `{ batch }`             |
| `polling`          | `refetchInterval`, `setInterval`                            | `useResourceCount` or `useResourceList` with `refresh: { interval }` |
| `themeToggle`      | a `dark` class or `prefers-color-scheme` by hand            | `defineAppearance` + `NavAppearanceProvider`                         |
| `localDraft`       | form values kept in `localStorage`                          | `useDraft`                                                           |
| `inlinePermission` | a role compared around a control                            | `defineApp({ permissions, me })` + `can: ({ has }) => …`             |
| `etagRead`         | `If-None-Match` and a 304                                   | `defineQuery`, answering `QueryAnswer.unchanged` on a 304            |

```sh
npx app-sdk adopt
npx app-sdk adopt src --json
```

`--json` prints `{ measuredOn, files, adopted, floor, findings, total, paysOff }`: a finding has its `pattern`, `piece`, `places` (`file` and `line`), `cost` (`lines`, `gzip`, `raw` and `registryLines` added, `testsMoved`, `testMs` saved, and the `samples` it's the mean of) and `paysOff`. The scan reads text, not a syntax tree, so it can miss a pattern written another way or name one that isn't; its costs are the benchmark's means, for ordering the work. It never edits a file, and exits 0, or 2 on a usage error.

## 19. Design decisions

1. **Name.** `@eskais/app-sdk` on npm, the hooks in `@eskais/app-sdk/react`, each feature in its own entry (`/files`, `/live`, `/history`, `/features`, `/settings`, `/auth`, each with its `/react`), Next.js in `@eskais/app-sdk/next` and `next/server`, the `app-sdk` bin, the `packages/app-sdk` folder. The registry blocks keep their `resource-*` and `nav-*` names.
2. **TanStack Query backs `/react`.** Eskais UI's `server-data` already uses it, and it has what writes need: optimistic changes that roll back, invalidation by key prefix and a `signal` on every query. SWR lacks the mutation side; RTK Query requires Redux.
3. **A record is declared by its fields**, not by a schema with columns and a form beside it, which said each field three times. A field checks its own value; Standard Schema stays for what no option says, and for a type the project already has (with an `Introspect`, Zod 4 by default).
4. **No backend SDK.** App SDK is client code plus its Next.js entries. Sessions stay generic: `createSession` wraps any auth library (Firebase Auth among them), with adapters for Better Auth and CASL. There is no Refine adapter.
5. **Real path segments, never search params, decide the screen.** With pages for forms, a resource's screens are `/customers`, `/customers/new`, `/customers/7` and `/customers/7/edit` (segments set in `routes`). Search params only carry a view's state ([Views and preferences](#10-views-and-preferences)); a form in a dialog or drawer doesn't change the URL. TanStack Router (code or file routes), hash and history routers, and the Next.js App Router all read the same paths ([Routers and navigation](#6-routers-and-navigation), [Next.js](#16-nextjs)).
6. **Saved views live in the browser by default** (`localViews`, marked "this browser only") and on the backend with `restViews`, which shares them with a role, a team or the whole tenant (`defineViewSharing`). Moving from one to the other only adds `store` to `defineView`.
7. **Export in the browser up to a limit.** A browser export reads the current query's pages up to the resource's `exportLimit` (10 000 rows), with progress and cancel, and writes exactly the visible columns. Above that, `service.export` (or a job) runs it on the server, where `ResourceAction.export` can be permitted apart from `list`.
8. **Errors classify by reason, never by message.** Every failure maps to an `ErrorReason`, the catalog words it, and writes never retry unless declared idempotent or keyed ([Errors and retries](#4-errors-and-retries)).
9. **A text is declared with its thing**, and translated beside it by type; the package's own come from a catalog in ICU MessageFormat ([Languages and formatting](#7-languages-and-formatting)).

## 20. Testing: agents, controllers and the browser

An agent's step reads as the same `Decision` a check answers. Run steps through UI SDK's bridge (`createAgent` in a component test, the page's WebMCP tools in a browser) and read a failed step with `decisionOf(result.error)`: `denied` with the code and the action as its `rule` for a refusal the app threw (`[refused:id]`, `[unavailable:id]`), `needs-approval` with a `confirm` requirement for a step held for a person, `denied` with the code `declined` for one the person said no to, and `undefined` for a failure that isn't a decision.

`@eskais/app-sdk/testing` holds the browser side: `createE2E` runs flows and the visual matrix over one tab opener, and `visualMatrix` compares screenshots against baselines on their own.

### 20.1 Vitest and Testing Library

```tsx
import { render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { decisionOf, DecisionKind, Oversight, RefusalKind } from "@eskais/app-sdk"
import { expect, test } from "vitest"

import { OrdersScreen } from "./orders-screen"

const agent = createAgent()

test("an agent can work the orders screen, within its limits", async () => {
  render(<OrdersScreen />)
  expect((await agent.act({ steps: [{ ref: "Search orders", action: "setValue", args: ["Acme"] }] })).ok).toBe(true)

  const markPaid = await agent.act({ steps: [{ ref: "Mark paid", action: "press" }] })
  expect(decisionOf(markPaid.error)).toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.unavailable })

  const remove = await agent.act({ steps: [{ ref: "Delete order", action: "press" }] })
  expect(decisionOf(remove.error)).toMatchObject({
    kind: DecisionKind.needsApproval,
    requirements: [{ kind: Oversight.confirm }],
  })
})
```

Create one bridge per test file, as UI SDK asks, and unmount between tests.

### 20.2 Playwright

The app registers its agent's WebMCP tools (`registerTools(agent, { allow })`); a Playwright test calls them inside the page, where the app's `allow` decides, and reads a failed step the same way with `decisionOf`. `createE2E` opens the tabs, resets the app between flows through `<AppTestHarness>` and reports what failed.

<!-- reference /testing testing -->

```ts
declare const dataLabelsEn: DataLabels & ViewLabels & ImportLabels

declare const dataLabelsEs: DataLabels & ViewLabels & ImportLabels

declare const featureLabelsEn: FeatureLabels

declare const featureLabelsEs: FeatureLabels

/** Who a test acts as: `app.as(user, { agent, tenant })`. */
type AppTestActor = {
  /** The signed-in user; `null` or nothing is anonymous. */
  as?: unknown
  agent?: AppAgent | undefined
  tenant?: string | undefined
}

type AppTestOptions = AppTestActor & {
  /** Custom `QueryClient`; by default a fresh client with `queries.retry: false`. */
  client?: QueryClient | undefined
  /**
   * The test's language. While the test lives it is also the app's, for text worded without a locale (a permission
   * rule's `msg(…)` reason), as a `DataLayer`'s is in the browser.
   */
  locale?: Locale | undefined
  errors?: Errors | undefined
  labels?: DataLabels | undefined
  /** Extra cleanup run on `reset()` (e.g. reseeding an in-memory backend), after the caches are cleared. */
  onReset?: (() => void | Promise<void>) | undefined
}

type AppTestAsOptions = Omit<AppTestOptions, "client" | "onReset" | "as"> & {
  /**
   * Reads through this view's cache instead of a new one. Off by default: two sessions of the same user with other
   * permissions would otherwise share reads, as the cache keys reads by tenant and user only.
   */
  shareCache?: boolean | undefined
}

type AppTest = {
  readonly client: QueryClient
  readonly scope: ControllerScope
  readonly app: AnyApp
  /** `app.as(user)`: who this test acts as. */
  readonly session: Session
  /**
   * Another actor in the same test, `app.as(user, options)`, over the same backend and `scope`, with its own cache
   * unless `shareCache` is set. `reset`, `settled`, `dispose` and `assertNoLeaks` reach every actor.
   */
  as: (user: unknown, options?: AppTestAsOptions) => AppTest
  /** Registers any custom `defineController` in `scope` and returns it; its own `dispose()` takes it out again. */
  use: <C extends Controller<unknown, Record<string, unknown>>>(controller: C) => C
  list: <T, Id, F, S = undefined>(
    resource: Resource<T, Id, F> & ResourceSummarized<S>,
    options?: Managed<ResourceListControllerOptions<T, Id, F>>,
  ) => ResourceListController<T, Id, F, S>
  record: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id | undefined,
    options?: Managed<ResourceControllerOptions>,
  ) => ResourceController<T, Id>
  action: <T, I, R, E extends string | number = never>(
    action: Action<T, I, R, E>,
    options?: Managed<ActionControllerOptions<T>>,
  ) => ActionController<R, E>
  actionForm: <T, I, R>(
    action: Action<T, I, R>,
    options?: Managed<ActionFormControllerOptions<T, R>>,
  ) => ActionFormController<R>
  actionDialog: <T, I, R, E extends string | number = never>(
    action: Action<T, I, R, E>,
    options?: Managed<ActionDialogControllerOptions<T, R>>,
  ) => ActionDialogController<R, E>
  bulkAction: <T, I, E extends string | number = never>(
    action: Action<T, I, BulkResult<T>, E>,
    options?: Managed<BulkActionControllerOptions>,
  ) => BulkActionController<T, E>
  board: <T, Id, F>(
    board: Board<T, F, Id>,
    options?: Managed<BoardControllerOptions<T, F, Id>>,
  ) => BoardController<T, F, Id>
  dashboard: (dashboard: Dashboard, options?: Managed<DashboardControllerOptions>) => DashboardController
  editConflict: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id | undefined,
    options?: Managed<EditConflictControllerOptions<T>>,
  ) => EditConflictController<T>
  feed: <T, Id, F, S = undefined>(
    resource: Resource<T, Id, F> & ResourceSummarized<S>,
    options?: Managed<ResourceFeedControllerOptions<F>>,
  ) => ResourceFeedController<T, S>
  search: (search: Search, options?: Managed<SearchControllerOptions>) => SearchController
  thread: <P, Id, F>(
    thread: Thread<P, Id, F>,
    id: Id,
    options?: Managed<ThreadControllerOptions<P>>,
  ) => ThreadController<P>
  count: <T, Id, F>(
    resource: Resource<T, Id, F>,
    filter?: Partial<F>,
    options?: Managed<ResourceCountControllerOptions<F>>,
  ) => ResourceCountController
  history: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id,
    options?: Managed<ResourceHistoryControllerOptions<T>>,
  ) => ResourceHistoryController<T>
  options: <T, Id, F>(
    resource: Resource<T, Id, F>,
    options?: Managed<ResourceOptionsControllerOptions<T, F>>,
  ) => ResourceOptionsController<T>
  /** `useResourceMutations`' writes as tracked actions: `settled()` waits for them. */
  mutations: <T, Id, F, Create = Partial<T>, Update = Partial<T>>(
    resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
    options?: Managed<ResourceMutationsControllerOptions>,
  ) => ResourceMutationsController<T, Id, F, Create, Update>
  /**
   * `useDraft` without React. `DraftPersist.local` keeps drafts in a store of this test (Node has no `localStorage`), so
   * a second draft of the same key reads what the first stored, as a reload would.
   */
  draft: <V>(
    options: DraftOptions,
    context?: Pick<DraftControllerOptions, "session" | "router" | "autoStart">,
  ) => DraftController<V>
  /**
   * Waits until no controller in `scope` has tracked work or a request in flight, including work one starts in
   * another. Rejects with a `SettledTimeoutError` naming what is still pending after `timeoutMs` (default 10 s).
   */
  settled: (options?: SettledOptions) => Promise<void>
  /** What the controllers still wait for: controller, resource and request. */
  pending: () => readonly PendingWork[]
  /**
   * Cancels reads in flight, clears every actor's cache, runs `onReset`, resets every controller's state, reads again
   * what was on show, and waits to settle.
   */
  reset: () => Promise<void>
  /** Disposes every controller in `scope` and clears every actor's cache. */
  dispose: () => void
  /**
   * Throws if any controller remains registered, or any observer still holds a read (counted before `dispose` clears
   * the caches).
   */
  assertNoLeaks: () => void
}

/**
 * `app` under test in Node, with no DOM: one `QueryClient` and `ControllerScope`, and every headless controller
 * (`test.list`, `test.record`, `test.actionForm`, `test.board`, `test.dashboard`, …) acting as `options.as` through the
 * app's audit log. `test.as(user)` is another actor with its own cache over the same backend.
 */
declare function createAppTest(app: AnyApp, options?: AppTestOptions): AppTest

/** How the contract reaches the backend: `fetch` against a running server, or a route handler called in process. */
type ContractFetch = (request: Request) => Promise<Response>

type BackendContractOptions = {
  fetch: ContractFetch
  /** What a relative path resolves against: `http://localhost` by default. */
  base?: string | undefined
  /**
   * Who the backend signs in, by name: their headers, and the app's `user` (or a `session` from `createSession`) so
   * the contract knows what the app decides for them, per verb and sampled row.
   */
  actors?: Readonly<Record<string, ContractActor>> | undefined
  /** Who reads the records the cases use: the first actor by default, nobody without one. */
  reader?: string | undefined
  /** How many listed rows the access cases try: 5 by default. */
  sample?: number | undefined
  /** A valid create per resource key: a resource whose create takes an idempotency key is created twice with one. */
  creates?: Readonly<Record<string, unknown>> | undefined
  /** The document every answer must keep: the app's own, `openApiDocument(app)`, by default. */
  document?: OpenApiDocument | undefined
}

/** One check the backend's CI runs: a name that says what it holds, and the run, which throws why it doesn't. */
type ContractCase = {
  readonly name: string
  readonly resource: string
  run(): Promise<void>
}

/**
 * The cases a backend's CI runs against it: answers as the OpenAPI document says, rows the schema reads, 422, 409 or
 * 412, 304, an idempotent replay, and each actor's verbs and sampled rows as the app decides, with a 403 and a sentence
 * where it refuses. `app-sdk contract --url <base>` runs them; App SDK ships the suite, not a server.
 */
declare function backendContract(app: AnyApp, options: BackendContractOptions): readonly ContractCase[]

type HarnessCdpSession = {
  send: (
    method: "Page.captureScreenshot",
    params?: {
      format?: CaptureFormat
      quality?: number
      optimizeForSpeed?: boolean
    },
  ) => Promise<unknown>
  detach?: (() => Promise<void>) | undefined
}

type HarnessPageCall =
  | {
      kind: "ready"
      global: string
      event: string
      timeoutMs: number
    }
  | {
      kind: "reset"
      global: string
      options: TestResetOptions
    }
  | {
      kind: "settled"
      global: string
      options: TestSettledOptions
    }
  | {
      kind: "inspect"
      global: string
    }
  | {
      kind: "appearance"
      appearance: BrowserAppearance
    }
  | {
      kind: "freeze"
      enabled: boolean
    }
  | {
      kind: "frame"
      count: number
    }
  | {
      kind: "settleAnimations"
      finish: boolean
      fonts: boolean
      frames: number
      runningState: string
    }

/** The part of a Playwright `Page` `browserHarness` uses. */
type HarnessPage = {
  evaluate: (pageFunction: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => Promise<unknown>
  context?:
    | (() => {
        newCDPSession: (page: never) => Promise<HarnessCdpSession>
      })
    | undefined
}

type BrowserAppearance = {
  /** `data-theme` on `<html>` (`"glass"`, `"liquid"`, `"compact"`, or `null` to remove). */
  theme?: string | null | undefined
  /** `data-density` on `<html>` (`"compact"`, `"default"`, or `null` to remove). */
  density?: string | null | undefined
  /** `data-radius` on `<html>` (`"none"`, `"sm"`, `"md"`, `"lg"`, `"full"`, or `null` to remove). */
  radius?: string | null | undefined
  /** `data-elevation` on `<html>` (`"flat"`, or `null` to remove). */
  elevation?: string | null | undefined
  /** Toggles the `dark` class on `<html>`. */
  dark?: boolean | undefined
}

declare const CaptureFormat: {
  readonly png: "png"
  readonly jpeg: "jpeg"
}
type CaptureFormat = (typeof CaptureFormat)[keyof typeof CaptureFormat]

type FastCaptureOptions = {
  /** Image format: `CaptureFormat.png` (default) or `CaptureFormat.jpeg`. */
  format?: CaptureFormat | undefined
  /** JPEG quality `0–100` (ignored for PNG). */
  quality?: number | undefined
  /** Wait for one animation frame before capturing so layout and styles have painted (default `true`). */
  waitFrame?: boolean | undefined
}

type SettleAnimationsOptions = {
  /** Immediately finish running finite CSS transitions and WAAPI animations instead of waiting (default `false`). */
  finish?: boolean | undefined
  /** Wait for `document.fonts.ready` before painting the settled frames (default `true`). */
  fonts?: boolean | undefined
  /** Number of animation frames to wait after animations settle (default `2`). */
  frames?: number | undefined
}

type BrowserHarnessOptions = {
  /** Global holding the app's `AppTestHarness` handle (defaults to `__eskaisTestHarness`). */
  readonly global?: string | undefined
  /** Optional pre-opened CDP session for fast viewport captures. */
  readonly cdp?: HarnessCdpSession | undefined
}

/** Someone the backend signs in by headers, and who they are to the app, so the contract knows what it decides. */
type ContractActor = {
  /** What signs them in at the backend: `{ authorization: "Bearer …" }`. */
  readonly headers: Readonly<Record<string, string>>
  /** The app's user, as `GET /me` answers for them: the app decides as `app.as(user)`, with their `permissions`. */
  readonly user?: unknown
  /** Or a session of their own: `createSession({ user, permissions })`. */
  readonly session?: Session | undefined
}

/** Cookie descriptor accepted by Playwright `BrowserContext.addCookies(...)`. */
type PlaywrightCookie = {
  name: string
  value: string
  url?: string
  domain?: string
  path?: string
}

/** Structural subset of Playwright's `BrowserContext`, typed without importing `playwright`. */
type PlaywrightContextLike<P extends SuitePage = SuitePage> = {
  addCookies?: ((cookies: readonly PlaywrightCookie[]) => Promise<unknown>) | undefined
  addInitScript?: ((script: () => void) => Promise<unknown>) | undefined
  newPage: () => Promise<
    P & {
      goto: (url: string) => Promise<unknown>
      setDefaultTimeout?: ((ms: number) => void) | undefined
    }
  >
  close: () => Promise<void>
}

/** Structural subset of Playwright's `Browser`, typed without importing `playwright`. */
type PlaywrightBrowserLike<P extends SuitePage = SuitePage> = {
  newContext: (options?: Record<string, unknown>) => Promise<PlaywrightContextLike<P>>
}

/** Per-profile overrides merged on top of the base `playwrightTabOpener` options when a flow specifies `profile`. */
type PlaywrightTabProfileOptions<P extends SuitePage = SuitePage> = {
  route?: string | undefined
  cookies?: readonly PlaywrightCookie[] | undefined
  locale?: string | undefined
  viewport?:
    | {
        width: number
        height: number
      }
    | undefined
  deviceScaleFactor?: number | undefined
  contextOptions?: Record<string, unknown> | undefined
  timeoutMs?: number | undefined
  disableEventSource?: boolean | undefined
  initScripts?: readonly (() => void)[] | undefined
  setup?: ((page: P, lane: number, profile?: string) => Promise<void>) | undefined
}

type PlaywrightTabOpenerOptions<P extends SuitePage = SuitePage> = {
  /** Base URL of the running app (e.g. `"http://localhost:3000"`). */
  origin: string
  /** Initial route opened once when a tab boots (default `"/"`). */
  route?: string | undefined
  /** Cookies added to every fresh isolated context (e.g. session cookie). */
  cookies?: readonly PlaywrightCookie[] | undefined
  /** Browser locale (e.g. `"es-ES"`). */
  locale?: string | undefined
  /** Viewport size (default `{ width: 1440, height: 900 }`). */
  viewport?:
    | {
        width: number
        height: number
      }
    | undefined
  /** Device pixel ratio (e.g. `2` for crisp @2x visual captures). */
  deviceScaleFactor?: number | undefined
  /** Extra options forwarded to `browser.newContext(...)`. */
  contextOptions?: Record<string, unknown> | undefined
  /** Default Playwright action timeout in ms on each opened page. */
  timeoutMs?: number | undefined
  /** Replaces `window.EventSource` with a no-op stub so SSE streams never hold connections open. */
  disableEventSource?: boolean | undefined
  /** Scripts injected via `context.addInitScript(...)` before the first navigation on every opened tab. */
  initScripts?: readonly (() => void)[] | undefined
  /** Named device/viewport profiles (e.g. `mobile`) selected by `flow.profile` in `createBrowserSuite` / `createE2E`. */
  profiles?: Record<string, PlaywrightTabProfileOptions<P>> | undefined
  /** Optional hook run once per opened tab before returning it to the pool. */
  setup?: ((page: P, lane: number, profile?: string) => Promise<void>) | undefined
}

/**
 * Builds an `openTab` callback for `createE2E` and `visualMatrix` from any Playwright
 * `Browser`, removing repeated `newContext` / cookie / viewport / `goto` setup boilerplate.
 */
declare function playwrightTabOpener<P extends SuitePage = SuitePage>(
  browser: PlaywrightBrowserLike<P>,
  options: PlaywrightTabOpenerOptions<P>,
): (lane: number, profile?: string) => Promise<BrowserSuiteTabHandle<P>>

/** A directory of PNG files (`"e2e/__snapshots__"`), or a store of your own. */
type VisualBaselines = string | VisualBaselineStore

type E2EVisualInput = {
  screens: readonly VisualScreen[]
  /** Named appearances; or `appearance`, whose axes multiply. */
  variants?: readonly VisualVariant[] | undefined
  appearance?: AppearanceAxes | undefined
  lanes?: number | undefined
  baselines?: VisualBaselines | undefined
  mode?: VisualMode | undefined
  diff?: PngDiffOptions | undefined
  capture?: FastCaptureOptions | undefined
  freezeAnimations?: boolean | undefined
}

type CreateE2EOptions<P extends SuitePage = SuitePage> = {
  /** Shared tab opener used by both browser flows (Tier 2) and visual matrices (Tier 3). */
  openTab: (lane: number, profile?: string) => Promise<BrowserSuiteTabHandle<P>>
  /** Default parallel reused tabs for Tier 2 browser flows. Default `1`. */
  lanes?: number | undefined
  /** Default parallel isolated tabs for Tier 3 visual matrices. Default `4`. */
  visualLanes?: number | undefined
  /** Default baselines for visual matrices: a directory (`"e2e/__snapshots__"`) or a store. */
  baselines?: VisualBaselines | undefined
  /** Default mode for Tier 3 visual matrices: `compare` (a missing baseline fails), `update` or `capture`. */
  visualMode?: VisualMode | undefined
  /** Require `<AppTestHarness>` on each Tier 2 tab (default `true`). Set `false` for static sites without a harness. */
  requireHarness?: boolean | undefined
  /** Default options merged into every Tier 2 pre-flow `harness.reset()` (e.g. `{ remount: false }`). */
  resetDefaults?: TestResetOptions | undefined
  /** Freezes CSS animations/transitions during Tier 2 flows so `settled()` skips fade delays (default `true`). */
  freezeFlowAnimations?: boolean | undefined
  harness?: BrowserHarnessOptions | undefined
  failOnPageError?: boolean | undefined
  failOnConsoleError?: boolean | undefined
}

type E2ERunner<P extends SuitePage = SuitePage> = {
  /** Runs one browser flow on a pooled reused tab and returns its result. */
  runFlow: (flow: BrowserFlow<P>) => ReturnType<BrowserSuite<P>["run"]>
  /** Runs all browser flows across pooled reused tabs and returns the report. */
  runFlows: (flows: readonly BrowserFlow<P>[]) => Promise<BrowserSuiteReport>
  /** Runs all browser flows and throws a formatted error if any fails. */
  assertFlows: (flows: readonly BrowserFlow<P>[]) => Promise<BrowserSuiteReport>
  /** Runs a `screens × variants` visual matrix and returns the report. */
  runVisual: (input: E2EVisualInput) => Promise<VisualMatrixReport>
  /** Runs a visual matrix and throws a formatted error if any snapshot differs. */
  assertVisual: (input: E2EVisualInput) => Promise<VisualMatrixReport>
  /** Closes all pooled Tier 2 tabs cleanly. */
  close: () => Promise<void>
}

type VisualMatrixInput = E2EVisualInput & {
  /** Opens one isolated tab, signed in and at the app's origin; `playwrightTabOpener` makes one. */
  openTab: VisualMatrixOptions["openTab"]
  harness?: BrowserHarnessOptions | undefined
  /** Default `true`: rejects with every capture that differs. `false` resolves with the report instead. */
  assert?: boolean | undefined
}

/**
 * Captures every screen in every appearance across parallel tabs and compares each with its baseline: a missing one
 * fails, `mode: "update"` writes them. Rejects with the captures that differ unless `assert` is `false`.
 */
declare function visualMatrix(input: VisualMatrixInput): Promise<VisualMatrixReport>

/**
 * Runs browser flows on reused tabs and visual matrices over one `openTab`, with formatted assertions
 * (`assertFlows`, `assertVisual`).
 */
declare function createE2E<P extends SuitePage = SuitePage>(options: CreateE2EOptions<P>): E2ERunner<P>

/** Console message shape emitted by Playwright `page.on("console", ...)`, typed structurally with zero dependency. */
type SuiteConsoleMessage = {
  type: () => string
  text: () => string
}

/** Structural overload matching Playwright `Page.on` / `Page.off` for `"pageerror"` and `"console"` events. */
type SuitePageListener = {
  (event: "pageerror", listener: (error: Error) => void): unknown
  (event: "console", listener: (message: SuiteConsoleMessage) => void): unknown
}

/** `HarnessPage` with optional Playwright-compatible event listeners for automatic pageerror/console capture. */
type SuitePage = HarnessPage & {
  on?: SuitePageListener | undefined
  off?: SuitePageListener | undefined
}

type BrowserSuiteTabHandle<P extends SuitePage = SuitePage> = {
  page: P
  close: () => Promise<void>
}

type BrowserFlowContext<P extends SuitePage = SuitePage> = {
  page: P
  harness: BrowserHarness
  lane: number
  /** Named tab profile active for this flow, if any (e.g. `"mobile"`). */
  profile?: string | undefined
}

type BrowserFlow<P extends SuitePage = SuitePage> = {
  /** Stable identifier reported in results and failures. */
  id: string
  /** Optional named context/viewport profile passed to `openTab(lane, profile)` so desktop and mobile flows share one suite. */
  profile?: string | undefined
  /** Optional route passed to atomic `harness.reset({ route })` before running the flow. */
  route?: string | undefined
  /** Extra reset options merged with `route` (e.g. `storage: false` or `appearance`). */
  reset?: TestResetOptions | undefined
  /** Set `false` to skip the automatic pre-flow `harness.reset()`. Default `true` when `requireHarness` is `true`, `false` otherwise. */
  autoReset?: boolean | undefined
  run: (context: BrowserFlowContext<P>) => Promise<void>
}

type BrowserFlowResult = {
  id: string
  ok: boolean
  durationMs: number
  error: unknown
  pageErrors: readonly string[]
  consoleErrors: readonly string[]
}

type BrowserSuiteReport = {
  ok: boolean
  total: number
  passed: number
  failed: number
  durationMs: number
  perFlowMs: number
  results: BrowserFlowResult[]
  failures: BrowserFlowResult[]
}

type PngDiffOptions = {
  /** Maximum per-channel (R/G/B/A) delta ignored as subpixel/anti-aliasing noise (0–255, default `2`). */
  maxChannelDelta?: number | undefined
  /** Maximum fraction of pixels allowed to exceed `maxChannelDelta` (0–1, default `0.001`). */
  maxDiffRatio?: number | undefined
}

type PngDiffResult = {
  match: boolean
  kind: PngDiffKind
  diffPixels: number
  totalPixels: number
  diffRatio: number
  width: number
  height: number
}

/**
 * What a visual run does with each capture: `compare` it with its baseline (a missing baseline fails), `update` the
 * baseline with it, or only `capture` it (for `onCapture`, with no baseline involved).
 */
declare const VisualMode: {
  readonly compare: "compare"
  readonly update: "update"
  readonly capture: "capture"
}
type VisualMode = (typeof VisualMode)[keyof typeof VisualMode]

/** What happened to one capture, by mode. */
declare const VisualOutcome: {
  readonly compared: "compared"
  readonly updated: "updated"
  readonly captured: "captured"
}
type VisualOutcome = (typeof VisualOutcome)[keyof typeof VisualOutcome]

type VisualScreen = {
  /** Stable identifier used in snapshot names (e.g. `"customers"`). */
  id: string
  /** Route path (and optional query) navigated via `harness.reset({ route })`. */
  route: string
  /** Optional setup run after navigation and settle (e.g. opening a dialog or menu via UI SDK). */
  prepare?: ((page: HarnessPage, harness: BrowserHarness) => Promise<void>) | undefined
}

type VisualVariant = {
  /** Stable identifier appended to the snapshot name (e.g. `"dark-compact-sm"`). */
  id: string
  appearance: BrowserAppearance
}

type AppearanceAxes = {
  dark?: readonly boolean[] | undefined
  themes?: readonly (string | null)[] | undefined
  densities?: readonly (string | null)[] | undefined
  radii?: readonly (string | null)[] | undefined
  elevations?: readonly (string | null)[] | undefined
}

type VisualBaselineStore = {
  read: (name: string) => Promise<Uint8Array | undefined>
  write: (name: string, bytes: Uint8Array) => Promise<void>
}

type VisualTabHandle = {
  page: HarnessPage
  close: () => Promise<void>
}

type VisualCaptureResult = {
  name: string
  screen: string
  variant: string
  bytes: number
  durationMs: number
  /** Compared with its baseline, written as the baseline, or only captured. */
  outcome: VisualOutcome
  /** The comparison (`missing-baseline` when there was none), or the `updated` marker; none when only captured. */
  diff: PngDiffResult | undefined
}

type VisualMatrixReport = {
  ok: boolean
  total: number
  passed: number
  failed: number
  /** Captures compared with a baseline. */
  compared: number
  /** Baselines written. */
  updated: number
  /** Captures taken without a baseline (`mode: "capture"`). */
  captured: number
  durationMs: number
  perStateMs: number
  results: VisualCaptureResult[]
  failures: VisualCaptureResult[]
}
```

<!-- /reference -->

### 20.3 Headless tests: `createAppTest`

`createAppTest(app, { as: user })`, from `@eskais/app-sdk/testing`, runs a screen's controllers in Node, with no DOM: the controller under every `use*` hook (`test.list`, `test.record`, `test.action`, `test.actionForm`, `test.board`, `test.dashboard`, `test.mutations` for `useResourceMutations`, `test.draft` for `useDraft`…) and any `defineController` of yours (`test.use`). It wires a `QueryClient`, a `ControllerScope`, `app.as(user)`, the app's audit, the language and the errors into each, and TanStack Query polls there as in a browser, so fake timers drive `refetchInterval`.

```ts
import { createAppTest } from "@eskais/app-sdk/testing"
import { expect, test } from "vitest"

import { app } from "./app"
import { customers } from "./customers"

test("the active filter shows active customers and no others", async () => {
  const shop = createAppTest(app, { as: { id: 1, permissions: ["customers.read"] } })
  try {
    const list = shop.list(customers)
    list.setState({ filter: { status: "active" }, page: 1 })
    await shop.settled()

    const statuses = list.getState().rows.map((row) => row.status)
    expect(statuses).toContain("active")
    expect(statuses).not.toContain("paused")
  } finally {
    shop.dispose()
  }
})
```

| Call                          | What it does                                                                                                                                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test.as(user, { agent })`    | Another actor over the same backend and `scope`, with a cache of its own: a viewer never reads what an admin loaded. `shareCache: true` shares the first actor's cache instead. `reset`, `settled`, `dispose` and `assertNoLeaks` reach every actor.                 |
| `test.settled({ timeoutMs })` | Waits until no controller has tracked work or a request in flight, also work one controller starts in another. Past `timeoutMs` (10 s) it rejects with a `SettledTimeoutError` naming each controller, resource and request still pending, as `test.pending()` does. |
| `test.reset()`                | Cancels reads in flight, clears every actor's cache, runs `onReset` (reseed the backend there), resets every controller's state (a list's view, routed or not, goes back to its first page and filter), reads again what was on show, and settles.                   |
| `test.use(controller)`        | Registers a controller of your own; its `dispose()` takes it out of the scope again.                                                                                                                                                                                 |
| `test.dispose()`              | Disposes every controller and clears every cache. `assertNoLeaks()` after it counts the observers that still read before the caches were cleared.                                                                                                                    |

With `locale`, a refusal reads in that language: `allowed.reason` is the sentence a person sees and `allowed.key` the catalog key, for a check that survives a change of wording. The test's language is also the app's while it lives, for a reason worded without one (a `can`'s `msg(…)`).

### 20.4 Browser tests: `<AppTestHarness>` and `createE2E`

`<AppTestHarness>` lets a browser suite reuse one tab across tests: `reset()` cancels and clears the cache, dialogs, controllers, storage and React state without a reload, and `settled()` waits for controllers, queries, mutations and finite transitions until a whole pass sees nothing new, or rejects with a `SettledTimeoutError` that names what is pending. Mount it around or inside the app's `DataLayer`: it observes every `DataLayer` mounted in the page, each with its own client, wherever it sits, and its reset remounts what it wraps. `browserHarness(page).status()` reports the `layers` it observes and what is `pending`.

`createE2E` runs flows on those tabs, one flow per tab at a time, also when `runFlow` and `assertFlows` run together, and closes a tab that fails to get ready. Its visual matrix fails on a screen with no baseline in the default `compare` mode; `visualMode: VisualMode.update` writes baselines and `capture` only captures, and the report counts what it `compared`, `updated` and `captured`.

```ts
import { createE2E, playwrightTabOpener } from "@eskais/app-sdk/testing"
import { expect, test } from "@playwright/test"
import type { Page } from "playwright"

test("the customers list pages forward", async ({ browser, baseURL }) => {
  const e2e = createE2E<Page>({ openTab: playwrightTabOpener<Page>(browser, { origin: baseURL ?? "", route: "/" }) })
  try {
    await e2e.assertFlows([
      {
        id: "customers-next-page",
        route: "/customers",
        run: async ({ page, harness }) => {
          await page.getByRole("button", { name: "Next page" }).click()
          await harness.settled()
          await expect(page.getByText("Page 2 of 3")).toBeVisible()
        },
      },
    ])
  } finally {
    await e2e.close()
  }
})
```

<!-- reference /react test-harness -->

```ts
type AppTestHarnessProps = {
  /** Enables the harness; when `false`, renders `children` untouched with zero overhead. Default `true`. */
  enabled?: boolean | undefined
  /** Exposes the handle on `globalThis.__eskaisTestHarness` for Playwright / CDP. Default `true`. */
  expose?: boolean | undefined
  /** Optional router adapter used by `reset({ route })` when mounted outside `<DataLayer>` or overriding its router. */
  router?: RouterAdapter | undefined
  /** App-specific cleanup called during `reset()` (dismiss toasts, reset an in-memory backend, clear singletons). */
  onReset?: (() => void | Promise<void>) | undefined
  /** Extra settlement wait called during `settled()` (e.g. pending lazy route loads or custom async queues). */
  onSettled?: (() => void | Promise<void>) | undefined
  /** Receives the handle on mount and `undefined` on unmount (for in-process tests without reading `globalThis`). */
  onHandle?: ((handle: AppTestHarnessHandle | undefined) => void) | undefined
  children: ReactNode
}

/**
 * Reused-tab test resets and `settled()` for an app: wrap it around or inside its `<DataLayer>`, or alone. It observes
 * every `DataLayer` in the page; `reset()` clears their caches, dialogs and controllers, storage and the React tree,
 * and `settled()` waits for their work, `onSettled` and finite UI SDK transitions.
 */
declare function AppTestHarness({
  enabled,
  expose,
  router,
  onReset,
  onSettled,
  onHandle,
  children,
}: AppTestHarnessProps):
  | string
  | number
  | bigint
  | boolean
  | import("react").JSX.Element
  | Iterable<ReactNode>
  | Promise<
      | string
      | number
      | bigint
      | boolean
      | Iterable<ReactNode>
      | import("react").ReactElement<unknown, string | import("react").JSXElementConstructor<any>>
      | import("react").ReactPortal
      | null
      | undefined
    >
  | null
  | undefined
```

<!-- /reference -->

<!-- reference /react harness-types -->

```ts
type TestResetOptions = {
  /** Navigate inside the same tab without reloading the document. */
  route?: string | undefined
  /** Clear `localStorage` and `sessionStorage` (default `true`). */
  storage?: boolean | undefined
  /** Cancel in-flight queries and clear `QueryClient` cache (default `true`). */
  cache?: boolean | undefined
  /** Bump the React root `key` to wipe local `useState`, `useRef` and Context across custom components (default `true`). */
  remount?: boolean | undefined
  /** Wait for `settled()` after resetting (default `true`). */
  settle?: boolean | undefined
  /** Maximum milliseconds to wait while settling (default `10_000`). */
  timeoutMs?: number | undefined
}

type TestSettledOptions = {
  /** Maximum milliseconds to wait before rejecting (default `10_000`). */
  timeoutMs?: number | undefined
}
```

<!-- /reference -->

<!-- reference /react use-test-harness -->

```ts
type AppTestHarnessHandle = {
  /** Atomically resets cache, dialogs, live controllers, storage, optional route and React state. */
  reset: (options?: TestResetOptions) => Promise<void>
  /**
   * Resolves once controllers, TanStack queries and mutations, `onSettled` and finite UI SDK transitions have settled,
   * and a whole pass saw no new activity: work one controller or query starts in another is waited for too. Rejects
   * with a `SettledTimeoutError` naming what is still pending after `timeoutMs`.
   */
  settled: (options?: TestSettledOptions) => Promise<void>
  /** Current remount epoch (`0` initially, increments on every remounting `reset()`). */
  epoch: () => number
  /** Number of live controllers in the `DataLayer`s it observes. */
  activeControllers: () => number
  /** What the observed controllers, queries, mutations and transitions still wait for. */
  pending: () => readonly PendingWork[]
  /** How many `DataLayer`s it observes: every one mounted in the page. */
  layers: () => number
}
```

<!-- /reference -->

### 20.5 Headless controllers

Every hook is a controller underneath: it holds a part's state outside React. The package's own controllers are internal; their snapshot and action types (`ResourceListSnapshot`, `ActionSnapshot`…) are exported from `/react` for code that reads a hook's state. `defineController` makes a controller of your own, for a test, another framework or a worker, and `useController(controller)` reads one in a component. `createAppTest` (`@eskais/app-sdk/testing`) drives the hooks' controllers as `app.as(user)`, with every `can`.

<!-- reference . controller -->

```ts
type Subscribable = {
  subscribe: (listener: () => void) => () => void
}

type ControllerState<T> = {
  get: () => T
  set: (next: T) => void
  update: (recipe: (previous: T) => T) => void
  reset: () => void
}

type Controller<State, Actions extends Record<string, unknown> = Record<string, never>> = {
  /** Referentially stable snapshot until an observed field changes (`useSyncExternalStore` / signal ready). */
  getState: () => State
  /** Pure server/SSR snapshot: reads current/hydrated state without activating subscriptions or side effects. */
  getServerState: () => State
  /** Subscribe to state changes. Activates lazy effects while at least one listener is attached. */
  subscribe: (listener: () => void) => () => void
  /** Resolves once every pending read, owned child controller and tracked async work has finished. */
  settled: () => Promise<void>
  /** Restores local state and runs every registered `onReset` handler and owned child's `reset()`. */
  reset: () => void
  /** Tears down every active effect, subscription and owned child controller. */
  dispose: () => void
  readonly actions: Actions
}

type AnyController = Pick<Controller<unknown>, "reset" | "dispose" | "settled">

type ControllerScope = {
  /** Registers a controller so `reset()`, `settled()` and `dispose()` reach it. Returns an unregister callback. */
  register: (controller: AnyController) => () => void
  /** Resets every live controller in this scope. */
  reset: () => void
  /** Resolves once every live controller in this scope has settled. */
  settled: () => Promise<void>
  /** Disposes every live controller in this scope. */
  dispose: () => void
  /** Number of currently live controllers registered in this scope. */
  size: () => number
}

type DefineControllerOptions<State> = {
  /**
   * `true` (default) activates effects immediately, for headless code and Node tests.
   * `false` waits for the first `subscribe()` listener and cleans up when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Snapshot comparator for referential stability; defaults to `shallowEqual`. */
  equal?: ((a: State, b: State) => boolean) | undefined
  /** Optional scope tracking this controller for atomic `reset()` / `settled()` / `dispose()`. */
  scope?: ControllerScope | undefined
  /** Names it in a test's `pending()` and in a `settled({ timeoutMs })` that ran out. Default `controller`. */
  name?: string | undefined
  /** The key of the resource it reads, for the same diagnostics. */
  resource?: string | undefined
}

type ControllerContext = {
  /** Whether this controller was created with `autoStart` enabled. */
  readonly autoStart: boolean
  /** Local reactive state: changing it recomputes the snapshot and notifies subscribers; `reset()` restores `initial`. */
  state: <T>(initial: T) => ControllerState<T>
  /**
   * Composes a child controller owned by this one: subscribes while active, forwards changes, includes it in
   * `settled()` and `reset()`, and calls `child.dispose()` when this controller disposes.
   */
  own: <Child extends Controller<unknown, Record<string, unknown>>>(child: Child) => Child
  /**
   * Observes an external subscribable (such as a shared `View`, `Session` or `Controller`) without owning its
   * lifecycle: subscribes while active, forwards changes and includes `settled()` if present, without disposing it.
   */
  watch: <
    Source extends Subscribable & {
      settled?: () => Promise<void>
    },
  >(
    source: Source,
  ) => Source
  /**
   * Registers an effect that runs whenever the controller activates (immediately under `autoStart: true`, or on the
   * first `subscribe()` listener under `autoStart: false`) and runs its cleanup on deactivate or dispose.
   */
  effect: (start: () => (() => void) | void) => void
  /** Tracks an async operation so `settled()` waits until it finishes. */
  track: <R>(work: Promise<R> | (() => Promise<R>)) => Promise<R>
  /**
   * Registers a predicate that tells `settled()` whether the controller still has work in flight; `describe` names
   * that work in `pending()`.
   */
  isBusy: (check: () => boolean, describe?: () => string) => void
  /** Registers a custom handler to run on `reset()`. */
  onReset: (handler: () => void) => void
  /** Re-evaluates the snapshot and notifies subscribers when it changed. */
  notify: () => void
  /** Whether the controller is currently active (auto-started or has at least one subscriber). */
  isActive: () => boolean
  /** Whether `dispose()` has been called on this controller. */
  isDisposed: () => boolean
}

type ControllerDefinition<State, Actions extends Record<string, unknown> = Record<string, never>> = {
  read: () => State
  /** Pure SSR snapshot reader; falls back to `read` when omitted. */
  readServer?: (() => State) | undefined
  actions?: Actions | undefined
}

/**
 * Defines a headless, framework-agnostic application controller with referentially stable snapshots, lazy activation
 * (SSR and StrictMode safe), child composition, deterministic `settled()` and atomic `reset()`.
 */
declare function defineController<State>(
  setup: (context: ControllerContext) => {
    read: () => State
    readServer?: (() => State) | undefined
    actions?: undefined
  },
  options?: DefineControllerOptions<State>,
): Controller<State>
declare function defineController<State, Actions extends Record<string, unknown>>(
  setup: (context: ControllerContext) => {
    read: () => State
    readServer?: (() => State) | undefined
    actions: Actions
  },
  options?: DefineControllerOptions<State>,
): Controller<State, Actions>

/** Work a controller still waits for, as a test's `pending()` and a `settled({ timeoutMs })` that ran out name it. */
type PendingWork = {
  /** The controller's `name` (`list`, `record`, …, `controller` without one). */
  readonly controller: string
  /** The key of the resource it reads, when it reads one. */
  readonly resource: string | undefined
  /** What it waits for: a request's query key, or what `isBusy` describes. */
  readonly work: string
}

type SettledOptions = {
  /** Rejects with a `SettledTimeoutError` naming what is still pending after this many milliseconds. */
  timeoutMs?: number | undefined
}

/** A `settled({ timeoutMs })` that ran out: `pending` holds what it still waited for. */
declare class SettledTimeoutError extends Error {
  name: string
  readonly pending: readonly PendingWork[]
  constructor(timeoutMs: number, pending: readonly PendingWork[])
}
```

<!-- /reference -->

<!-- reference /react use-controller -->

```ts
type ControllerFactory<State, Actions extends Record<string, unknown>> = (options: {
  autoStart: false
}) => Controller<State, Actions>

type ControllerHookState<State, Actions extends Record<string, unknown>> = {
  state: State
  actions: Actions
  controller: Controller<State, Actions>
}

/**
 * Binds a `Controller` (or a lazy factory called once with `{ autoStart: false }`) to React via
 * `useSyncExternalStore`: safe for SSR (zero subscriptions on the server) and StrictMode (deactivates cleanly between
 * simulated unmounts).
 */
declare function useController<State, Actions extends Record<string, unknown> = Record<string, never>>(
  source: Controller<State, Actions> | ControllerFactory<State, Actions>,
): ControllerHookState<State, Actions>
```

<!-- /reference -->

<!-- reference /react resource-controller -->

```ts
type ResourceRefreshPolicy = Pick<RefreshPolicy, "onFocus" | "onReconnect" | "interval" | "staleTime">

type ResourceSnapshot<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
}

type ResourceControllerActions<Id> = {
  refetch: () => void
  /** Switches the record id observed by this controller (`undefined` pauses reading). */
  setId: (id: Id | undefined) => void
}

type ResourceControllerOptions = {
  client: QueryClient
  session?: CallContext["session"] | undefined
  errors?: Errors | undefined
  paths?: readonly string[] | undefined
  /**
   * When the record reloads: on focus and on reconnect as the resource's `refresh` by default, and every `interval` ms
   * while the page is visible only when it's given here.
   */
  refresh?: ResourceRefreshPolicy | undefined
  /**
   * `true` (default) subscribes and starts reading immediately, for headless code and tests.
   * `false` waits for the first `subscribe()` listener and stops when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Optional controller scope for atomic test resets and leak checks. */
  scope?: ControllerScope | undefined
}

type ResourceController<T, Id> = Controller<ResourceSnapshot<T>, ResourceControllerActions<Id>> &
  ResourceControllerActions<Id> & {
    readonly resourceKey: string
  }
```

<!-- /reference -->

<!-- reference /react action-controller -->

```ts
type ActionSubmitOptions = {
  /** Instead of the hook's: the row or rows this run acts on. */
  on?: ActionOn<unknown>
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** The submit's key; by default one per submit, kept when the same input runs again after a failure. */
  idempotencyKey?: string
  /** `false` leaves the action's `optimistic` change out: the rows change once the server answers. */
  optimistic?: boolean | undefined
  /** Called when the run joins an identical one already going: its outcome is the first press's to tell. */
  joined?: (() => void) | undefined
}

type ActionSnapshot<R> = {
  status: ActionStatus
  isPending: boolean
  decision: Decision
  error: AppError | undefined
  errorText: string | undefined
  /** Where its failure shows: its code's `place`, its reason's, or a toast. */
  place: FeedbackPlace | undefined
  result: R | undefined
}

type ActionControllerActions<R, E extends string | number = never> = {
  /**
   * Runs it through the one path (its input, checks, concurrency, audit) and never rejects: `{ ok: true,
   * value }`, or `{ ok: false, reason, message }` with the failure in the snapshot's `error` and `errorText` too. While
   * a `block` action runs, the same call again joins it and another target, input or session is refused.
   */
  run: (input?: unknown, options?: ActionSubmitOptions) => Promise<ActionResult<R, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

/** What `createAction` takes: what it acts on as `on`, a row, rows or `view.selection.on(rows)`. */
type ActionControllerOptions<T> = WithOn<ActionBindingOptions<T>, T>

type ActionController<R, E extends string | number = never> = Controller<
  ActionSnapshot<R>,
  ActionControllerActions<R, E>
> &
  ActionControllerActions<R, E> & {
    readonly actionId: string
  }
```

<!-- /reference -->

<!-- reference /react run-action -->

```ts
/** A run's value, or what failed it thrown (a refusal, the service's error), else a `ServiceFailure` with its sentence. */
declare function throwIfFailed<R>(result: ActionResult<R, string>): R
```

<!-- /reference -->

<!-- reference /react action-form-controller -->

```ts
type ActionFormSnapshot<R> = {
  /** What the rules, the session and `can` say for the target. */
  decision: Decision
  /** The input's fields, in the app's language: the schema's with the action's `fields` over them. */
  fields: ResolvedField<Record<string, unknown>>[]
  isPending: boolean
  /** The last failure's field errors, worded by code, by form path. */
  fieldErrors: Record<string, string>
  /** The last failure's sentence for what isn't on a field. */
  rootError: string | undefined
  error: AppError | undefined
  /** The last success's sentence: the action's `success`, else `done`. */
  message: string | undefined
  partial: ActionFormPartial | undefined
  result: R | undefined
}

type ActionFormControllerActions<R, E extends string | number = never> = {
  /** Never rejects: a refusal, a failure and a partial answer come back as what happened. */
  submit: (values: unknown) => Promise<ActionFormResult<R, E>>
  /** The last values again, with the partial answer's `retry.input` over them. */
  retry: () => Promise<ActionFormResult<R, E>>
  /** Forgets the errors, the sentence and the partial answer. */
  reset: () => void
}

type ActionFormControllerOptions<T, R> = WithOn<ActionFormBindingOptions<T, R>, T>

type ActionFormController<R, E extends string | number = never> = Controller<
  ActionFormSnapshot<R>,
  ActionFormControllerActions<R, E>
> &
  ActionFormControllerActions<R, E> & {
    readonly actionId: string
  }
```

<!-- /reference -->

<!-- reference /react board-controller -->

```ts
type BoardMoveRun = {
  /** Instead of the `DataLayer`'s: an agent's, from `useAgentSession`. */
  session?: Session | undefined
  /** What the column asks for (`move.into`), by field: checked by its schema, and its errors are the failure's `fields`. */
  input?: Readonly<Record<string, unknown>> | undefined
}

type BoardSnapshot<T, F, Id> = {
  /** Worded in the layer's language. */
  board: Board<T, F, Id>
  view: View<T, F, Id>
  columns: readonly BoardColumn[]
  /** Each column's cards, in order, the moves in flight already shown. */
  lists: Readonly<Record<string, readonly T[]>>
  rows: readonly T[]
  /** More cards matched than the board's `limit`. */
  truncated: boolean
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
}

type BoardControllerActions<T> = {
  refetch: () => void
  /** `board.checkMove` with the cards on the board, for the controller's session or an agent's. */
  checkMove: (row: T, to: string, options?: BoardMoveRun) => Decision
  /** The step a move there takes, for your own markup: `asks` says it needs an input, and `action` is its form's. */
  stepTo: (row: T, to: string, options?: Pick<BoardMoveRun, "session">) => WorkflowStep<T> | undefined
  /**
   * Moves the card at once and saves it; a failure puts it back and rejects with the `ServiceFailure`, a refusal
   * rejects with the tagged `ActionRefusedError` before anything changes.
   */
  move: (row: T, to: string, options?: BoardMoveRun) => Promise<unknown>
}

type BoardControllerOptions<T, F, Id> = {
  client: QueryClient
  /** Its filters and search; a `defineView` with the board's `view` options by default. */
  view?: View<T, F, Id> | undefined
  /** Always applies, under the view's. */
  filter?: Partial<F> | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type BoardController<T, F, Id> = Controller<BoardSnapshot<T, F, Id>, BoardControllerActions<T>> &
  BoardControllerActions<T> & {
    readonly boardId: string
  }
```

<!-- /reference -->

<!-- reference /react dashboard-controller -->

```ts
type DashboardTileState = ResolvedTile & {
  value: MetricValue | undefined
  isLoading: boolean
  error: ServiceError | undefined
}

type DashboardSnapshot = {
  /** Worded in the layer's language. */
  dashboard: Dashboard
  /** The tiles the session may read, each with its value. */
  tiles: readonly DashboardTileState[]
  isLoading: boolean
  /** The end of the periods the values cover. */
  now: number
}

type DashboardControllerActions = {
  refetch: () => void
  /** Changes the period end timestamp and reloads every tile for the new window. */
  setNow: (next: Date | number) => void
}

type DashboardControllerOptions = {
  client: QueryClient
  /** The end of every period: the time it was created by default. */
  now?: Date | number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type DashboardController = Controller<DashboardSnapshot, DashboardControllerActions> &
  DashboardControllerActions & {
    readonly dashboardId: string
  }
```

<!-- /reference -->

<!-- reference /react bulk-action-controller -->

```ts
type BulkSelection = {
  select(ids: readonly string[]): void
}

type BulkActionSnapshot<T> = ActionSnapshot<BulkResult<T>> & {
  failed: BulkResult<T>["failed"]
}

type BulkActionControllerActions<T, E extends string | number = never> = {
  /**
   * Runs it on `on`, rows or `view.selection.on(rows)`; the rows that failed stay selected, the others leave the
   * selection. Never rejects.
   */
  run: (on: ActionOn<T>, input?: unknown) => Promise<ActionResult<BulkResult<T>, E>>
  /** Runs it on the failed rows only, each with its own idempotency key; with none, runs nothing. Never rejects. */
  retryFailed: (input?: unknown) => Promise<ActionResult<BulkResult<T>, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

type BulkActionControllerOptions = {
  client: QueryClient
  selection?: BulkSelection | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  labels?: ActionLabels | undefined
  audit?: Audit | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type BulkActionController<T, E extends string | number = never> = Controller<
  BulkActionSnapshot<T>,
  BulkActionControllerActions<T, E>
> &
  BulkActionControllerActions<T, E> & {
    readonly actionId: string
  }
```

<!-- /reference -->

<!-- reference /react edit-conflict-controller -->

```ts
type EditConflictSnapshot<T> = {
  /** A save that found a newer version, until Reload, Save anyway or `dismiss`. */
  conflict: EditConflict<T> | undefined
  isPending: boolean
}

type EditConflictControllerActions<T> = {
  /**
   * Updates the record with the version it was read at (the cached one by default). A newer version on the server is
   * held as `conflict` and resolves `undefined`; any other failure rejects.
   */
  save: (change: Partial<T>, version?: Version) => Promise<T | undefined>
  /** Holds the conflict a write made elsewhere rejected with; `false` for any other error. */
  hold: (error: unknown) => boolean
  /** Drops the edit and shows the server's record in every cached copy and in `onReload`. */
  reload: () => void
  /** Sends the edit again over the newer version. Rejects, saying why, without a conflict. */
  saveAnyway: () => Promise<T | undefined>
  dismiss: () => void
}

type EditConflictControllerOptions<T> = {
  client: QueryClient
  session?: Session | undefined
  errors?: Errors | undefined
  audit?: Audit | undefined
  /** Default the app's language. */
  locale?: Locale | undefined
  /** The server's record after Reload: reset a form to it. */
  onReload?: ((row: T) => void) | undefined
  /** The record a save or Save anyway wrote. */
  onSaved?: ((row: T) => void) | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type EditConflictController<T> = Controller<EditConflictSnapshot<T>, EditConflictControllerActions<T>> &
  EditConflictControllerActions<T> & {
    readonly resourceKey: string
  }
```

<!-- /reference -->

<!-- reference /react feed-controller -->

```ts
type ResourceFeedSnapshot<T, S = undefined> = {
  /** Every page read so far, each row once. */
  rows: T[]
  /** The first page's, the one a poll reads again. */
  summary: S | undefined
  hasMore: boolean
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
}

type ResourceFeedControllerActions = {
  /** Does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
}

type ResourceFeedControllerOptions<F> = {
  client: QueryClient
  filter?: Partial<F> | undefined
  search?: string | undefined
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[] | undefined
  /** Default 25. */
  size?: number | undefined
  enabled?: boolean | undefined
  refresh?: RefreshPolicy | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type ResourceFeedController<T, S = undefined> = Controller<ResourceFeedSnapshot<T, S>, ResourceFeedControllerActions> &
  ResourceFeedControllerActions & {
    readonly resourceKey: string
  }
```

<!-- /reference -->

<!-- reference /react search-controller -->

```ts
type SearchSnapshot = {
  /** The last answer, kept while the next one loads. */
  results: SearchResults | undefined
  /** Typing hasn't paused yet, or the search is reading; `results.text` is the text it answered. */
  isFetching: boolean
  error: ServiceError | undefined
}

type SearchControllerActions = {
  /** Updates the search query text, debouncing by `search.debounce` before firing a new read. */
  setText: (text: string) => void
}

type SearchControllerOptions = {
  client: QueryClient
  /** Initial search text. Default `""`. */
  text?: string | undefined
  /** Default `true`. */
  enabled?: boolean | undefined
  session?: Session | undefined
  locale?: Locale | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type SearchController = Controller<SearchSnapshot, SearchControllerActions> &
  SearchControllerActions & {
    readonly searchId: string
  }
```

<!-- /reference -->

<!-- reference /react thread-controller -->

```ts
type ThreadSnapshot = {
  /** Oldest first, as a conversation reads. */
  messages: ThreadMessage[]
  /** `thread.checkRead(row)`, its reason in the controller's locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  isPending: boolean
}

type ThreadControllerActions<P> = {
  /** `thread.check(kind, row)` for each of the thread's kinds. */
  can: (kind: ThreadMessageKind) => Decision
  /** Reads older messages; does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
  /**
   * Posts through `thread.post`, then adds the message to the conversation and, when the answer holds the record,
   * updates it in every cached copy and refreshes the resource's lists. Rejects as `thread.post` does.
   */
  post: (input: ThreadPost) => Promise<ThreadPosted<P>>
}

type ThreadControllerOptions<P> = {
  client: QueryClient
  /** The record, for permission rules that read it. */
  row?: P | undefined
  /** Messages per read. Default 30. */
  size?: number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  labels?: ThreadLabels | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type ThreadController<P> = Controller<ThreadSnapshot, ThreadControllerActions<P>> &
  ThreadControllerActions<P> & {
    readonly threadId: string
  }
```

<!-- /reference -->

<!-- reference /react count-controller -->

```ts
type ResourceCountRead<F> = {
  key: string
  count: (filter: F, context: CountContext) => Promise<number>
}

type ResourceCountSnapshot = {
  count: number | undefined
  error: ServiceError | undefined
  isFetching: boolean
}

type ResourceCountControllerActions = {
  refetch: () => void
}

type ResourceCountControllerOptions<F = Record<string, unknown>> = {
  client: QueryClient
  /**
   * `interval` polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last
   * count. No polling by default.
   */
  refresh?: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  /** Polls while the page is hidden too. Default false. */
  refetchIntervalInBackground?: boolean | undefined
  enabled?: boolean | undefined
  /** Counts what a list searching for it shows; a `q` in `filter` is the search too. */
  search?: string | undefined
  /**
   * A count of its own, kept apart from the table's total: a "new since" endpoint the list's filter never carries.
   * `key` names it in the cache.
   */
  read?: ResourceCountRead<F> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type ResourceCountController = Controller<ResourceCountSnapshot, ResourceCountControllerActions> &
  ResourceCountControllerActions & {
    readonly resourceKey: string
  }
```

<!-- /reference -->

<!-- reference /react history-controller -->

```ts
type ResourceHistorySnapshot<T> = {
  /** Newest first, each with its changes. */
  entries: HistoryEntry<T>[]
  /** `check(ResourceAction.history, row)`, its reason in the controller's locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
}

type ResourceHistoryControllerActions = {
  /** Does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
}

type ResourceHistoryControllerOptions<T> = {
  client: QueryClient
  /** The record, for permission rules that read it. */
  row?: T | undefined
  /** Revisions per read. Default 20. */
  size?: number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  labels?: HistoryLabels | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

type ResourceHistoryController<T> = Controller<ResourceHistorySnapshot<T>, ResourceHistoryControllerActions> &
  ResourceHistoryControllerActions & {
    readonly resourceKey: string
  }
```

<!-- /reference -->

<!-- reference /react action-dialog-controller -->

```ts
type ActionDialogSnapshot<R> = ActionSnapshot<R> & {
  open: boolean
}

type ActionDialogControllerActions<R, E extends string | number = never> = {
  /** Opens or closes it; closing forgets the error, and a run still going finishes on its own. */
  setOpen: (open: boolean) => void
  /**
   * A second press while it runs gets the same promise; the next run of the same input keeps its idempotency key.
   * Never rejects: a failure keeps the dialog open with the error inside.
   */
  run: (input?: unknown) => Promise<ActionResult<R, E>>
  /** Forgets the last result, error and retry idempotency key. */
  reset: () => void
}

/** What `createActionDialog` takes: what it acts on as `on`, a row, rows or `view.selection.on(rows)`. */
type ActionDialogControllerOptions<T, R> = WithOn<ActionDialogBindingOptions<T, R>, T>

type ActionDialogController<R, E extends string | number = never> = Controller<
  ActionDialogSnapshot<R>,
  ActionDialogControllerActions<R, E>
> &
  ActionDialogControllerActions<R, E> & {
    readonly actionId: string
  }
```

<!-- /reference -->

<!-- reference /react draft-controller -->

```ts
type DraftControllerOptions = {
  session?: Session | undefined
  /** Asks before an in-app navigation through it leaves unsaved changes, as `useDraft` does with the `DataLayer`'s. */
  router?: RouterAdapter | undefined
  scope?: ControllerScope | undefined
  autoStart?: boolean | undefined
}

type DraftActions<V> = {
  change: (values: V) => void
  save: (values: V) => Promise<void>
  flush: () => Promise<void>
  load: () => Promise<StoredDraft<V> | undefined>
  checkRestore: () => Decision
  restore: () => StoredDraft<V>
  discard: () => void
  setDirty: (dirty: boolean) => void
}

type DraftController<V> = Controller<DraftSnapshot, DraftActions<V>> & {
  readonly draft: Draft<V>
}
```

<!-- /reference -->

## 21. Building: the first screen in one chunk

Rolldown, which bundles for Vite from version 8, often splits the modules the first screen needs into many small chunks: each part that loads later (a route, a dialog, a menu) shares some of them, and each set of sharers gets a chunk of its own. The page then downloads all of them before it's usable, and each chunk costs its imports and exports and the compression it loses on its own. `firstScreenChunk()` puts them back in one:

```ts
// vite.config.ts
import { firstScreenChunk } from "@eskais/app-sdk/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({ plugins: [react(), firstScreenChunk()] })
```

`vite build` then runs twice. The first pass builds the app with the same config without writing anything, and takes the modules of the entry chunk and of every chunk it imports statically: what every page load downloads, whichever route it opens. The second pass is the real build, with those modules in one group. Routes and other lazy parts keep their own chunks, so nobody downloads a route they don't open; a module a lazy part shares with the first screen is read from the first screen's chunk, which is already loaded.

- **What it costs:** the build's time, once more for the first pass, without minifying. The dev server doesn't change.
- **What it saves:** in the release benchmark (an order back office of ten screens, `tooling/release-bench`), the App SDK version's first screen goes from 518.0 to 447.8 KB of gzip with one screen, and from 525.0 to 452.4 KB with ten; the version written by hand, from 236.5 to 232.9 KB and from 250.7 to 243.3 KB.
- **When it builds as usual,** and says why in the build's output: a Vite before 8 (Rolldown is what takes the group), an app with more than one entry, a build with more than one output, or a first pass that fails. SSR, library and watch builds are left alone without a word.
- **With your own `codeSplitting` groups,** its group goes after them with a priority of 100, so a module of the first screen goes in it before any of yours.

<!-- reference /vite vite -->

```ts
/** What the plugin reads of Vite's resolved config. */
type FirstScreenConfig = {
  command: string
  root: string
  mode: string
  configFile: string | undefined
  inlineConfig: {
    build?: object
    [option: string]: unknown
  }
  build: {
    ssr: boolean | string
    lib: object | false
    watch: object | null
    rolldownOptions?: {
      input?: unknown
    }
  }
  logger: ViteLogger
}

/** The Vite plugin `firstScreenChunk` returns. */
type FirstScreenChunkPlugin = {
  name: string
  apply: "build"
  configResolved: (config: FirstScreenConfig) => Promise<void>
  outputOptions: (options: { codeSplitting?: CodeSplitting }) => {
    codeSplitting: CodeSplitting
  } | null
  onLog: (
    level: string,
    log: {
      code?: string
      id?: string
    },
  ) => boolean
}

/**
 * A Vite plugin that ships the modules every page load downloads in one chunk: a first pass finds the entry's chunk
 * and the chunks it imports statically, and the real build groups their modules. Routes and lazy parts keep theirs.
 * Without Rolldown (Vite before 8), with more than one entry, or if the first pass fails, it builds as usual and says why.
 */
declare function firstScreenChunk(): FirstScreenChunkPlugin
```

<!-- /reference -->
