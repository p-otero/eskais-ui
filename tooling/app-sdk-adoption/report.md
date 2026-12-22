# App SDK adoption benchmark

Measured on `@eskais/app-sdk` 0.13.0 by `node tooling/app-sdk-adoption/run.mjs`. Written by the runner: don't edit it.

Lines are `src/` as `git diff --numstat` counts them. Registry lines are every file `shadcn add` would copy for the
registry modules the build reached, with their `registryDependencies`. Page bytes are the production build that loads
first (HTML, entry chunk and its static imports, stylesheets), minified and gzipped at level 9 per file, as
`tooling/perf/bundle.mjs` does. A step pays off when it removes more lines than it adds, or costs no bytes.

Tests: every state keeps its DOM suite (Testing Library in jsdom, standing for the browser tests a team writes) as
the behaviour it must keep. Headless tests (`*.node.test.ts`, `createAppTest` over App SDK's controllers in Node) are
added where a step moves logic into App SDK; a DOM test moves when a passing headless test of the same title checks
what it checks. "Need a DOM" counts the DOM tests no headless test replaces; the test time is the DOM suite's,
then what is left of it plus the headless tests, from Vitest's per-test durations.

## The apps

| App | Kind | Our lines | Registry lines | Page gzip | Tests per state | Need a DOM | Test time | Steps that pay off | Escapes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| a-fetch-crud | migration | 297 → 229 | 2752 | 67.9 KB → 143.6 KB | 6/6, 6/6, 6/8, 8/9, 8/9 | 6 of 6 → 3 of 6 | 0.43 s → 0.17 s | 3/4 | 8 |
| a-fetch-crud-staged | migration | 297 → 315 | 0 | 67.9 KB → 92.5 KB | 6/6, 8/8, 8/8 | 6 of 6 → 4 of 6 | 0.43 s → 0.26 s | 0/2 | 2 |
| b-tanstack-query | migration | 218 → 241 | 2752 | 77.2 KB → 144.4 KB | 4/4, 4/4, 5/5, 6/6, 7/7, 8/8 | 4 of 4 → 0 of 4 | 0.27 s → 0.11 s | 2/5 | 5 |
| b-tanstack-query-staged | migration | 218 → 251 | 0 | 77.2 KB → 93.4 KB | 4/4, 6/6, 7/7 | 4 of 4 → 1 of 4 | 0.31 s → 0.18 s | 0/2 | 3 |
| c-aggregate-rpc | migration | 227 → 265 | 25832 | 67.6 KB → 188.0 KB | 5/5, 5/5, 5/5, 5/5, 6/6 | 5 of 5 → 4 of 5 | 0.18 s → 0.36 s | 0/4 | 6 |
| c-aggregate-rpc-staged | migration | 227 → 252 | 0 | 67.6 KB → 80.9 KB | 5/5, 6/6, 7/7 | 5 of 5 → 3 of 5 | 0.20 s → 0.17 s | 1/2 | 1 |
| d-back-office | built | 306 | 59260 | 500.9 KB | 14/14 | 2 of 8 → 2 of 8 | 1.55 s → 0.64 s |  | 4 |
| e-saas-billing | built | 405 | 59418 | 502.1 KB | 7/7 | 3 of 5 → 3 of 5 | 1.01 s → 0.73 s |  | 8 |

## Each app, state by state

### a-fetch-crud: Tickets on fetch and useState

A REST list with its filters and page in the URL, a create form that shows the server's sentences, and an optimistic toggle, all on `fetch`, `useState` and `useEffect`. Moved the way `references/data-and-services.md` ("Moving fetch + useState onto a resource") says, one piece per step.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 297 | 0 | 219.2 KB | 67.9 KB |  | 6/6 | 6 of 6 | 0 | 0 | 0.43 s → 0.43 s | ok |  |
| 01-data-layer | DataLayer + createDataClient + historyRouter | +14 / −1 | 310 | 2752 | 294.1 KB | 92.8 KB | +24.9 KB | 6/6 | 6 of 6 | 0 | ±0 | 0.39 s → 0.39 s | ok | **doesn't pay off** |
| 02-resource-list | defineResource + restService + useView + useResourceList | +58 / −100 | 268 | 2752 | 437.7 KB | 139.3 KB | +46.5 KB | 6/8 | 4 of 6 | 2 | +2 | 0.26 s → 0.15 s | ok | pays off |
| 03-create | useResourceMutations().create + defineErrors({ messageSource: server }) | +27 / −43 | 252 | 2752 | 450.7 KB | 143.8 KB | +4.4 KB | 8/9 | 3 of 6 | 3 | +1 | 0.34 s → 0.16 s | ok | pays off |
| 04-optimistic-toggle | useResourceMutations().update(…, { optimistic: true }) | +10 / −33 | 229 | 2752 | 450.3 KB | 143.6 KB | −0.2 KB | 8/9 | 3 of 6 | 3 | ±0 | 0.36 s → 0.17 s | ok | pays off |

Behaviour that changed (tests that fail):

- `02-resource-list`: test/tickets.test.tsx > creates a ticket and shows it in the list
- `02-resource-list`: test/tickets.test.tsx > writes each filter to the address, in the order the person sets them
- `03-create`: test/tickets.test.tsx > writes each filter to the address, in the order the person sets them
- `04-optimistic-toggle`: test/tickets.test.tsx > writes each filter to the address, in the order the person sets them

### a-fetch-crud-staged: Tickets on fetch and useState, at stages 0 and 1

The same tickets app moved only as far as stages 0 and 1: its create and toggle become actions it runs as `app.as(user)`, then TanStack Query reads its list under its own key and runs the actions through `mutationOptionsOf`. No `DataLayer`, no resource, its URL code and data untouched.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 297 | 0 | 219.2 KB | 67.9 KB |  | 6/6 | 6 of 6 | 0 | 0 | 0.43 s → 0.43 s | ok |  |
| 01-actions | defineAction({ run }) over the app's functions + defineApp + app.as(user).run | +32 / −21 | 308 | 0 | 254.0 KB | 80.8 KB | +12.8 KB | 8/8 | 4 of 6 | 2 | +2 | 0.40 s → 0.25 s | ok | **doesn't pay off** |
| 02-query | useQuery with the app's key + mutationOptionsOf on the app's own QueryClient | +54 / −47 | 315 | 0 | 294.1 KB | 92.5 KB | +11.7 KB | 8/8 | 4 of 6 | 2 | ±0 | 0.41 s → 0.26 s | ok | **doesn't pay off** |

### b-tanstack-query: Invoices on TanStack Query

Queries and mutations on TanStack Query, a bulk payment the server takes in one batch request, an archive whose refusal the server words, and a polled sync status.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 218 | 0 | 252.5 KB | 77.2 KB |  | 4/4 | 4 of 4 | 0 | 0 | 0.27 s → 0.27 s | ok |  |
| 01-data-layer | DataLayer + createDataClient | +6 / −4 | 220 | 2752 | 293.1 KB | 92.5 KB | +15.3 KB | 4/4 | 4 of 4 | 0 | ±0 | 0.29 s → 0.29 s | ok | **doesn't pay off** |
| 02-resource-list | defineResource + restService + useResourceList | +55 / −29 | 246 | 2752 | 420.4 KB | 133.7 KB | +41.2 KB | 5/5 | 3 of 4 | 1 | +1 | 0.32 s → 0.22 s | ok | **doesn't pay off** |
| 03-archive-action | defineAction({ request }) + useAction + defineErrors({ messageSource: server }) | +18 / −19 | 245 | 2752 | 448.9 KB | 143.2 KB | +9.5 KB | 6/6 | 2 of 4 | 2 | +1 | 0.32 s → 0.19 s | ok | pays off |
| 04-bulk-pay | defineAction({ scope: bulk, request }) | +24 / −31 | 238 | 2752 | 449.6 KB | 143.5 KB | +0.3 KB | 7/7 | 1 of 4 | 3 | +1 | 0.32 s → 0.15 s | ok | pays off |
| 05-polling | useResourceCount({ read, refresh: { interval } }) | +15 / −12 | 241 | 2752 | 453.5 KB | 144.4 KB | +0.9 KB | 8/8 | 0 of 4 | 4 | +1 | 0.30 s → 0.11 s | ok | **doesn't pay off** |

### b-tanstack-query-staged: Invoices on TanStack Query, at stages 0 and 1

The same invoices app moved only as far as stages 0 and 1: its writes become actions it runs as `app.as(user)` inside the `useMutation` it already had, then `mutationOptionsOf` and a `defineQuery` on its own `QueryClient`. No `DataLayer`, no resource, its keys and data untouched.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 218 | 0 | 252.5 KB | 77.2 KB |  | 4/4 | 4 of 4 | 0 | 0 | 0.31 s → 0.31 s | ok |  |
| 01-actions | defineAction({ run }) over the app's functions + defineApp + app.as(user).run | +38 / −9 | 247 | 0 | 295.7 KB | 92.7 KB | +15.5 KB | 6/6 | 2 of 4 | 2 | +2 | 0.26 s → 0.18 s | ok | **doesn't pay off** |
| 02-query-options | mutationOptionsOf + defineQuery + queryOptionsOf on the app's own QueryClient | +20 / −16 | 251 | 0 | 297.9 KB | 93.4 KB | +0.7 KB | 7/7 | 1 of 4 | 3 | +1 | 0.28 s → 0.18 s | ok | **doesn't pay off** |

### c-aggregate-rpc: Projects over an aggregated, RPC backend

A backend that isn't REST: one aggregated payload with an ETag, RPC calls that answer `{ error }` with a 200, drafts kept in `localStorage`, and a light/dark toggle painted before the first frame by a script in `index.html`.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 227 | 0 | 217.9 KB | 67.6 KB |  | 5/5 | 5 of 5 | 0 | 0 | 0.18 s → 0.18 s | ok |  |
| 01-appearance | defineAppearance + NavAppearanceProvider (nav-appearance) | +33 / −32 | 228 | 24108 | 440.8 KB | 145.6 KB | +78.0 KB | 5/5 | 5 of 5 | 0 | ±0 | 0.39 s → 0.39 s | ok | **doesn't pay off** |
| 02-data-layer | DataLayer + createDataClient | +8 / −1 | 235 | 25832 | 507.7 KB | 168.0 KB | +22.4 KB | 5/5 | 5 of 5 | 0 | ±0 | 0.38 s → 0.38 s | ok | **doesn't pay off** |
| 03-drafts | defineDraft through useDraft | +22 / −16 | 241 | 25832 | 518.6 KB | 171.7 KB | +3.7 KB | 5/5 | 5 of 5 | 0 | ±0 | 0.41 s → 0.41 s | ok | **doesn't pay off** |
| 04-rpc-actions | defineAction({ run }) + defineApp({ feedback: { error: { place: FeedbackPlace.page } } }) + useAction + FeedbackRegion | +72 / −48 | 265 | 25832 | 562.7 KB | 188.0 KB | +16.3 KB | 6/6 | 4 of 5 | 1 | +1 | 0.42 s → 0.36 s | ok | **doesn't pay off** |

### c-aggregate-rpc-staged: Projects over an aggregated, RPC backend, at stages 0 and 1

The same projects app moved only as far as stages 0 and 1: its RPC calls become actions it runs as `app.as(user)`, then its one payload with the ETag a `defineQuery` that keeps the last data on a 304. No `DataLayer`, no appearance block, no TanStack Query.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before |  |  | 227 | 0 | 217.9 KB | 67.6 KB |  | 5/5 | 5 of 5 | 0 | 0 | 0.20 s → 0.20 s | ok |  |
| 01-actions | defineAction({ run }) over the app's call + defineApp + app.as(user).run | +39 / −12 | 254 | 0 | 252.7 KB | 80.4 KB | +12.9 KB | 6/6 | 4 of 5 | 1 | +1 | 0.28 s → 0.25 s | ok | **doesn't pay off** |
| 02-query | defineQuery({ read }) answering QueryAnswer.unchanged on a 304 | +14 / −16 | 252 | 0 | 254.0 KB | 80.9 KB | +0.4 KB | 7/7 | 3 of 5 | 2 | +1 | 0.27 s → 0.17 s | ok | pays off |

### d-back-office: A back office built on App SDK

Customers, orders and their approvals, built only with App SDK and its blocks: resources over REST, a status workflow, roles with a limit, the shell and an approvals screen.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app |  |  | 306 | 59260 | 1474.5 KB | 500.9 KB |  | 14/14 | 2 of 8 | 6 | 6 | 1.55 s → 0.64 s | ok |  |

### e-saas-billing: A SaaS workspace's plan, quotas and billing on App SDK

A workspace's plan with its seat and project quotas, members and projects, invoices with a failed payment to retry, built only with App SDK and its blocks over a fake backend.

| State | Piece | Lines (+/−) | Our lines | Registry lines | Page raw | Page gzip | Δ gzip | Tests | Need a DOM | Headless | Moved | Test time | Types | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app |  |  | 405 | 59418 | 1477.0 KB | 502.1 KB |  | 7/7 | 3 of 5 | 2 | 2 | 1.01 s → 0.73 s | ok |  |


## Escapes, grouped

Every place an app had to leave a `define*`, from each app's `ESCAPES.md`. A need in two apps or more is a candidate
primitive; in one, a composition of what exists.

| Rank | Need | Apps | Entries | Verdict |
| --- | --- | --- | --- | --- |
| 1 | `headless-gap` | a-fetch-crud, b-tanstack-query, b-tanstack-query-staged, c-aggregate-rpc, c-aggregate-rpc-staged, e-saas-billing | 8 | candidate primitive |
| 2 | `error-text` | a-fetch-crud, b-tanstack-query, b-tanstack-query-staged | 4 | candidate primitive |
| 3 | `non-collection-read` | b-tanstack-query, c-aggregate-rpc, e-saas-billing | 3 | candidate primitive |
| 4 | `time-in-state` | d-back-office | 4 | candidate primitive |
| 5 | `async-rule` | e-saas-billing | 3 | candidate primitive |
| 6 | `form-state` | a-fetch-crud, a-fetch-crud-staged | 2 | candidate primitive |
| 7 | `selection` | b-tanstack-query, b-tanstack-query-staged | 2 | candidate primitive |
| 8 | `server-message` | a-fetch-crud, b-tanstack-query | 2 | candidate primitive |
| 9 | `approval-quorum` | d-back-office | 2 | composition |
| 11 | `quota-usage` | e-saas-billing | 2 | composition |
| 12 | `computed-column` | d-back-office | 1 | composition |
| 13 | `draft-restore` | c-aggregate-rpc | 1 | composition |
| 14 | `first-paint-script` | c-aggregate-rpc | 1 | composition |
| 15 | `optimistic` | a-fetch-crud-staged | 1 | composition |
| 16 | `page-count` | a-fetch-crud | 1 | composition |
| 17 | `quota-gate` | e-saas-billing | 1 | composition |
| 18 | `rpc-error-body` | c-aggregate-rpc | 1 | composition |
| 19 | `singleton-record` | e-saas-billing | 1 | composition |
| 20 | `url-param-order` | a-fetch-crud | 1 | composition |

### `headless-gap`

- a-fetch-crud: I had to keep the optimistic toggle's test in the DOM because `useResourceMutations` has no headless controller in `createAppTest` (`steps/04-optimistic-toggle/src/ticket-row.tsx:7`)
- a-fetch-crud: I had to give each headless test an app of its own because `app.reset()` never settles while a view is attached to a router (`steps/02-resource-list/test/tickets.node.test.ts:19`)
- b-tanstack-query: I had to tell TanStack Query that Node isn't a server in the headless test, because it schedules no refetch interval without a `window` and the count never polls (`steps/05-polling/test/sync.node.test.ts:27`)
- b-tanstack-query-staged: I had to tell TanStack Query that Node isn't a server in the headless test, because it schedules no refetch interval without a `window` (`steps/02-query-options/test/sync.node.test.ts:24`)
- c-aggregate-rpc: I had to keep the draft's test in the DOM because `useDraft` has no headless controller in `createAppTest`, and Node has no `localStorage` (`steps/03-drafts/src/use-update-draft.ts:8`)
- c-aggregate-rpc: I had to keep the dark mode's test in the DOM because the appearance writes to `localStorage` and the `<html>` element (`steps/01-appearance/src/appearance.ts:6`)
- c-aggregate-rpc-staged: I had to keep the draft's and the dark mode's tests in the DOM, because stages 0 and 1 have nothing for `localStorage` or the `<html>` element (`steps/01-actions/src/project-card.tsx:16`)
- e-saas-billing: I had to keep the quota tests in the DOM because `useQuota` composes three hooks, and a hook of my own has no headless form unless I write it as a `defineController` (`src/billing/use-quota.ts:11`)

### `error-text`

- a-fetch-crud: I had to classify and word the list's error by hand because `useResourceList` hands a `ServiceError`, and `useErrorText` wants the classified one (`steps/03-create/src/tickets-page.tsx:16`)
- a-fetch-crud: I had to classify a failed toggle by hand to word it, because the mutation rejects with the raw failure (`steps/04-optimistic-toggle/src/ticket-row.tsx:13`)
- b-tanstack-query: I had to word the bulk payment's result by hand, because the action's `success` text isn't handed back to my own markup (`steps/04-bulk-pay/src/invoices-page.tsx:40`)
- b-tanstack-query-staged: I had to word the bulk payment's result by hand, because the action's `success` text isn't handed back to `useMutation` (`steps/02-query-options/src/invoices-page.tsx:26`)

### `non-collection-read`

- b-tanstack-query: I had to fetch the sync status by hand inside a count's `read` because it isn't a resource, and polling only comes with a resource (`steps/05-polling/src/sync-status.tsx:7`)
- c-aggregate-rpc: I had to keep the read of the whole state, with its ETag and 304, by hand because a resource is a collection behind one endpoint each, and nothing reads one payload for the page (`steps/04-rpc-actions/src/api.ts:9`)
- e-saas-billing: I had to give the one subscription a made-up id because a resource is a collection: nothing reads a single record at `/api/subscription` (`src/billing/resources.ts:87`)

### `time-in-state`

- d-back-office: I had to compute "waiting over two days" by hand because nothing knows how long a row has been in a state (`src/admin/sla.ts:4`)

### `async-rule`

- e-saas-billing: I had to hide the invitation and explain why by hand because a capability or a permission is synchronous and can't wait for a count (`src/members-screen.tsx:10`)
- e-saas-billing: I had to leave the downgrade check to the server because an action's input check can't read the workspace's usage (`src/billing/resources.ts:96`)

### `form-state`

- a-fetch-crud: I had to keep the form's values, pending state and errors in `useState` because `useResourceMutations` gives the call and nothing for a form of my own markup (`steps/03-create/src/ticket-form.tsx:12`)
- a-fetch-crud-staged: I had to keep the form's values and field errors in `useState`, because `useActionForm` needs a hook context these stages don't add (`steps/02-query/src/ticket-form.tsx:13`)

### `selection`

- b-tanstack-query: I had to keep the selected invoices in `useState` because a bulk action's selection lives in `ResourceTable`, and the app keeps its own table (`steps/04-bulk-pay/src/invoices-page.tsx:22`)
- b-tanstack-query-staged: I had to keep the selected invoices in `useState` and turn the ids back into rows for `on` (`steps/01-actions/src/invoices-page.tsx:58`)

### `server-message`

- a-fetch-crud: I had to ask for the server's own message with `defineErrors` because by default the SDK words a 422 in its own text, and the form showed the server's sentence (`steps/03-create/src/app.tsx:11`)
- b-tanstack-query: I had to ask for the server's own message with `defineErrors` because by default the SDK words a refusal in its own text, and the app showed the server's sentence (`steps/03-archive-action/src/app.tsx:9`)

### `approval-quorum`

- d-back-office: I had to count the approvals in the backend's approve route and answer 202 until a second manager approves an order above €10,000, because App SDK leaves an approval to the backend and only shows its reason (`server/backend.ts:52`)
- d-back-office: I had to keep an `approvedBy` field on the order so `can` refuses a second approval by the same manager, because the 202 says why the order waits, not who approved it (`src/admin/schemas.ts:32`)

### `derived-aggregate`


### `quota-usage`

- e-saas-billing: I had to combine the plan's limits with two counts by hand because nothing compares a usage with a limit read from another record; a metric's `target` is a constant (`src/billing/use-quota.ts:11`)
- e-saas-billing: I had to word "3 of 3" in the meter by hand because a count has no limit to show against (`src/usage-screen.tsx:12`)

### `computed-column`

- d-back-office: I had to give `submittedAt` a cell of my own with `withUi`, and its control again, because a cell replaces the field's formatting and gets its row untyped (`src/waiting-cell.tsx:9`)

### `draft-restore`

- c-aggregate-rpc: I had to put a stored draft back in an effect of my own because `useDraft` only offers it, after its `load()`: the card can show for a moment with the field empty, so the reload test waits for the text (`steps/03-drafts/src/use-update-draft.ts:9`)

### `first-paint-script`

- c-aggregate-rpc: I had to keep a hand-written script in the page that reads App SDK's stored appearance before the app loads, because nothing ships that script (`steps/01-appearance/index.html:7`)

### `optimistic`

- a-fetch-crud-staged: I had to keep the toggle's optimistic state by hand, because `mutationOptionsOf` runs the action and leaves the cache to the app (`steps/02-query/src/ticket-row.tsx:9`)

### `page-count`

- a-fetch-crud: I had to work out the number of pages by hand from a `total` that may be exact, estimated or missing (`steps/03-create/src/tickets-page.tsx:18`)

### `quota-gate`

- e-saas-billing: I had to write the invitation as an action that calls `create` because the list's own create button can't be turned off by a quota (`src/billing/resources.ts:105`)

### `rpc-error-body`

- c-aggregate-rpc: I had to build a `ServiceFailure` by hand for a refusal the server answers as `{ error }` with a 200, because no error format reads it (`steps/04-rpc-actions/src/actions.ts:16`)

### `singleton-record`

- e-saas-billing: I had to lay out the plan's card by hand because a record page sits under its resource's list, which a single subscription doesn't have (`src/plan-screen.tsx:9`)

### `url-param-order`

- a-fetch-crud: I had to accept the view's order of URL parameters because it writes them in a fixed order (search first), not in the order the person set them, and no option keeps the app's (`steps/03-create/src/tickets-page.tsx:11`)

## What each pattern cost

`app-sdk adopt` estimates from these: lines and bytes per occurrence, the mean of the steps that replaced it.

| Pattern | Lines | Gzip | Raw | Registry lines | DOM tests moved | Test time saved | Measured in |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `bulkWrite` | −7 | +0.3 KB | +0.6 KB | ±0 | 1 | 43 ms | b-tanstack-query/04-bulk-pay |
| `dataLayer` | +7 | +20.9 KB | +60.8 KB | +2409 | 0 | 0 ms | a-fetch-crud/01-data-layer, b-tanstack-query/01-data-layer, c-aggregate-rpc/02-data-layer |
| `errorBody` | +1 | +4.5 KB | +12.7 KB | ±0 | 0.4 | 25 ms | a-fetch-crud/03-create, b-tanstack-query/03-archive-action, c-aggregate-rpc/04-rpc-actions |
| `fetchInEffect` | −21 | +23.3 KB | +71.8 KB | ±0 | 1 | 54 ms | a-fetch-crud/02-resource-list |
| `handWrite` | +1 | +4.5 KB | +12.7 KB | ±0 | 0.4 | 25 ms | a-fetch-crud/03-create, b-tanstack-query/03-archive-action, c-aggregate-rpc/04-rpc-actions |
| `localDraft` | +6 | +3.7 KB | +10.9 KB | ±0 | 0 | 0 ms | c-aggregate-rpc/03-drafts |
| `mutationHook` | ±0 | +3.2 KB | +9.5 KB | ±0 | 0.3 | 6 ms | b-tanstack-query/03-archive-action |
| `optimisticUpdate` | −23 | −0.2 KB | −0.4 KB | ±0 | 0 | 4 ms | a-fetch-crud/04-optimistic-toggle |
| `polling` | +3 | +0.9 KB | +3.9 KB | ±0 | 1 | 26 ms | b-tanstack-query/05-polling |
| `queryHook` | +26 | +41.2 KB | +127.4 KB | ±0 | 1 | 106 ms | b-tanstack-query/02-resource-list |
| `themeToggle` | +1 | +78.0 KB | +222.9 KB | +24108 | 0 | 0 ms | c-aggregate-rpc/01-appearance |
| `urlParams` | −21 | +23.3 KB | +71.8 KB | ±0 | 1 | 54 ms | a-fetch-crud/02-resource-list |
