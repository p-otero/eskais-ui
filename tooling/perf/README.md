# Performance harness

Measures keyboard and navigation performance in system Chrome (Playwright and CDP). The method and the results are in
`docs/perf/REPORT.md`.

```sh
bun run perf                      # everything, both builds, 1× and 4× CPU: about 50 minutes
bun run perf --only=list-1k,table --cpu=1 --skip=held,overlays,mount,site,bundle
```

| Option                                   | Effect                                                                                                                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--no-build`                             | reuse the builds in `tooling/perf/.builds/` (and the site's `dist`, built when missing)                                                                                                                                                  |
| `--builds=normal,compiler`               | which showcase builds; a name starting with `compiler` builds with React Compiler. `normal@before,normal@after` compares two builds of different sources: build one, change the source, build the other, then run both with `--no-build` |
| `--repeat=3`                             | runs the builds three times, a fresh browser each, in reverse order every other time                                                                                                                                                     |
| `--cpu=1,4`                              | CPU throttling rates                                                                                                                                                                                                                     |
| `--only=…`                               | scenario ids from `scenarios.mjs`, plus `overlays`, `site` and `bundle`                                                                                                                                                                  |
| `--skip=held,overlays,mount,site,bundle` | leave parts out                                                                                                                                                                                                                          |
| `--no-trace`                             | no Chrome trace (the main-thread breakdown comes from the trace at 1×)                                                                                                                                                                   |
| `--experiments`                          | run only the scenarios marked `experiment`, which inject a CSS change into the page                                                                                                                                                      |
| `--name=baseline`                        | writes `results/<name>.json` and `results/traces/<name>-…json`                                                                                                                                                                           |

## Budgets in CI

`bun run perf:ci` checks `tooling/perf/budgets.json` in a few minutes: React renders per key press (the most any of
20 presses caused, counted as the press's frame starts), the renders until the page settles (`rendersSettled`: from the press until
no commit lands for three frames after an idle moment, so a cascade a component defers past the paint counts; a press
that keeps committing for 3 s fails the run, naming the scenario), no commit at all in the second after a
scenario's last press (`idleCommits`, 0 unless a scenario declares its own: a loop slower than the quiet frames passes
as settled, a few renders per press, and only this catches it) and forced layouts per press in each listed scenario, the board's composited layers, and every
registry item's gzip size, what it loads first (`bundles`) apart from what comes on use (`lazyBundles`), with a budget of its own (`item: file`) for a file that waits for the item's own module, and the first bytes of an app that imports one App SDK primitive (`appSdkEntries`). Counts are exact on any machine, except that forced layouts get 0.1 per press of slack and
render counts above 20 get 5% (a virtualized list renders a few more rows when a scroll event lands a frame later);
sizes get 1% of headroom when written (`headroom.mjs`). Each press waits for the transitions the one before started to end, followed
by their `transitionrun` and `transitionend` events (asking the page for its animations would restyle it inside the
trace): a press whose scroll event lands while a scrollbar still fades in restyles inside the scroll listeners, and how
many presses landed in one depended on the machine's speed (Command's ↓ read 1.7 to 1.85 forced layouts per press on one
machine and up to 2.2 on CI; it reads 1.7 every time now). A scenario whose forced layouts move from run to run, like a virtualized list
measuring the rows a scroll brings in, declares its own `forcedSlack` (0.3 for the 10k list, ServerList,
MasterDetail, the combobox and the board's Tab, whose counts varied by that much on one build). `test:browser` runs it on the showcase it has just built; CI runs it in the `perf` job.

It also loads each showcase fixture under `vitals` in `budgets.json` cold five times on the slow 4G profile at 1×, in a
browser of its own (loads right after the key presses ran slower in the same browser, one of them 50% over the median),
and holds the median CLS at 0.01 or less. It shows the median LCP without judging it: on that profile LCP is the
transfer, which the gzip budgets already hold exactly, plus the render, whose wall time a busy machine stretches without
the page doing more (an LCP budget went over on a loaded machine). The shell loads three ways: at 1280px, on a 390px phone (`shell-phone`), and with a compact theme and a collapsed sidebar saved (`shell-compact-collapsed`). A fixture with `interactions` (the shell opens its search with Ctrl/Cmd+K and closes it) also holds `inputShift`, the shifts within 500 ms of those presses, which CLS leaves out, at 0.01: opening an overlay mustn't move the page.

It loads each resource screen under `firstScreens` cold (`first-screen.mjs`) and counts, without a clock: the commits
from the app's frame to the screen's header, 0 when both come at once, and the nodes the page makes until it stands
still, thrown away ones included (5% of slack). The rows are held back until the parts are here (`&latency=`), so the
count doesn't depend on which came first. A part that suspends the screen's first render hides it for 300 ms, the
time React holds what follows a `<Suspense>` fallback, however fast its module comes: the header came 5 commits late and
the table made 5,000 nodes instead of 2,100, while every other budget passed.

- Over budget: make the change fit, or raise the number in `budgets.json` and say why in the commit.
- A new registry item or scenario: `bun run perf:ci --update` writes today's values; commit them.
- A change that lowers a count: run `--update` too, so the budget holds the gain.

On a pull request CI passes `--select={"labels":[…],"layers":[…],"firstScreens":[…],"vitals":[…],"bundles":[…],"appSdkEntries":[…]}`: only the scenarios whose fixture reaches a changed file, the gzip size of the affected items and, when `packages/app-sdk/src` changes, the App SDK entries (`tooling/ci/README.md`). A change under `tooling/perf/` measures everything, and `--update` refuses a selection. CI runs the budgets in parts, each on a machine of its own: `--part=keys`, `--part=loads` and `--part=sizes` (`parts.mjs`).

A scenario can also set `pressCpuShare`, a ceiling on a key press's main-thread CPU time to its paint, p95 over 20
presses, as a share of a reference render (a fixed DOM of 600 paragraphs built, laid out and dropped) in the same page:
PrismPicker sets 0.45. CPU time is the page's own work, and the reference scales with the machine, so neither a slower
runner nor a busy one moves it (the medians stayed within 0.08 to 0.29 alone, with three runs at once and without a
GPU). It replaced key to next paint in wall time, which one busy moment on a shared runner moved by a frame or more
(VinylScrubber read 36.8 ms on CI and 10.1 ms on the rerun of the same commit). CI's runner has no GPU, so Chrome draws
a canvas there in software, on the main thread: `PERF_SOFTWARE=1 bun run perf:ci` (`--disable-gpu`) reproduces it
locally, `PERF_SOFTWARE=swiftshader` emulates GL in software too. The scenario's value is the median of five runs' p95,
each in a fresh page without the trace, and the output lists the lowest and highest run.

## Load and layout shift

`bun run perf:vitals` loads pages cold (a new browser context each time) on a slow 4G profile and reads TTFB, FCP,
LCP, CLS and INP from PerformanceObservers registered before the page's scripts: CLS is the largest session window of
shifts that no input caused, as web-vitals computes it, and INP the longest of four Tab presses after load. Each
result lists the worst run's shifts with the elements that moved, to find what to reserve space for.

```sh
bun run perf:vitals --builds=normal --sites=current --cpu=1,4 --repeat=3   # showcase blocks, docs site
bun run perf:vitals --builds=normal@before,normal@after --sites=before:<dist>,after:apps/site/dist --name=vitals-ab
```

Showcase targets: `backoffice` (an App SDK app), `shell` (also `shell-phone` and `shell-compact-collapsed`), `dashboard-grid`, `settings-page`, `document-workspace`, `master-detail`, and the
ServerDataTable and ServerList fixtures with an 800 ms server delay (`?delay=`), from loading to data. Site targets:
the landing page, the DataTable page and the Server data guide, and the DataTable page on a 390px phone and with a compact density, a small radius and a collapsed sidebar saved. `--network=none` drops the 4G profile, `--only=` picks
targets, `--name=` names `results/<name>.json`.

## Comparing two versions

```sh
bun run perf --builds=normal@before --only=list-1k,table --skip=overlays,mount,site,bundle   # builds the current source
# change the code
bun run perf --builds=normal@after --only=list-1k,table --skip=overlays,mount,site,bundle
bun run perf --no-build --builds=normal@before,normal@after --repeat=3 --only=list-1k,table --skip=overlays,mount,site,bundle --name=ab
node tooling/perf/compare.mjs ab   # medians, before → after
```

Other tools:

- `node tooling/perf/appearance-bench.mjs [--rounds=7]`: switches the showcase home page's theme to compact and back,
  and dark mode on and off, from its own controls (after `bun run build:showcase`): style recalculation, layout and
  main-thread ms in the second after each click with the idle page's subtracted, click to the next frame, and the
  transitions started, medians.
- `node tooling/perf/text-restyle.mjs [--rounds=7] [--mutation=text|data|element] [--drop=<regex> | --keep=<regex>] [--explain]`:
  the elements one DOM change on the showcase home page restyles, and the ms, from the trace's style recalculations
  (after `bun run build:showcase`). `--drop` deletes the rules whose selector matches before measuring, `--keep` every
  other rule, to bisect the stylesheet; `--explain` prints the invalidations Chrome scheduled and why.
- `node tooling/perf/board-agent-bench.mjs [--rounds=9] [--cpu=1]`: an agent's snapshot, `selectTask`, closing the
  task, `filter` and clearing it on the 200-task AgentTaskBoard, in the board and the table view: the page's CPU ms per
  call, medians (after `bun run build:showcase`; `SHOWCASE_OUT_DIR=tooling/perf/.builds/<build>` runs a perf build).
  `&agent` on a perf fixture's URL puts the agent on the page.
- `node tooling/perf/resource-load.mjs --build=<label>`, then
  `node tooling/perf/resource-load.mjs before after [--runs=7] [--cpu=1,4] [--network=4g] [--only=list,record,create,edit,open-now,…]`:
  an App SDK app of its own (`resource-app`: shell, lists, records and forms over an HTTP backend, gzipped, over
  HTTP/2), each load with a cold cache and the builds alternating: first paint, the rows or the form on screen, script
  and main-thread ms, and how long New takes to show the form, pressed at once or once idle, with its INP and layout
  shift. Medians, lowest and highest. It makes a certificate with `openssl` once.
- `node tooling/perf/marks-bench.mjs [--rounds=5] [--cpu=1,4]`: 100 fields with and without an assistant's mark on each
  (`?scenario=marks` and `marks-none`), after `bun run build:showcase`: main-thread, style and layout ms and the p95
  frame while scrolling, typing and hovering, medians, the two fixtures alternating. perf:ci holds both to the same
  renders and forced layouts per typed key.
- `node tooling/perf/bundle.mjs [items…]`: gzip size of registry items with their dependencies, and the UI SDK
  share.
- `node tooling/perf/app-sdk-entries.mjs [--modules] [--sdk=<folder>]`: the first-load gzip size of an app that imports
  one App SDK primitive (the entries in `packages/app-sdk/test/primitive-entries.ts`), built as an app is (a chunk it loads on
  demand, such as a run's failure wording, isn't first-load and reads from the entry), React and TanStack external,
  with the catalog parts it ships; `--modules` lists each entry's largest modules, `--sdk` measures another copy of
  `packages/app-sdk` (a release's, extracted with `git archive`) to compare. perf:ci holds each to `appSdkEntries`,
  measured plus 1%, and `entry-weight.test.ts` fails when one brings the whole catalog, React or a Zod it doesn't import.
- `node tooling/perf/layers.mjs <scenario> [build] [--glass | --theme=<name>] [--css=<rules>] [--settle=<ms>]`: composited layers and their
  reasons, counted after `--settle` ms (500 by default; 4000 lets the status pings end).
- `node tooling/perf/lens-bench.mjs [build] [--runs=3] [--frames=240]`: a `surface-floating` panel over the 200-card
  board while the board moves under it every frame, in glass, liquid without the lens and liquid, on the GPU and the
  `--disable-gpu` path, each at 1× and 4× CPU: frame times and busy ms per frame on the renderer main and compositor
  threads, the GPU main thread and the Viz compositor, from a trace.
- `node tooling/perf/three-first-frame.mjs [--dir=apps/site/dist] [--runs=5] [--software]`: visit to first 3D frame of
  `safe-vault` and `vinyl-scrubber` on the built docs site, cold and warm cache, CPU ×1 and ×4.
- `node tooling/perf/trace-chart.mjs <trace.json> <out.png> [press] [title]`: one key press as a flame chart.

Fixtures are `?demo=perf&scenario=<id>` in the showcase (`apps/showcase/src/perf/`). Run nothing else on the
machine while measuring: single runs at 4× vary by ±50%, so compare counts and repeated A/B runs.
