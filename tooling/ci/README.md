# CI: what runs and where

`.github/workflows/ci.yml` starts with a `plan` job that runs `node tooling/ci/select.mjs`. It decides which unit tests,
browser checks, perf budgets and jobs a change needs, splits the browser checks into shards, and writes its reasons to
the run's summary. The required check is `passed`: a job the plan skipped passes, and a job that failed or was cancelled
fails it.

```sh
node tooling/ci/select.mjs                  # what a branch would run against origin/main, as the summary shows it
node tooling/ci/select.mjs --globals        # the global triggers, with the shared modules the graph adds
node tooling/ci/run-checks.mjs --suite=compiler --checks=shell,overlay
node tooling/ci/shards.mjs                  # the full matrix
```

## Full runs

Everything runs on the nightly run, `workflow_dispatch`, a `release-*` branch, a pull request with the `ci:full` label
(add it and re-run the jobs: the plan reads the labels again), and when a change touches:

- a global trigger (`globalTriggers` in `select.mjs`): the theme (`registry/styles/**`), `package.json` files and
  `bun.lock` (so every dependency, UI SDK's included), `tsconfig*.json`, the oxlint and formatter configs, the lint
  plugin and the shipped rules, the Vite and Vitest configs, the test setup and helpers, the showcase's entry
  (`main.tsx`, `index.css`, `index.html`), the check harness (`tooling/showcase-browser.mjs`), `tooling/ci/**` and
  `.github/**`;
- a shared module: a file under `registry/lib` or `registry/ui` that more than 15% of the registry's items reach
  through imports and `registryDependencies` (`utils`, `narrow`, `action-refusal`, `button`, `tooltip`, `link`,
  `scroll-area`, `field`, `dialog`…: `--globals` lists them);
- a deleted or renamed file;
- a file no rule covers.

A push to `main` runs what it changed since the commit before it (`github.event.before`), as its pull request did: a
merge doesn't run the browser and perf checks of components it didn't touch again. The nightly run still runs
everything, and a push whose previous commit GitHub doesn't give runs everything too.

## Narrowed runs

The selector builds the repository's import graph (`graph.mjs`): static and dynamic imports, `new URL(…, import.meta.url)`,
`import.meta.glob`, CSS `@import`, and the `@/…` and `@eskais/app-sdk` aliases. Then:

- **Items**: the registry items whose files reach a changed file, those whose `registry.json` entry changed, and every
  item that depends on one of them through `registryDependencies`.
- **Unit tests**: the test files that reach a changed file (what `vitest related` finds), plus the tests that read the
  repository's files at run time (`node:fs`, `child_process`, `import.meta.glob`: lint, registry and theme tests),
  which no import reaches and which always run with a code change.
- **Browser checks** (`checks.mjs`): a check covers its script and what it imports, the showcase pages its script
  names (`?demo=` values found in it, with everything those pages import), what every page loads (`main.tsx`'s static
  imports), and the home page, which imports every section, when it opens with `withShowcase`. `withShowcaseDemo`
  starts on `?demo=blank` instead, so a check that only visits its own demos runs only for them. `demos` and `paths` in
  `checks.mjs` add what a script builds at run time. A full run starts the checks with `--record`: each check logs every
  page it opens, and one that opens a page its entry doesn't cover fails, so the coverage can't drift.
- **Perf** (`tooling/perf/ci.mjs --select=…`): the key scenarios, layer counts and vitals targets whose fixture reaches a
  changed file, the gzip size of every affected item and, when `packages/app-sdk/src` changes, the first bytes of each
  App SDK primitive entry. A change under `tooling/perf/` runs all of it.
- **Jobs**: `consumer` for the registry, `public/r`, skills and packages; `mockup` (Linux and Windows) for the packages
  and their checks; `site` for the site, the registry, the packages and docs (the built pages, then the App SDK demo's agent check); `next` for App SDK and the Next example; `adoption` (`node tooling/app-sdk-adoption/run.mjs --check`, the App SDK
  adoption benchmark against its baseline) for App SDK, the registry's `ui` and `lib`, and the benchmark itself.
  Docs alone run the site and the formatter. `audit` (`bun audit`) runs only in
  full runs, so an advisory published today fails the nightly run and dependency changes, not an unrelated pull request.

## Shards

`shards.mjs` packs the selected checks of each suite, longest first, into shards of about six minutes (`minutes` in
`checks.mjs`, from CI's timings: each shard's summary shows the time each check took, to keep them current). The
`build` job builds the showcase once, and with React Compiler when a compiler check runs, and the shards download it.

The perf budgets run in three parts (`tooling/perf/parts.mjs`), each on a runner of its own: `keys` (the key scenarios
and the layer counts), `loads` (the first screens and the vitals) and `sizes` (the bundles and the App SDK entries,
which need no showcase build). A narrowed run starts only the parts with something selected. A kind of budget in no
part fails the plan, and `passed` fails unless every part the plan asked for passed. `bun run perf:ci` without `--part`
measures them all in one go, as `--update` must.
