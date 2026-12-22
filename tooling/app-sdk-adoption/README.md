# App SDK adoption benchmark

Five small apps measure what adopting App SDK costs and saves. Three exist without it and move onto it one step at a
time; two are built on it alone and write down every place they had to leave it. `report.md` has the last
measurement; `baseline.json` is what `--check` compares with, and the costs `app-sdk adopt` prints come from it.

```sh
node tooling/app-sdk-adoption/run.mjs                  # every app: the table, and report.md
node tooling/app-sdk-adoption/run.mjs a-fetch-crud     # one app
node tooling/app-sdk-adoption/run.mjs --check          # fails on a change against baseline.json (CI's `adoption` job)
node tooling/app-sdk-adoption/run.mjs --update         # writes baseline.json, report.md and adopt's costs
node tooling/app-sdk-adoption/run.mjs --serve a-fetch-crud:02-resource-list   # one state in Vite, with its backend
```

## The apps

| App                                                                        | Kind      | What it is                                                                                                                              |
| -------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `a-fetch-crud`                                                             | migration | a REST list with filters and page in the URL, a create form, an optimistic toggle on `fetch`                                            |
| `b-tanstack-query`                                                         | migration | queries, mutations, a bulk payment, a refused archive and a polled status on TanStack Query                                             |
| `c-aggregate-rpc`                                                          | migration | one payload with an ETag, RPC calls that answer `{ error }`, drafts, a pre-painted theme                                                |
| `d-back-office`                                                            | built     | customers, orders, an approval workflow with a quorum and an SLA, roles with a limit                                                    |
| `e-saas-billing`                                                           | built     | a plan with seat and project quotas, members, invoices with a payment to retry                                                          |
| `a-fetch-crud-staged`, `b-tanstack-query-staged`, `c-aggregate-rpc-staged` | migration | a, b and c moved only to stages 0 and 1: actions run as `app.as(user)`, then `mutationOptionsOf` and `defineQuery`, with no `DataLayer` |

An app is a folder under `apps/` with `app.json` (its title, kind and steps), `index.html`, `src/`, `server/` (the
backend it talks to, in memory: `createBackend()` answers `fetch`), `test/` and `package.json`, whose pins must be the
versions the repository installs. A migration's steps are overlays in `steps/NN-id/`: the files the step changes,
its tests included, and `remove` in `app.json` for the files it deletes. An app with a `base` in `app.json` starts from that app's
files and takes its own steps from them, so one existing app can be measured along two paths; its steps feed no
costs, since `adopt` names one piece per pattern. Each step names the `AdoptPattern`s it
replaces, the names `app-sdk adopt` reports, and the runner fails on a name the command doesn't know. A state is
materialized into `.work/` (ignored by git) by copying the app and each overlay in order.

## What is measured

- **Lines**: `src/` as `git diff --numstat` counts it between one state and the next.
- **Registry lines**: every file `shadcn add` would copy for the registry modules the build reached, with their
  `registryDependencies`.
- **Page bytes**: the production build that loads first (HTML, the entry chunk and its static imports, stylesheets),
  minified and gzipped at level 9 per file, as `tooling/perf/bundle.mjs` does. An app styled with the registry's theme
  builds twice: the second pass points Tailwind's `@source` at the registry files the first reached, as in a project
  that added only those items.
- **Behaviour**: each state's own tests. A step that makes a test fail changes behaviour; the report lists the ones the
  baseline accepts (a view writes the URL's parameters in its own order, a created row shows where the list sorts it).
- **Types**: `tsc` over `src`, `test` and `server`, with the TypeScript the repository pins.
- **Escapes**: each app's `ESCAPES.md`, one line per place it left a `define*` or wrote code of its own: a `[tag]`, "I
  had to … because …" and the place as a `path:line` in backticks. The runner checks the place exists and groups the
  tags: a need in two apps or more is a candidate primitive, in one a composition.

A step **pays off** when it removes more lines than it adds, or costs no bytes. `adopt` uses the same rule.

## Tests: the DOM and the headless layer

Every state keeps its DOM suite (Testing Library in jsdom) as the behaviour it must keep; it stands for the browser
tests a team writes. Where a step moves logic into App SDK, it adds headless tests (`*.node.test.ts`, in Node with no
DOM) over `createAppTest` from `@eskais/app-sdk/testing`. A DOM test **moves** when a passing headless test with the
same title checks what it checks. The report counts the DOM tests no headless test replaces ("Need a DOM") and the
time of the DOM suite against what is left of it plus the headless tests, from Vitest's per-test durations of passing
tests. All states run in one Vitest run, so the times are rough; `--check` holds the counts and the titles that
moved, never the times.

No state uses `createE2E`: none of the moved behaviour is visual (focus, layout, animation), and a state before App
SDK has no `AppTestHarness` to drive.

## `--check`

It fails when a test fails that the baseline didn't, a state has fewer tests, a moved test needs the DOM again, types
get worse, a step that paid off stops paying off, a step that doesn't pay off adds more bytes than 1% and 64 bytes
over the baseline, an escape points nowhere, or `packages/app-sdk/src/cli/adopt-costs.ts` isn't what the baseline
gives. Anything better is a note: run `--update` and commit `baseline.json`, `report.md` and the costs.
