# Adopting App SDK in an app that already works

An app that loads with `fetch` + `useState`, or with TanStack Query, or over a backend that isn't REST, moves onto App SDK one piece at a time. Each step replaces one pattern, and the app's behaviour tests stay as they are: they say what the step may not change.

## Ask `app-sdk adopt` first

```sh
npx app-sdk adopt          # the whole project
npx app-sdk adopt src --json
```

It reads the project's own code (never tests, `server/` folders or route handlers, and it skips files that already import App SDK), and prints, for each pattern it finds, where it is, the piece that replaces it and what that replacement cost in App SDK's adoption benchmark:

- lines of your code removed (negative) or added,
- page bytes added, gzipped,
- DOM tests that could move to `createAppTest`, and the test time that saved.

`DataLayer` is paid once, before any pattern. A pattern **pays off** when it removes more lines than it adds or costs no bytes; otherwise the command says it **doesn't pay off yet**: do it when the screen needs what the piece brings (the session's scope, permissions, refresh, agents), not for its own sake. A pattern with no App SDK piece (a read of one payload with an ETag) says so: keep it by hand. The command never edits a file; it exits 0, or 2 on a usage error.

| Pattern            | It finds                                              | Replace it with                                                      |
| ------------------ | ----------------------------------------------------- | -------------------------------------------------------------------- |
| `fetchInEffect`    | a `useEffect` that fetches and sets state             | `defineResource` + `useResourceList`, or a block                     |
| `urlParams`        | filters or a page written to the URL by hand          | `useView`                                                            |
| `handWrite`        | a `POST`, `PUT`, `PATCH` or `DELETE` by hand          | `useResourceMutations`, or `defineAction` with a `request`           |
| `errorBody`        | reading an error body by hand after `!response.ok`    | `defineErrors()`: the server's sentence shows where it gives one     |
| `optimisticUpdate` | set, call, put it back on failure                     | `useResourceMutations().update(…, { optimistic: true })`             |
| `queryHook`        | `useQuery`                                            | `defineResource` + `useResourceList`                                 |
| `mutationHook`     | `useMutation`                                         | `defineAction` + `useAction`                                         |
| `bulkWrite`        | one request for many ids, or `Promise.all` over a map | `defineBulkAction(resource, { request })` or `{ batch }`             |
| `polling`          | `refetchInterval`, `setInterval`                      | `useResourceCount` or `useResourceList` with `refresh: { interval }` |
| `themeToggle`      | a `dark` class or `prefers-color-scheme` by hand      | `defineAppearance` + `NavAppearanceProvider`                         |
| `localDraft`       | form values kept in `localStorage`                    | `useDraft`                                                           |
| `inlinePermission` | `user.role === "admin"` around a control              | `defineApp({ permissions, me })` + `can: ({ has }) => …`             |
| `etagRead`         | `If-None-Match` and a 304                             | `defineQuery`, answering `QueryAnswer.unchanged` on a 304            |

The numbers are means over the benchmark's apps, measured on the version the command prints. Use them to order the work, not as a promise for your app.

## What the benchmark found

- **The data layer alone doesn't pay off.** It adds about 22 KB gzipped and removes nothing. Move a whole screen in the same piece of work: the list with its filters and page in the URL (`useView`) is where an app on `fetch` loses most of its code.
- **An app on TanStack Query already has the cache.** Swapping `useQuery` and `useMutation` for resources and actions adds lines and bytes until a bulk action or a block replaces hand-written UI. Keep the hooks and hand them `queryOptionsOf` and `mutationOptionsOf` from `@eskais/app-sdk/query`, so a run goes through the app's checks and audit, and a failure rejects with an `ActionMutationError` whose `reason` and `failure` keep the action's own errors; move to resources for what App SDK adds (the session's scope, agents, blocks), screen by screen.
- **What changes for a person**: `useView` writes the URL's parameters in its own order, and a created record shows where the list sorts it. Update the tests that pinned the old order on purpose, and only those.
- **The server's own sentences**: by default a failure shows the app's own words for its code or reason, then the server's sentence wherever it gives one, then the catalog's. An app that showed the server's message keeps it with no option; `defineErrors({ messageSource: ErrorMessage.catalog })` never shows it.
- **Appearance comes with its block.** `NavAppearanceProvider` brings the `nav-appearance` item; it pays off when the app shows the settings it draws, not for a lone toggle.

## Stages 0 and 1

An app can stop before the `DataLayer`. At stage 0 it keeps its fetch functions, its own `QueryClient` and its markup, and adds one file: its writes as actions over those functions (`defineAction<Ticket>()({ id, run: (row, input) => api.resolve(row.id, input) })`, or `defineBulkAction<Ticket>()({ id, batch })` for a selection, names the row type with nothing that runs), `defineApp({ actions })`, and `app.as(user).run(action, { on, input })`, whose `{ ok, value }` or `{ ok: false, message }` replaces the `try`/`catch` around its call. At stage 1 the mutations take `mutationOptionsOf(action, { me })` and a read that isn't a list (a polled status, one payload with an ETag) becomes a `defineQuery` under the app's own key, read with `queryOptionsOf(query, { me })` or `query.load()`. The data stays as it was, and the key gains the person's tenant and user at its end, so an `invalidateQueries` by the app's key still reaches it; an exact `getQueryData` or `setQueryData` takes `queryOptionsOf(query, { me }).queryKey`. `app-sdk check` doesn't report the fetch functions an action runs or a query reads (with the `lint-rules` item, which reads one file at a time, they take a disable comment naming the action); a list still on the app's own fetch until its screen moves takes `// oxlint-disable-next-line eskais/data-through-resource -- stage 1: moves with its screen`, so the check exits with 0 at every stage.

| Measured on 0.13             | Stages 0 and 1                                                      | Up to the `DataLayer` path's last step |
| ---------------------------- | ------------------------------------------------------------------- | -------------------------------------- |
| An app on `fetch` (a)        | +23.7 KB gzipped with TanStack Query, 4 of 6 tests still in the DOM | +83.3 KB, 3 of 6                       |
| An app on TanStack Query (b) | +14.3 KB, 1 of 4                                                    | +72.2 KB, 0 of 4                       |
| An aggregate RPC backend (c) | +14.1 KB, 3 of 5                                                    | +114.5 KB, 4 of 5                      |

Stage 0 is about 14 KB of that: `defineApp`, `defineAction` and `run`, worded from the parts of the English catalog their refusals use. The tests move to Node at once, since an action runs and refuses there as in the page.

## Tests: move logic out of the DOM

Keep every DOM test as the behaviour each step must keep. Once a step puts logic in App SDK, write its twin with `createAppTest` in Node (`references/testing.md`, Tier 1), under the same title; the DOM test can then go, or stay for what is visual (focus, layout, animation). In the benchmark, from a third to all of an app's DOM tests had a headless twin once it was moved, each in a few milliseconds.

A DOM test that set a filter and read the address, moved to Node under the same title:

```ts
// src/tickets/tickets.node.test.ts
import { defineApp, defineResource, defineValues, defineView, memoryRouter, memoryService } from "@eskais/app-sdk"
import { createAppTest } from "@eskais/app-sdk/testing"
import { afterEach, expect, test } from "vitest"

import { choice, number, text } from "@/components/ui/fields"

const tickets = defineResource("tickets", {
  one: "Ticket",
  other: "Tickets",
  service: memoryService({
    rows: [
      { id: 1, title: "Printer jam", status: "open" },
      { id: 2, title: "VPN drops", status: "resolved" },
    ],
  }),
  title: (row) => row.title,
  fields: {
    id: number(),
    title: text({ label: "Title", required: true }),
    status: choice(defineValues({ open: "Open", resolved: "Resolved" }), { label: "Status", filter: true }),
  },
})

const app = createAppTest(defineApp())
const view = defineView(tickets)
const detach = view.attach({ router: memoryRouter("/?status=open") })
afterEach(() => {
  detach()
  app.dispose()
})

test("reads the filter from the address", async () => {
  const list = app.list(tickets, { view })
  await app.settled()
  expect(list.getState().rows.map((row) => row.title)).toEqual(["Printer jam"])
})
```

- A list over a view: `defineView(…).attach({ router })` with `memoryRouter`, then `app.list(resource, { view })`.
- An action's refusal: its `decision.reason` is the catalog's key; word it with the locale to compare it with what the person reads.
- `useResourceMutations` and `useDraft` have no headless controller: their tests stay in the DOM.
- `app.reset()` doesn't settle while a view is attached to a router: give each such test its own `createAppTest(app)` and `dispose()` it.
- TanStack Query takes Node for a server and schedules no `refetchInterval` there. In a test of polling, call `environmentManager.setIsServer(() => false)` from `@tanstack/react-query` and put it back after.
