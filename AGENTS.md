# Eskais UI: agent instructions

Eskais UI is a shadcn-style registry of React components built on Vercel UI SDK (`@ui-sdk/core`, `@ui-sdk/react`).

## Before building or changing a component

1. **Read the UI SDK docs first.** Load the `ui-sdk` skill (`.agents/skills/ui-sdk/SKILL.md`), then read `node_modules/@ui-sdk/react/docs/llms.txt` and the page of every component you touch. Don't guess the API: UI SDK is in beta and changes.
2. Read `skills/eskais-ui/SKILL.md` and its `references/` for the conventions of this registry, and "Add a component" below.

## Rules

- Every operable control is a UI SDK part. A bare `<button>` or `<input>` is invisible to agents. Never hand-roll a role UI SDK ships (dialog, menu, listbox, combobox, tabs…).
- One approved exception: `ScrollArea` is our own `definePrimitive` (`scroll-area-primitive.ts` and its `scroll-area-*` modules), started from UI SDK's and kept to its parts, slots, attributes, CSS variables and controller. UI SDK's (beta.10 to beta.13) asks for a spare frame on every scroll and reads every focusable element below the viewport again on each tabindex change below it, which a roving tree or grid makes on every arrow key; ours updates in the scroll event and checks only the nodes a mutation touched. Keep it in step with UI SDK's behaviour when UI SDK changes, and go back to UI SDK's once it is as fast.
- Behavior UI SDK doesn't ship goes in a `definePrimitive` primitive with explicit `agent.actions`, rendered with `createParts`.
- An agent action that doesn't run throws with why. UI SDK's bridge reports `ok: true` for any action that returns, so `return false` tells an agent nothing. Use `@/lib/action-refusal` (the `action-refusal` item): `settled(change(...) or !dispatch(...), action, { reason, event })` for a change the app cancelled (`details.cancel()`: "`start` was refused by the app."), and `unavailable(action, why, { reason, event })` for a state that doesn't offer it ("`start` isn't available while listening."). Both throw an `ActionRefusedError` only for a call with no press behind it (no event and reason `imperative`: an agent's step, a controller, app code) and return `false` to a person's press, so pass the press's `reason` or `event` from every handler. An action that names an end state (`open`, `close`, `expand`, `setCollapsed`) returns `true` when it's already there; one that moves (`start`, `next`, `undo`) throws when there's nowhere to go. Keep the throw synchronous: a promise that rejects after the step ends doesn't fail it.
- Import UI SDK from its public entries (`@ui-sdk/react/dialog`), never `internal/*`.
- Every control has an accessible name. Style from `data-slot` and state attributes with the semantic tokens in `registry/styles/theme.css`.
- Destructive actions carry `data-agent-confirm`.
- Links follow on mouse press (`@fast-link/core`, through `Link`, `NavigationMenuLink` or `FastLinkRegion`), for navigation only: a press can't be cancelled by moving away (WCAG 2.5.2), so actions stay on `Button`s and menu items, and a link that confirms or changes something gets `fast={false}`. `data-no-fast-link` on an ancestor (`<body>` for the whole app) opts out. A `#/…` href is a hash route and follows on press (`location.hash` or `onFollow`); other `#…` hrefs are in-page anchors and stay native (`data-fast-link-hash-prefix` changes the prefix).
- Registry code (`registry/**`) must run in consumer browsers and in Node/npm/pnpm projects: no `bun`, `bun:*` or `node:*` imports.
- Registry code passes strict consumers' type-aware lint: `bun run lint` also runs, as errors on `registry/**` (`tooling/oxlint-type-aware.json`), every type-aware rule oxlint has from typescript-eslint's `strict-type-checked` (`no-unnecessary-condition`, `no-unsafe-*`, `no-deprecated`, `no-confusing-void-expression`, `unbound-method`, `no-base-to-string`, `prefer-promise-reject-errors`…), plus `no-unsafe-type-assertion` and `restrict-template-expressions`. The plain run reports a disable comment for a type-aware rule as unused, so fix the code instead: a type signature for a member read off its object (`subscribe: () => …`, not `subscribe(): …`), a block body for a call that returns nothing, `stringOf` from `@/lib/narrow` for a value of any type, a type guard rather than `instanceof` on a generic class, `throwIfAborted()` after a wait rather than rejecting with the signal's reason. Two overrides in that config, mirrored in the shipped `eskais-ui-strict.oxlintrc.json`, are the only exceptions: `registry/rules/*.js` (plain JS over an untyped AST) skip the `no-unsafe-*` rules, and `lib/narrow.ts` its casts. Convert a non-string in a template literal with `String()` or a formatter. Instead of an `as` that narrows, narrow at runtime (`isRecord`, `isOneOf`, `isStringArray`, `isElementOf` from `@/lib/narrow`), let a generic carry the type, use `satisfies`, parse a boundary (JSON, storage, the URL), write `x[i]!` for an index known to be in range, and `cssVars({ "--x": 1 })` from `@/lib/utils` for custom properties. Where none fits (an upstream type gap, a generic variance limit), call `assumeType<T>()` with a comment above it saying why; `test/unsafe-casts.test.ts` holds the count, and only `lib/narrow` may disable the rule.
- No default copy in a specific language, except overridable accessible labels.
- Every interface gets the agent test (see the ui-sdk skill, `references/agent-ready.md`).

## Add a component

1. Read the UI SDK page for the component. If UI SDK ships it, style its parts; don't reimplement.
2. If it doesn't, write a primitive with `definePrimitive` (`agent.actions` last) next to the component, as `search-field-primitive.ts` does, and render it with `createParts`.
3. Never give a `registry/lib` file and a `registry/ui` file the same basename: `shadcn add` rewrites imports by basename and points one at the other in the consumer.
4. Use `cnState` from `@/lib/utils` so a consumer's `className` can still be a function of state.
5. A UI SDK part keeps its own `data-slot` over a prop. To give a part built on one (or on `Button`) its own slot, set it on the rendered element: `render={(part) => <button {...part} data-slot="list-item-primary" />}`. `test/data-slot.test.tsx` fails on a `data-slot` prop passed to one, or to a component that passes its props on to one.
6. Size and shape it with the tokens below so every theme applies.
7. Add tests in `test/`: behavior with Testing Library, `mount`/`checkServer` for primitives, the agent test, `allow` refused/approved for anything with `data-agent-confirm`, and for each action an app can cancel or a state can forbid, an agent step that fails with the message while the state stays (`test/agent-refusals.test.tsx`). `node tooling/agent-bridge-check.mjs` drives the showcase's WebMCP tools from outside the page.
8. Add the item to `registry.json`, run `bun run verify` and commit `public/r`.

## Agent skills

`skills/eskais-ui`, `skills/eskais-perf`, `packages/mockup/skills/eskais-mockup` and `packages/app-sdk/skills/eskais-app-sdk` ship to consumers as the `eskais-ui-skill`, `eskais-perf-skill`, `eskais-mockup-skill` and `eskais-app-sdk-skill` registry items (`registry:file` with a `~/.agents/skills/<name>/` target). They are written for a project that installs Eskais UI, not for this repository: no `registry/`, `tooling/` or AGENTS.md paths. A new file in a skill joins its item's `files`. `eskais-app-sdk` also ships in the npm package, and every App SDK block lists `eskais-app-sdk-skill` in `registryDependencies`; `test/registry-skills.test.ts` checks the targets, the references and `public/r`.

The mockup CLI ships the same way as `eskais-mockup-cli`: every file of `packages/mockup/src` lands in `~/.agents/tools/eskais-mockup/`, and consumers run `bun .agents/tools/eskais-mockup/cli.ts`. shadcn copies a `registry:file` as it is, without rewriting imports, so those files import only `node:*` and each other by relative path, and find their assets beside themselves. `src/version.ts` holds the release for `--version`: `bun run registry:build` writes it from `package.json`, and the `version` script reruns the build on `bun pm version`. `test/registry-mockup-cli.test.ts` checks the item, and runs the copy in `public/r` from another folder.

The same source is the npm package `@eskais/mockup` (`packages/mockup`), whose bin is still `eskais-mockup`: consumers install it first (`npm install -D -E @eskais/mockup@<version>`) and then run `npx eskais-mockup`, never `npx eskais-mockup` alone: the unscoped `eskais-mockup` on npm is our placeholder (`packages/mockup-name`), whose bin only prints the scoped install and exits with 1. It keeps its own version (0.0.1) apart from the release's, and `tooling/mockup-name-release.mjs` has the release publish it only when npm lacks that version. What differs between the two is an `Engine` (`src/engine.ts`): `src/bun-engine.ts` for the copied source, `npm/node-engine.ts` for npm, which bundles with Rolldown (pinned, its one dependency: no install script, which pnpm 12 would refuse) and type-checks with the project's TypeScript. Only `npm/` may import a package, and a change to one engine goes to both. `packages/mockup/build.mjs` writes `dist/`, which isn't committed; `packages/mockup/LICENSE` is a copy that a test compares. The version is the library's: `registry:build` writes it into `src/version.ts` and `packages/mockup/package.json`. `node tooling/mockup-package-check.mjs <npm|pnpm|yarn|bun>` installs the packed tarball into clean projects and runs every command; CI does it with npm and pnpm on Linux and Windows. Publishing a GitHub release runs `.github/workflows/npm.yml`: it checks the tag against the version, skips a version npm already has, tests the packed tarball and publishes it with provenance, with the `NPM_TOKEN` secret in that step only. To retry, run the workflow from the release's tag.

## Spacing

Spacing is chosen by role. The values change with the density (compact is tighter, see "Density and radius"), so never hand-pick a number.

| Utility                           | Role                                                                            | Default           | Compact             |
| --------------------------------- | ------------------------------------------------------------------------------- | ----------------- | ------------------- |
| `gap-inline`                      | icon + text, or parts inside one control, chip or row                           | 0.375rem          | 0.25rem             |
| `gap-items`                       | siblings in a list or stack: cards in a column, chips, buttons, form fields     | 0.5rem            | 0.375rem            |
| `gap-group`                       | groups inside a surface: header vs body, dialog sections                        | 1rem              | 0.75rem             |
| `gap-section`                     | surfaces on a page: board columns, stat cards, a page's blocks                  | 1.5rem            | 1rem                |
| `px-inset-chip` / `py-inset-chip` | pills, badges, chips, kbd                                                       | 0.5rem / 0.125rem | 0.375rem / 0.125rem |
| `px-inset-item` / `py-inset-item` | menu and list items, small cards (task card, usage tile), table cells           | 0.625rem / 0.5rem | 0.5rem / 0.375rem   |
| `px-control-x`                    | buttons, inputs, selects                                                        | 0.875rem          | 0.625rem            |
| `p-inset-surface`                 | cards, dialogs, panels, popovers                                                | 1.5rem            | 1rem                |
| `p-control-inset`                 | the rim of a control-height bar around `-sm` items: tab list, segmented control | 2px               | 2px                 |

`inline`, `items`, `group`, `section`, `inset-surface` and `control-inset` are Tailwind spacing values, so every spacing utility takes them: `p-inline` pads a menu's popup like parts of one control, `pb-group` separates an accordion panel, `-mx-inline` lets a menu separator bleed through that padding. The chip and item insets exist only as `px-`/`py-`; for a negative bleed or an offset tied to them, use the variable: `-mx-(--item-padding-x)`, `start-(--item-padding-x)`.

1. In `registry/**`, spacing (padding, margin, gap, `space-x/y`, inset offsets used as spacing) uses only role tokens. Allowed: `0`, `px` and 1px optical nudges. Anything else needs `// oxlint-disable-next-line p-otero/spacing-tokens -- <reason>`. `p-otero/spacing-tokens` enforces this.
2. A component never sets outer margin. The parent spaces its children with `gap-*`.
3. Choose by relationship, not by look: parts of the same thing use `gap-inline` (inside one control or row) or `gap-items` (siblings); distinct groups use `gap-group`; separate surfaces use `gap-section`.
4. Sizes (`size-*`, `h-*`, `w-*`) are not spacing. Leave them, but prefer the tokens (`h-control`, `size-control-sm`).

## Theme item

`bun run registry:build` copies `registry/styles/*.css` into the theme items of `registry.json` (`tooling/sync-theme.ts`). shadcn mirrors every `cssVars.light`/`dark` entry into the consumer's `@theme inline`, as `--color-x: var(--x)` for a value that starts with `hsl`, `rgb`, `#` or `oklch` and as a self-reference `--x: var(--x)` for anything else.

1. Only a colour with its own `--color-x` in `@theme inline` goes to `cssVars`; sync-theme moves seeds, shapes, shadows and colours computed with `var()`, `color()` or `color-mix()` to `css` rules on `:root` and `.dark`. A test fails otherwise.
2. `@theme inline` defines the whole radius scale, `sm` to `4xl`, so it replaces the one `shadcn init` writes.
3. The base rules use the `@apply` lists `shadcn init` writes; shadcn merges an item's `@apply` into an existing one.
4. `node tooling/consumer-check.mjs` installs the theme into the stylesheet `shadcn init` writes (`tooling/fixtures`) and fails on a self-reference, a leftover radius, a duplicated base rule or a second `add` that changes the file, also after Prettier has formatted it.
5. shadcn merges a rule by its exact selector or at-rule params, and formatters put each selector of a list on its own line and wrap past 80 columns. So sync-theme writes one rule per selector, and every key in an item's `css` fits in 80 columns at four spaces per level; a test fails otherwise. Write a long `@supports not (a or b)` as two nested `@supports not`.

## Density and radius

Two independent axes, each an attribute on `<html>` or any element, nested freely. Every component follows both through tokens: never branch on them.

| Attribute              | Values                           | Sets                                                                                                                                    | Item            |
| ---------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `data-density`         | `default` (or none), `compact`   | control heights and padding, every spacing role, the type steps, `--floating-offset`, sidebar, board and panel widths                   | `theme-compact` |
| `data-radius`          | `none`, `sm`, `md`, `lg`, `full` | `--radius`, `--control-radius`, `--choice-radius`, `--surface-radius`, `--floating-radius`; without it they derive from `--radius` (lg) | `theme`         |
| `data-theme="compact"` | preset                           | compact density (unless `data-density` is set), the md radius (unless `data-radius` is set) and a flatter `--surface-shadow`            | `theme-compact` |
| `data-board-density`   | `comfortable`, `compact`, `auto` | an `AgentTaskBoard`'s own density (its `density` prop): compact spacing and controls, narrower columns, the page's type and radius      | `theme-compact` |

1. `createAppearance({ density, radius, storage: { density, radius } })` and `<Appearance>` keep both on `<html>` (`appearance.density.set("compact")`, `appearance.radius.set("sm")`); `"default"` leaves the attribute off.
2. `data-radius` wins over `data-theme="compact"` on the same element, and `data-density="default"` beside it keeps only its shape. `[data-density="default"]` restores the defaults inside a compact scope; a test keeps it equal to `:where(:root)`.
3. `node tooling/shell-check.mjs` renders every density × radius pair at 1100px and 390px: nothing overflows, compact shortens controls at every radius, and `none` and `full` reach buttons, sidebar items and cards at both densities.
4. A token derived from another with `var()` computes where it's declared, so one that follows the density (`--sidebar-rail-width`) is declared again in every density rule; `test/theme-density.test.ts` keeps the default rule equal to `:where(:root)`.
5. A region takes its own density with `data-density` on its root. `Sidebar density` (Shell `sidebarDensity`) does that on the sidebar and its drawer; the page around it keeps its own, which shell-check measures both ways (a compact sidebar in a default page, a default one in a compact page) with the rail and every radius, glass and liquid.

| Sidebar token                   | Prop                | Default                                           | `"compact"`                                             |
| ------------------------------- | ------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `--sidebar-group-gap`           | `groupGap`          | `gap-group` (1px between collapsible groups)      | `gap-items`                                             |
| `--sidebar-group-header-height` | `groupHeaderHeight` | a label's line, a collapsible trigger's `control` | the label's line at `--type-meta-leading`, `control-sm` |

The registry never declares these two: the parts read them with their default as the fallback, so a consumer sets them in CSS on the sidebar or any ancestor, or passes a length or `var()` to the prop. `"compact"` is a `data-group-gap` or `data-group-header` attribute on the sidebar's root, since one length can't serve a label and a trigger.

## Elevation

Two levels: surfaces (`shadow-surface`, `rounded-surface`, `backdrop-surface`) and floating UI. Controls carry a small lift of their own (`shadow-control`, `shadow-control-thumb`).

| Token                    | Utility                                      | Default                                                                                 | Compact / glass / dark                                 |
| ------------------------ | -------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `--floating-shadow`      | `shadow-floating`                            | three layers, up to `0 16px 36px -8px` at 14%                                           | dark: deeper, with a 5% top highlight; glass: its own  |
| `--floating-radius`      | `rounded-floating`                           | a `-sm` item's radius plus `gap-inline` (22px), concentric                              | `data-radius`: from 0 (none) to the item's pill (full) |
| `--floating-backdrop`    | `backdrop-floating`                          | `blur(16px) saturate(1.5)`                                                              | glass: 1.5 × `--glass-blur`                            |
| `--floating-opacity`     | `bg-floating` (popover colour at this alpha) | 85%; 100% without `backdrop-filter` or with reduced transparency                        | glass: `--glass-opacity` + 15%                         |
| `--floating-border`      | `border-floating-border`                     | foreground at 10% (light), white at 12% (dark)                                          |                                                        |
| `--floating-offset`      | `bottom-floating`, `p-floating`…             | 1rem: a `Floating` bar's distance from its container's edge                             | compact density: 0.75rem                               |
| `--control-shadow`       | `shadow-control`                             | Tailwind's `shadow-xs`: fields, checkboxes, radios, switch track                        | flat: none                                             |
| `--control-thumb-shadow` | `shadow-control-thumb`                       | Tailwind's `shadow-sm`: switch, slider and segmented thumbs, the colour picker's handle | flat: none                                             |

`surface-floating` combines them (border, radius, popover fill, shadow, backdrop, popover text colour); popovers, menus, select and combobox lists, date picker, hover card, navigation menu and toasts use it. Dialogs and drawers take the shadow, border and radius but are opaque reading surfaces (`bg-popover`, no backdrop blur) in every theme, glass included: a translucent fill over the dimmed backdrop reads grey and drops text below 4.5:1. Glass stays on chrome: popovers, menus, toasts, sidebar and cards. Tooltips take `shadow-floating`.

1. Anything that floats above the page uses this level; in-page surfaces (cards, board columns, panels) stay on `shadow-surface`. `eskais/floating-elevation` enforces it in `registry/**` and `apps/**` (see "Lint").
2. To override the radius, use the parts (`rounded-lg border border-floating-border bg-floating shadow-floating backdrop-floating`) rather than `surface-floating` plus `rounded-*`: utility order decides which radius wins.
3. `data-elevation="flat"` on `<html>` or any ancestor renders both levels and every control flat, also inside a glass or liquid scope: it drops the floating, surface and control shadows (`--floating-shadow`, `--surface-shadow`, `--control-shadow`, `--control-thumb-shadow`), both backdrops, the glass sheen and rims, and makes translucent fills opaque (`--floating-opacity`, `--glass-opacity`, `--control-glass-opacity`). Borders stay. A theme that adds depth declares it on a selector the flat rule outranks (`test/theme-elevation.test.ts`), and surfaces draw elevation only through the tokens, never a `shadow-md` or `backdrop-blur-*` of their own; controls lift with `shadow-control` or `shadow-control-thumb`, never `shadow-xs` or `shadow-sm`.
4. A `backdrop-surface` inside another one doesn't blur again: a card in a glass board column shows the column through its own translucent fill. Each blur is a composited layer; the 200-card glass board went from 142 layers to 26.
5. A theme sets its floating shadow as `--theme-floating-shadow` and `--floating-shadow: var(--theme-floating-shadow)`; the dark rule and its fallback read `var(--theme-floating-shadow, <dark shadow>)`. `.dark` and `[data-theme]` weigh the same, so this keeps the theme's shadow on the element that has both whatever order the files load in. A `.dark` region inside the theme sets `--theme-floating-shadow: initial` (`[data-theme="glass"] .dark:not([data-theme], [data-material])`) and keeps the dark one. Never register it with `@property`: shadcn merges an item's `@property` as a style rule it can't find again, so every `add` appends another copy. `test/theme-order.test.ts` resolves it in both orders and fails on an `@property` in a theme item.

### Glass and liquid glass

`theme-glass` (`data-theme="glass"`) and `theme-liquid` (`data-theme="liquid"`) are separate items over the same `--glass-opacity`, `--glass-blur` and `--glass-saturation` knobs. Both reach the chrome above (popovers, menus, toasts, sidebar, cards, `Floating`) and never dialogs or drawers. Liquid also turns controls to glass. Every token below is inert outside liquid, so other themes look as before.

| Token                                                            | Default       | Liquid                                              | Used by                                                                                                                           |
| ---------------------------------------------------------------- | ------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `--glass-rim`                                                    | (liquid only) | a bright top-left inner edge, a bottom inner glow   | `--surface-shadow`, `--floating-shadow`, `--control-glass-rim`                                                                    |
| `--glass-sheen` (`glass-sheen`)                                  | `none`        | a soft highlight from the top-left                  | cards, `surface-floating`                                                                                                         |
| `--control-glass-rim`, `--control-glass-sheen` (`glass-control`) | none          | the rim, a small drop shadow and `--glass-specular` | Button `secondary` and `outline` (`ghost` on hover), Toggle, the segmented track and indicator, the tab list and its selected tab |
| `--control-glass-opacity`                                        | 100%          | 45%                                                 | the fill of `secondary` buttons and the tab list                                                                                  |
| `--control-edge` (`border-control-edge`)                         | `--input`     | `--input-strong` 65% toward `--foreground`          | the border of `outline` buttons and toggles                                                                                       |
| `--control-track-edge` (`border-control-track-edge`)             | `--border`    | `--control-edge`                                    | the segmented control's track                                                                                                     |
| `--control-glass-edge` (`glass-control-edge`)                    | `transparent` | `--control-edge`                                    | a 1px inset ring on borderless glass controls: `secondary` buttons, the tab list                                                  |

1. `glass-control` puts its rim in Tailwind's inset-shadow slot and paints `glass-control-edge`'s ring above it, so the edge stays the outermost pixel and both stack with `shadow-*` and focus rings. An element that already carries `shadow-floating` or `shadow-surface` has the rim from them: add `glass-rim-none` to it rather than drawing two.
2. The lens: `<LiquidLens />` (item `liquid-lens`) renders an SVG displacement filter, `#eskais-liquid-lens`, only in Chromium (`navigator.userAgentData`). The theme adds `url("#eskais-liquid-lens")` to `--floating-backdrop` only while the filter is in the page (`:root:has(#eskais-liquid-lens)`): WebKit accepts `url()` in `backdrop-filter` in `CSS.supports` but then drops the whole declaration, blur included. So the lens reaches floating UI only, never surfaces or controls, and never nests. `node tooling/perf/lens-bench.mjs` measures it under a floating panel over the 200-card board.
3. Liquid's values that change with the colour scheme (`--glass-rim-light`, `--glass-rim-glow`, `--glass-highlight`, `--glass-sheen-highlight`, `--glass-edge`, `--glass-floating-lift`) live in `theme.css`'s `:root`, `.dark` and the `prefers-color-scheme` fallback, so the fallback test covers them and `theme-liquid` needs no dark rule of its own that could outrank `data-elevation="flat"`.
4. `data-elevation="flat"`, `prefers-reduced-transparency` and a browser without `backdrop-filter` make liquid opaque like glass; flat also drops the control rims.
5. `data-material="liquid"` on an element scopes the liquid tokens to it in any theme, without the radii `data-theme="liquid"` sets; the floating `MobileNav` (`material="liquid"`, the default) uses it, with its own `LiquidLens` (the page keeps one filter). Its glass is an empty layer behind the controls, so nothing that blurs sits inside it.
6. `bun run test:browser:glass` runs the contrast check on glass and liquid, then `tooling/glass-check.mjs`, which `test:browser` also runs: flat elevation and reduced transparency make menus, toasts, cards and secondary buttons opaque in both themes, and every liquid control edge reaches 3:1 against what is around it, in light and dark. It also measures the floating `MobileNav` over light, dark, photo-like and striped pages in the default, glass and liquid themes: labels 4.5:1, icons 3:1, one lens.

## Text colours

| Token         | Utility          | Role                                                   | Light                                            | Dark                                                    |
| ------------- | ---------------- | ------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------- |
| `--link`      | `text-link`      | inline links, Button `variant="link"`, link-like chips | `--link-brand`, lightness capped at 0.5          | `--link-brand` mirrored like `--primary`, at least 0.74 |
| `--link-soft` | `text-link-soft` | quieter links (wikilinks, references), an editor caret | `--link-brand` at 55% chroma, lightness 0.42–0.5 | the same, lightness 0.74–0.82                           |

1. Both derive from the `--link-brand` seed, not `--brand`, so links keep a hue under the near-black neutral brand. It defaults to a blue, `oklch(0.55 0.2 260)`; the coloured palettes set it to their brand.
2. Both reach 4.5:1 on `background`, `card` and `muted` in every palette and mode; `bun run test:browser` checks it. A custom `--link-brand` keeps that, since the lightness is clamped.
3. `--accent` is a surface (hover and selected fills) with `accent-foreground` on it, and nothing else: never a text colour (`text-accent`) or a stroke (`border-accent`, `ring-accent`, `outline-accent`, `stroke-`, `fill-`, `decoration-`, `divide-accent`). It is a near-background tint with no contrast guarantee. For a stroke use `border-input-strong` (a control's edge, 3:1), `border-primary` or `ring-ring` (selected or focused); for coloured text, `text-link`. A unit test greps `registry/**`.
4. Pair a link colour with an underline (at rest or on hover) so it doesn't rely on colour alone.
5. The current page in a nav takes `nav-current`: the `--nav-current` fill (foreground at 6%, 9% dark), a `--nav-current-border` hairline inside the edge, the foreground text and a medium weight over the items' normal one. `SidebarItem` (so the Shell and docs sidebars) and `NavigationMenuLink variant="top"` use it. `bun run test:browser` checks the fill shows on muted, background and card and keeps the text at 4.5:1.
6. The highlighted item of a list, menu, tree or grid (`data-highlighted`, a roving focus) takes `item-highlight`, never a `ring-2 ring-ring`: the `--item-highlight` tint (foreground at 7%, 10% dark) layered as a background image over whatever fill the item has (selected, a chip, a card), and a `--item-highlight-border` hairline inside the edge (12%, 15% dark). It keeps the item's text colour. Standalone controls keep their focus ring. A table row, a grid or diff cell that takes real focus shows a 2px inset `ring` outline instead, since the tint is far below 3:1 (`tooling/focus-mark.mjs` measures it). With `outline-none` on the same element, a focus outline needs its style too: `focus-visible:outline-2 focus-visible:outline-solid`; `test/focus-outline.test.ts` fails without it. `bun run test:browser` checks the fill and hairline show on muted, background, card and popover and keep the text at 4.5:1.

## Dark mode

`.dark` on `<html>` (set by `createAppearance`) switches the tokens. Before any script runs, `@media (prefers-color-scheme: dark)` applies the same tokens to `:root:where(:not(.light, [data-color-scheme="light"]))`, so a server-rendered or script-free page follows the system.

1. An explicit light choice opts out: `createAppearance().apply()` (and UI SDK's `Preferences`) write `data-color-scheme` with the choice (`system`, `light`, `dark`) on `<html>`. A server that knows the choice can render `<html data-color-scheme="light">` or `class="light"`.
2. The fallback repeats the `.dark` declarations at the same specificity; a test fails if the two drift apart. Change both together.
3. The theme's `dark:` variant follows the same rule, and the `theme` item ships it as a `@custom-variant dark { … }` block. shadcn also writes its one-line `@custom-variant dark (&:is(.dark *))` into any stylesheet that has no custom variant yet, above what the item adds; Tailwind keeps the last definition, so the theme's block wins as long as it stays below. `node tooling/consumer-check.mjs` checks it in Chrome. The registry components use tokens, not `dark:`, so they work either way.

## Chart series

Categorical series use `--chart-1` to `--chart-5`. A series with a meaning uses a series token instead:

| Token                | Utility (`bg-`, `fill-`, `stroke-`, `text-`) | Role                               | From                                    |
| -------------------- | -------------------------------------------- | ---------------------------------- | --------------------------------------- |
| `--series-positive`  | `series-positive`                            | gains, done, within budget         | `--success`                             |
| `--series-negative`  | `series-negative`                            | losses, failures, over budget      | `--destructive`                         |
| `--series-target`    | `series-target`                              | a goal, forecast or reference line | `--foreground` 80% over `--background`  |
| `--series-remaining` | `series-remaining`                           | what is left: a track, a burn-down | `--muted-foreground` 70% over `--muted` |

Each reaches 3:1 on `background` and `card` in both modes and every palette (`bun run test:browser` checks it). In a chart config, pass `color: "var(--series-positive)"`. Still add a legend or labels, and dash a target line, so meaning never rests on colour alone.

## Tone

One vocabulary says what a status means: `Tone` from `@/lib/tone` (`@eskais/tone`).

| Tone          | Meaning                                         | Solid (marks, dots, indicators)    |
| ------------- | ----------------------------------------------- | ---------------------------------- |
| `neutral`     | no judgement: draft, queued, unknown            | `muted-foreground`                 |
| `info`        | something to know, in progress                  | `info`                             |
| `success`     | done, healthy, passed                           | `success`                          |
| `warning`     | needs attention soon                            | `warning`                          |
| `destructive` | failed, blocked, irreversible                   | `destructive`                      |
| `violet`      | a category (a label, a kind of item), no status | `violet`, with `violet-foreground` |

Every tone also has soft tokens, for chips and tinted surfaces: `--{tone}-soft` (the fill, clearly visible in dark mode too), `--{tone}-soft-foreground` (text on it, at least 4.5:1) and `--{tone}-border` (its edge), as `bg-info-soft text-info-soft-foreground border-info-border`. Badge, StatusPill, list item icon tiles and the alert and toast edges use them; never tint with an opacity modifier (`bg-info/10`, `border-info/30`), which disappears over a dark or glass surface. `bg-skeleton` is the loading placeholder fill, translucent so it shows on any surface. `bun run test:browser` checks all of them in both modes and every palette.

| Component          | Prop                     | Default          | Notes                                                                                                                                    |
| ------------------ | ------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `Badge`            | `tone`                   | none (`variant`) | `variant` (`default`, `secondary`, `outline`) is the look of an untoned badge                                                            |
| `Alert`            | `tone`                   | `info`           |                                                                                                                                          |
| `StatusPill`       | `tone`                   | `neutral`        | also `muted`, for an inactive state                                                                                                      |
| `StatusDot`        | `tone`, `label`, `pulse` | `neutral`        | a dot with a screen-reader `label`; the pulse stops under reduced motion                                                                 |
| `Progress`/`Meter` | `tone` on the root       | none (`primary`) | colours the indicator                                                                                                                    |
| `Toast`            | `tone`, or from the type | from `type`      | `toastTone(type)`: `error` is `destructive`, `default` and `loading` are `neutral`; `ToastIcon` draws the tone (a spinner for `loading`) |

Never add a component-specific word for these (`error`, `danger`, `positive`); map it to a tone.

## Typography

Text is sized by role. Each `text-*` step sets size and line height, and the meta, title and display steps a weight too; compact density tightens them. Caption, body-sm and body set no weight, so the text keeps what it inherits or its element gives it: a `<strong>`, `<b>` or `<th>` stays bold.

| Utility           | Role                                                        | Default (size/line/weight) | Compact (size/line) |
| ----------------- | ----------------------------------------------------------- | -------------------------- | ------------------- |
| `text-meta`       | eyebrows, kickers, overlines; pair with `tracking-meta`     | 11/14/500                  | 11/14               |
| `text-caption`    | hints, timestamps, table footnotes                          | 12/16/inherited            | 11.5/15             |
| `text-body-sm`    | secondary text, descriptions in dense UI                    | 13/18/inherited            | 12/16               |
| `text-body`       | default UI and reading text                                 | 14/20/inherited            | 13/18               |
| `text-title-sm`   | card, panel and list-group titles                           | 15/20/600                  | 14/18               |
| `text-title`      | dialog, drawer and section titles                           | 18/24/600                  | 16/22               |
| `text-display-sm` | page titles, stat values                                    | 24/28/650                  | 20/24               |
| `text-display`    | hero numbers, empty-state headlines                         | 28/32/700                  | 24/28               |
| `text-entry`      | text a person types: inputs, textareas, selects, editors    | 14/20/inherited            | 14/20               |
| `tracking-meta`   | 0.12em, for `text-meta`; uppercase is the caller's choice   |                            |                     |
| `tracking-tight`  | -0.012em, for titles and display text                       |                            |                     |
| `font-mono`       | ids, hashes, code, keyboard shortcuts (Geist Mono Variable) |                            |                     |

`text-entry` is 16/24 on a coarse pointer, in every theme: iOS Safari zooms into a focused field whose text is under 16px. Every text-entry control in `registry/**` uses it (an editor that reads at the body size takes `pointer-coarse:text-entry`), and `node tooling/touch-check.mjs` measures them on an emulated phone. Never stop the zoom with `maximum-scale` or `user-scalable=no` in the viewport meta: that blocks pinch-zoom (WCAG 1.4.4).

Sizes are in rem, from `--type-<step>-size` and `--type-<step>-leading`. Override the weight with `font-*` and the line height with `leading-*` (a title on one line inside a tight header keeps `leading-none`). `font-geist` installs Geist and Geist Mono.

## Layers and motion

| Utility           | Value                        | Role                                                     |
| ----------------- | ---------------------------- | -------------------------------------------------------- |
| `z-sticky`        | 20                           | sticky headers, a `Floating` bar                         |
| `z-overlay`       | 40                           | dialog and drawer backdrops and content                  |
| `z-popover`       | 50                           | popovers, menus, list popups, tooltips (above dialogs)   |
| `z-toast`         | 60                           | the toast region, above everything else                  |
| `duration-micro`  | 140ms                        | hover and press feedback, popovers, menus, tooltips      |
| `duration-panel`  | 180ms                        | panels that resize or slide: accordion, sidebar, toasts  |
| `duration-dialog` | 200ms                        | dialogs and their backdrop                               |
| `ease-standard`   | `cubic-bezier(0.2, 0, 0, 1)` | every token-timed transition: quick start, gentle settle |

1. In `registry/**`, never write `z-50`, `duration-150` or another number for these: pick the role. A local `z-10` that lifts one part above its sibling (a stretched link) is fine.
2. Popovers, menus and toasts use the browser's top layer where it exists, so the z-index orders them only where it doesn't and against page content.
3. `prefers-reduced-motion: reduce` collapses every transition and animation in `@layer base`; components add `motion-reduce:` only to swap a movement for a fade.
4. `data-appearance-switching` on `<html>` sets `transition: none !important` on everything, in `@layer base`. `createAppearance` adds it around each switch of colour scheme, theme, palette, density or radius and removes it in the next frame (`withoutTransitions(change)` for a switch of your own), so a switch restyles once instead of starting a transition on every element. Anything that watches `<html>`'s attributes to re-read the theme (a `MutationObserver` with `attributes: true`) ignores records for that attribute alone.

## Touch targets

On a coarse pointer (`@media (pointer: coarse)`), controls reach a hit area of at least `--control-height-touch` (2.75rem, 44px) without changing how they look on a desktop.

| Mechanism                                       | Used by                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `touch-target` class: a centered `::before`     | Button (all sizes, icon too), Toggle, tabs, segmented control items, checkbox, radio, switch      |
| `pointer-coarse:h-(--control-height-touch)`     | sidebar items, which stack edge to edge                                                           |
| `pointer-coarse:min-h-(--control-height-touch)` | a `Label` or `Field` row that holds a checkbox, radio or switch, so stacked choices don't overlap |

1. Add `touch-target` to any new operable control smaller than 44px. It sets `position: relative` in `@layer components`, so an `absolute` or `fixed` utility still wins; don't put it on an element that uses its own `::before`.
2. The hit area grows into the surrounding space. Where controls stack closer than 44px, grow the row on coarse pointers instead (`pointer-coarse:` variant) so neighbouring hit areas don't overlap.

## Breakpoint

`narrow:` is a variant for viewports 760px wide and below (`@custom-variant narrow (@media (width <= 47.5rem))`, shipped with `@eskais/theme`). Use it for layout that must change on a phone-sized screen: stack a row, hide a secondary column, let a dialog fill the width.

1. It is about the viewport width, not density. Compact density (`data-density="compact"`, or the `data-theme="compact"` preset) tightens sizes and spacing at any width; `narrow:` never changes tokens. Combine them freely.
2. Prefer container queries (`@container`, `@md:`) for a component that lives in panels of different widths; `narrow:` is for page layout.
3. `--mobile-nav-offset` is the room a page keeps for `MobileNav` at the bottom, and where other bottom bars stack: the bar's height, or the floating pill with the space around it while one is on the page (`:root:has([data-mobile-nav="floating"])`). The nav's own box is exactly that tall.
4. It is a max-width variant, so write the wide layout first and override it: `flex-row narrow:flex-col`.

## Icons

Icons come from `lucide-react`, imported by name the way shadcn does: `import { ChevronDownIcon, XIcon } from "lucide-react"`. Every item whose files import it lists `lucide-react` in `dependencies`, without a version; a test fails otherwise. Its floor is the exact pin in `package.json` and the apps, one across the repo: the oldest release that exports every icon in use and is at least 7 days old (see "Dependencies").

1. Never draw an icon by hand. `eskais/no-inline-icons` flags every `<svg>` element in `registry/**` and `apps/**` (showcase and site), whatever the function is called. A drawing that isn't an icon (the spinner's arc, task status rings, a stage marker's tick, an avatar placeholder, a grip, a brand logo) disables it on the line before: `// oxlint-disable-next-line eskais/no-inline-icons -- <reason>` (`{/* … */}` inside JSX children).
2. Lucide hides an icon from assistive tech (and so from agents) unless it gets an `aria-*`, `role` or `title` prop. A decorative icon needs nothing. A meaningful one, with no text beside it, uses `<Icon icon={XIcon} label="…" />` from `icon`.
3. Size comes from the parent (`[&_svg]:size-4` in Button, Badge, menu items, inputs) or a `size-*` class: `size-3.5` beside `text-body-sm`, `size-4` beside `text-body`, `size-5` beside a title. Classes override lucide's `size` prop (24 by default, so an unsized icon is 24px). Keep lucide's stroke of 2; a tick in a small indicator (checkbox, select) takes `strokeWidth={2.5}` or `3`.
4. Colour is `currentColor`: set a text colour (`text-muted-foreground`, `text-success`). Mirror direction icons in right-to-left with `rtl:-scale-x-100` or `rtl:rotate-180`.
5. An icon-only control shows its name in a tooltip. Use `Button`/`Toggle` (or a button-like trigger) with `size="icon"` and an `aria-label`; any other icon-only control goes inside `ControlTooltip label` from `tooltip`. `tooltip={false}` only when a visible label sits beside it. `eskais/icon-button-needs-label` flags an icon-only `Button` or `Toggle` without both.

## Dependencies

shadcn installs an item's npm `dependencies` before it writes any file. A consumer whose package manager holds back young releases (pnpm's `minimumReleaseAge`, Renovate's `minimumReleaseAge`) can't add the item at all when one pin is too fresh: pnpm fails with `ERR_PNPM_NO_MATURE_MATCHING_VERSION`.

1. Every npm dependency in `registry.json` is an exact version (`name@1.2.3`) published at least 7 days ago. A test fails on a range or a missing version, except for the names in `unversionedDependencies` in `tooling/check-dependency-age.mjs` (only `lucide-react`), which items list without a version and whose floor, the exact version in the root `package.json`, is checked like a pin. `node tooling/check-dependency-age.mjs` reads the publish times from registry.npmjs.org and fails on a younger release; CI runs it in the `registry` job with `--require-network`, and offline it skips with a message.
2. Bump only to a release at least 7 days old, and prefer the oldest one that has what the code uses.
3. A pin that can't wait goes in `youngDependencyExceptions` in that script, at its exact version and with the reason (UI SDK: its first release is from 2026-11-12). The check says when an exception is old enough to remove.
4. `node tooling/consumer-check.mjs <pnpm|bun> release-age` adds `dialog` (and with it `lucide-react`) under a 7-day `minimumReleaseAge` (pnpm's `pnpm-workspace.yaml`, bun's `bunfig.toml`) that excludes only those exceptions and the test app's own build tools.
5. A dependency the consumer is likely to have already (`lucide-react`) goes in without a version. shadcn 4.23 skips a versionless dependency that `package.json` already lists, and installs any spec with a version: an exact pin rewrites the consumer's spec and downgrades a newer install, and npm rewrites a range to `^<latest>`. Without a version a new project gets the newest release its package manager allows. What `add` writes for an exact pin (measured with shadcn 4.23, npm 11, pnpm 12 and Bun 1.4): npm writes `^<pin>`, so its users set the UI SDK pins back by hand; pnpm writes the pin, and over a range the consumer already had it either keeps the range or writes the pin (`^0.7.1` of class-variance-authority stayed on Windows and became `0.7.1` on the Linux CI, so the check accepts both); bun writes the pin, also over that range (`^0.7.1` becomes `0.7.1`). Every `consumer-check` scenario asserts the `lucide-react` spec and installed version and every pin's spec in `package.json` after `add`, and `existing-lucide` starts from lucide-react 1.70.0 and class-variance-authority `^0.7.1` with npm, pnpm and bun. CI runs npm and pnpm; the `consumer` job installs the repository with Bun only to build App SDK (and runs the mockup CLI with it), so run the bun scenarios by hand.
6. `bun audit` finds no known vulnerability in `bun.lock`, the development tools included. CI's `audit` job runs it in full runs: a dependency change, the nightly run, a release. To fix one, bump the package that brings it, or run `bun install --minimum-release-age 604800`, which keeps every transitive release 7 days old. If its range doesn't reach the fix, add an exact version to `overrides` in `package.json`, and remove it once the range does. Today that is `minimatch` (through `shadcn`'s `ts-morph`).

## Lint

`.oxlintrc.json` extends the `base`, `react`, `react-agents` and `ui-tailwind` presets of [`@p-otero/oxlint-rules`](https://github.com/p-otero/oxlint-rules) (pinned to a commit) and adds `@shadcn/lint` and the local `eskais` plugin (`tooling/oxlint-plugin-eskais`: `eskais/no-inline-icons`, `eskais/scroll-area`, `eskais/floating-elevation`, `eskais/data-through-resource` and the layout-stability rules on `registry/**` and `apps/**`; `eskais/comment-tags`, `eskais/icon-button-needs-label`, `eskais/theme-utilities`, `eskais/action-label` and `eskais/action-order` everywhere; `eskais/no-bare-interactive` and `eskais/destructive-needs-confirm` everywhere but tests; `eskais/no-fixed-wait` on `tooling/**`). Rules from that package are `p-otero/<rule>`.

1. Every suppression says why: `// oxlint-disable-next-line <rule> -- <reason>` (`p-otero/require-suppression-reason`).
2. Effects live in hook modules: a `use-*.ts` file next to the component (`registry/ui/use-board-focus.ts`) or a `hooks/` folder (`p-otero/no-effect-outside-hooks`). Before writing one, derive during render, act in the event handler, read a subscription with `useSyncExternalStore`, or read the latest props in an Effect with `useEffectEvent`. A new hook file in `registry/ui` joins its item's `files` in `registry.json`.
3. `p-otero/spacing-tokens` runs on `registry/**` only, with the roles in "Spacing" below.
4. The component-shape rules (`one-public-component`, `component-name-matches-file`, `max-component-lines`, `no-large-private-component`) are off: a registry file exports a component's parts together (`Card`, `CardHeader`, `CardTitle`…), as shadcn does, and the showcase and site name their demos `…Demo`.
5. `max-lines` (400) is off for tests, tooling scripts, site content, `*-labels.ts` dictionaries and App SDK's entry files, which list each export.
6. A component that scrolls its own content does it in a `ScrollArea` from `scroll-area` (its viewport renders the element that scrolled, through `render`, so `data-slot`, name and ref stay; a scroll area inside a component agents know by name puts `data-agent-hidden` on its scrollbar). `eskais/scroll-area` flags any string or template literal in `registry/**` and `apps/**` (except the showcase's `checks` and `perf` harnesses) holding `overflow-auto`, `overflow-x-auto`, `overflow-y-auto` or their `-scroll` forms, in a `className`, a `cn()` argument, a const or `cva()`; `scroll-area.tsx` is exempt. A scrollbar beside content with a sticky bar takes `z-sticky`. An element that must scroll natively (a floating menu UI SDK caps, a page-level column, an editor's own scroller) disables it on the line before with the reason: `// oxlint-disable-next-line eskais/scroll-area -- <reason>`.
7. React Compiler: `bun run test:compiler` builds the showcase with `babel-plugin-react-compiler` (`apps/showcase/react-compiler.ts`) and runs the overlay, fast-link, icon tooltip, shell and contrast checks on it. The build fails when a registry component or hook hits a compiler diagnostic not listed in `allowed` there. React Compiler 1.0 can't compile a `try … finally`, a conditional inside `try`, or a default parameter built from `||`/`&&`, so keep those out of components and hooks.
8. A disable directive in a shipped file (`registry/ui`, `registry/lib`, `registry/blocks`) counts as used for a consumer only if `eskais-ui.oxlintrc.json` runs its rule on that file and the line breaks it there; oxlint reports a directive for a rule that is off or unknown as unused. So a new suppression turns its rule on in that preset (`warn`, or in an override scoped to the files that need it), and `bun run lint` (`tooling/lint-installed.mjs`) lints the installed files with it under `reportUnusedDisableDirectives`, failing on any error too; `test/registry-lint-directives.test.ts` checks every suppressed rule comes from a plugin the preset loads and is on where the file lands. `node tooling/consumer-check.mjs npm lint` does the same after a real `shadcn add` of every item, which also drops a file's leading comment, so a file-wide `oxlint-disable` goes after the imports. Settings don't pass through `extends`, so the shadcn rules take `mergeFunctions` in their own options.

The `lint-rules` item ships consumers the `react` and `ui-tailwind` presets with `@shadcn/lint`, the component-shape rules off, spacing tokens, `eskais/scroll-area`, `eskais/no-inline-icons`, `eskais/floating-elevation`, the layout-stability, action-label, action-order, no-bare-interactive and destructive-needs-confirm rules, `eskais/data-through-resource` (an error, and only in a project that depends on `@eskais/app-sdk` or has the `eskais-app-sdk` skill: a hand `fetch` to `/api`, a `QueryClient` of its own or a `useEffect` + `fetch` + `useState` load instead of a resource) and the React rules of `react-agents` that the registry suppresses as warnings, and `eskais/icon-button-needs-label`, `eskais/theme-utilities` and `eskais/no-fixed-wait` (warn, on browser tests) (the `eskais` rules come from `registry/rules/eskais-oxlint-plugin.js` and the modules beside it, which the repo's plugin also loads; a new module joins the item's `files`). It also ships `eskais-ui-strict.oxlintrc.json`, the type-aware rules of `tooling/oxlint-type-aware.json` for a consumer to extend beside it and run with `oxlint --type-aware`; `tooling/lint-installed.mjs` lints the installed files a second time with both, under `strict` and `noUncheckedIndexedAccess`, and a test keeps the two rule lists equal.

`eskais/floating-elevation` flags `shadow-floating`, `surface-floating`, `bg-floating` and `backdrop-floating` in a class string (`className`, `cn()`, `cva()`, a `…ClassName` constant), except under a drag variant (`data-moving:`, `data-dragging:`, `data-grabbed:`…), which lifts an item only while it moves. Beside an in-page signal it always reports: `bg-card`, `rounded-surface` or `shadow-surface` in the same string, a `Card…` element, or a `data-slot` naming a card, panel, tile, stat, section or column. Otherwise it allows what floats: a string that places the element over the page (`fixed`, `absolute`, `sticky`, `z-popover`, `z-toast`, `z-overlay`, `z-sticky`, `pointer-events-auto` on a bar over content, `origin-(--transform-origin)`), an element named like a floating part (`…Content`, `…Popup`, `…Positioner`, `…Popover`, `…Tooltip`, `…Toast`, `…Menu`, `…Dialog`, `…Drawer`, `…Sheet`, `…Floating`, `…Command`, `…Palette`, `…Viewport`), and a file named like one (`popover`, `menu`, `select`, `combobox`, `tooltip`, `toast`, `dialog`, `drawer`, `command`, `date-picker`, `hover-card`, `floating`, `lightbox`, `skip-link`… as a dash-separated part of the name). The options `components` and `files` (regular expressions on the file name without its extension) add to both lists. Anything else is reported, and a floating element the heuristic can't see (a button inside an overlay bar) disables it on the line before with the reason.

`eskais/no-fixed-wait` flags `waitForTimeout` on a page or frame of any name, `"networkidle"` wherever it is asked for, and a promise that only resolves after a timeout (`new Promise((done) => setTimeout(done, 300))` in the script or inside `page.evaluate`, and `setTimeout` from `node:timers/promises`). A turn of the event loop (no delay, or 0) and a frame are left alone. A browser check waits for what the page does: a locator, `page.waitForFunction`, a part with no `data-starting-style` or `data-ending-style` left, or `page.clock`. A wait that asserts nothing happens, or a delay the check is about, disables it on the line before with the reason. The checks written before the rule are exempt in `.oxlintrc.json`, each with its count in `tooling/fixed-waits.json`; `test/fixed-waits.test.ts` fails when a count differs (lower the number when you remove a wait, and drop the file from both lists at zero, which puts it under the rule) and when the two lists differ. The fixed sleeps were a quarter of the showcase suite's time.

## Docs site

`apps/site` is served at `https://ui.eskais.com/` (`siteOrigin` in `src/site.ts`) from the root. `bun run build:site` builds the browser's code and the server's, then `build/prerender.ts` writes one page per route, `404.html`, `sitemap.xml`, `robots.txt` and the manifest.

1. Every page's content is in its HTML and hydrates cleanly, so a render can't read the browser, the clock or the runtime's locale: read them in an effect or through `useSyncExternalStore` with a server snapshot, and give a demo its `locale`. A demo that can't goes in `src/content/client-only.ts` with the height it takes.
2. A component page needs a line in `src/content/meta-descriptions.ts` (70 to 160 characters); a guide needs `metaTitle` and `description` in `src/guides/meta.ts`.
3. Internal links end in a slash (`linkTo`, `followTo` and `hrefFor` add it).
4. `bun run test:site:pages` (in CI) reads every built page and loads it in Chrome: head tags, structured data, headings, links and their targets, no JavaScript, hydration errors, the 404 page and the first paint. `bun run test:site` adds axe and the layout checks. `node tooling/site-icons.mjs` and `node tooling/site-og.mjs` draw the icons and the social card.

## Releases

`bun pm version <patch|minor|major>` bumps `package.json`, rebuilds `public/r` and tags `vX.Y.Z`. Entries collect under `## Unreleased` in `CHANGELOG.md` until then, which becomes the version's heading and its GitHub release.

1. A version's sections are `### Breaking changes`, `### Added`, `### Changed` and `### Fixed`, then `### Removed files`. A rename ships clean: no alias and no `@deprecated` (`test/no-deprecated.test.ts`), with a before and after table under `### Breaking changes` and in a `references/migrating-<version>.md` of the skill that covers it (`eskais-ui`, `eskais-app-sdk`).
2. shadcn never deletes files, so an item that stops installing one (a rename, a split into its own item, a removal) leaves it in every project that added the item before. `node tooling/removed-files.mjs <previous tag>` compares the paths each item installs, itself and through its dependencies, between the tag and `HEAD`, and writes the `### Removed files` section: each file is either deleted from the registry or moved to the item that ships it now ("add @eskais/page-source-rest if you use it, otherwise delete it"). Paste it into the version and its release; it prints "No removed files." when there are none.
3. It tracks files, not exports: a function that moved between files that both still ship goes under `### Changed`, with the new import.

## npm packages

Two packages publish to npm from `.github/workflows/npm.yml` when a release is published, each with provenance and only when npm lacks its version (`tooling/mockup-release.mjs`, `tooling/app-sdk-release.mjs`): `@eskais/mockup` at the release's version, and `@eskais/app-sdk` at its own (`packages/app-sdk/package.json`), which every `resource-*` and `nav-*` item pins exactly. Bump the package and the pins in `registry.json` together; a test fails when they differ. To deprecate published versions (a security fix), run `.github/workflows/npm-deprecate.yml` by hand with the package, a semver range and the message; an empty message clears it.

1. `node packages/app-sdk/build.mjs` writes `dist/`: ESM and `.d.ts` per module from `tsc -p tsconfig.build.json`. The `exports` (`.`, `./react`) and the `app-sdk` bin point there. In this repository `@eskais/app-sdk` resolves to `src` through the `paths` in `tsconfig.json` and the aliases of Vitest, the showcase, the site and `tooling/perf/bundle.mjs`, so nothing needs a build first.
2. `test/app-sdk-package.test.ts` builds it and reads `npm pack --dry-run`: `dist` with a declaration beside every module, the README and the licence, nothing from `src` or `test`. `node tooling/app-sdk-package-check.mjs <npm|pnpm|bun> [--tarball=…]` installs the packed tarball in a clean project, imports both entries from Node, type-checks them with TypeScript 5.9 under `Bundler` and `NodeNext` resolution and runs the bin; `app-sdk check` runs in a Next.js app, the starter block, a Vite app and one with no bundler, since the package installs none (`src/cli/load-module.ts` takes the project's). The release runs it on the tarball it publishes.
3. `consumer-check` installs an own package that isn't on npm yet from a tarball it packs, served as the npm registry of the `@eskais` scope (an `.npmrc` in each scenario app), so `shadcn add` and npm, pnpm or Bun resolve, verify and install it as they will from npm; once the version is published, it installs from npm. Its `app-sdk` scenario renders a `ResourcePage`, and the `lint` scenario takes every item.

## CI

`tooling/ci/README.md` has the design. A pull request runs what its change reaches: `tooling/ci/select.mjs` follows the import graph from the changed files to the registry items, unit tests, browser checks, perf budgets and jobs, and the run's summary lists what it picked and why. Pushes to `main`, the nightly run, `release-*` branches, the `ci:full` label and a global trigger (the theme, dependencies, configs, `tooling/ci`, `.github`, a module most items import) run everything.

1. A new browser check joins `tooling/ci/checks.mjs` with its suites and its minutes on CI; `test:browser:checks` and `test:compiler` run that list. A check that only visits its own `?demo=` pages opens with `withShowcaseDemo`, so it runs only when they change; `withShowcase` opens the home page, which every component reaches.
2. `CHECK_CPU_THROTTLE=4 node tooling/<name>-check.mjs` runs a check with every page at a quarter of the CPU, as on a slow runner: reproduce a flake there, and loop it to prove a fix.

## Commands

| Task            | Command                                                                                |
| --------------- | -------------------------------------------------------------------------------------- |
| Lint            | `bun run lint`                                                                         |
| CI plan         | `node tooling/ci/select.mjs`: what this branch runs in CI, and why                     |
| Format          | `bun run format`                                                                       |
| Typecheck       | `bun run typecheck`                                                                    |
| Tests           | `bun run test`                                                                         |
| Registry        | `bun run registry:build`, then commit `public/r`                                       |
| Everything      | `bun run verify`                                                                       |
| Showcase        | `bun run dev`                                                                          |
| Docs site       | `bun run test:site:pages` (in CI), `bun run test:site`                                 |
| Clean consumer  | `node tooling/consumer-check.mjs npm` (or `pnpm`, `bun`)                               |
| Dependency age  | `node tooling/check-dependency-age.mjs`: 7 days or older                               |
| Vulnerabilities | `bun audit`: known advisories in `bun.lock`                                            |
| Removed files   | `node tooling/removed-files.mjs <previous tag>`: the CHANGELOG's `### Removed files`   |
| Contrast (CI)   | `bun run test:browser`: axe and pixel contrast in Chrome                               |
| Contrast glass  | `bun run test:browser:glass`: by hand, not in CI                                       |
| React Compiler  | `bun run test:compiler`: compiler build, then the browser checks                       |
| Dialog matrix   | `node tooling/dialog-mobile-check.mjs`: every device and viewport model, by hand       |
| Diff benchmark  | `node tooling/diff-bench.mjs [--cpu=1,4]`; `--ci` runs in `test:browser`               |
| 3D posters      | `node tooling/three-posters.mjs` after `bun run build:showcase`: the loading posters   |
| Mockup package  | `node tooling/mockup-package-check.mjs npm` (or `pnpm`, `yarn`, `bun`)                 |
| Perf budgets    | `bun run perf:ci`: renders, forced layouts, layers, gzip per item                      |
| Web Vitals      | `bun run perf:vitals`: TTFB, FCP, LCP, CLS, INP on cold loads (showcase blocks, site)  |
| Perf benchmark  | `bun run perf`: key-to-paint, held keys, overlays, mount; see `tooling/perf/README.md` |
