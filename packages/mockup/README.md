# @eskais/mockup

Builds a throwaway, offline HTML mockup of one screen from a project's own React components, and checks it. It works in any shadcn project: React, Tailwind CSS v4, TypeScript and a `components.json`, with Vite, Next.js or a monorepo, and components on Radix, Base UI or UI SDK. The full guide is [ui.eskais.com/docs/mockups](https://ui.eskais.com/docs/mockups/).

## Install

```bash
npm install -D -E @eskais/mockup@<version> # or: pnpm add -D -E, yarn add -D -E, bun add -d -E
npx eskais-mockup inspect                   # or: pnpm exec, yarn, bunx
npx eskais-mockup validate team
```

`<version>` is an Eskais UI release (`npm view @eskais/mockup version` prints the latest). Install the package before running `npx eskais-mockup`: the command is its bin, and the unscoped name on npm isn't this package. It needs Node 22.12 or newer, and bundles with [Rolldown](https://rolldown.rs), its one dependency (a prebuilt binary, about 9 MB to download, with no install script). Tailwind, React and TypeScript are the project's own. Packages must be in `node_modules`: Yarn needs `nodeLinker: node-modules` or `pnpm`.

An Eskais UI project can copy the source instead, with no npm dependency, and run it with Bun 1.4 or newer. It's the same code:

```bash
npx shadcn@latest add @eskais/eskais-mockup-cli
bun .agents/tools/eskais-mockup/cli.ts validate team
```

Below, `mockup` stands for either command. The agent skill is in the package, at `node_modules/@eskais/mockup/skills/eskais-mockup/SKILL.md`.

## A mockup

`.mockups/team/screen.tsx` default-exports the screen, and `mockup validate team` builds `.mockups/team/out.html`:

```tsx
import { Badge } from "@registry/badge" // not installed: fetched from the project's registries
import { Button } from "@/components/ui/button"

export default function Team() {
  return (
    <main className="flex flex-col gap-4 p-6">
      <Badge>3 members</Badge>
      <Button>Invite people</Button>
    </main>
  )
}
```

`@registry/<name>` reads the registries of `components.json` in order, then shadcn/ui's own in the project's style. `@registry/@magicui/marquee` names one. Fetched items get their icons, `cssVars` and `css` as `shadcn add` would write them; their npm packages have to be in the project.

## Commands

| Command                 | What it does                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `inspect [Names…]`      | Lists the project's components, or prints each named one's import line, `*Props` and `cva` variants.                                       |
| `inspect --registry`    | Lists the registry items the project hasn't installed; `@shadcn` or a namespace of `components.json` after it picks registries.            |
| `inspect --sdk [name…]` | In a project with UI SDK, lists its `@ui-sdk/react` subpaths, or one primitive's parts.                                                    |
| `build <name>`          | Bundles `.mockups/<name>/screen.tsx` into `out.html` (`out-<state>-<theme>.html` with `--state`), writes `manifest.json`.                  |
| `validate <name>`       | Builds the page, checks the page and the sources, runs the agent check, then prints the install, proposed, sdkParts, gaps and screenshots. |
| `gallery [dir]`         | Writes `<dir>/gallery.html` (`.mockups` by default) with every screenshot, and lists them.                                                 |
| `clean [name]`          | Removes one mockup, or the whole `.mockups` folder.                                                                                        |
| `classes [paths…]`      | Compiles every class in the sources with the project's Tailwind and lists each one that generates no CSS, as `file:line:col`.              |

Flags: `--project <dir>`, `--css <file>` (the stylesheet only), `--tsconfig <file>`, `--tailwind <dir>` (a workspace package that installs Tailwind), `--state <name>|all` (`build`, `validate`: a named state from `fixtures.ts`), `--theme <name>`, `--scheme light|dark|system`, `--out <file>`, `--max <n>`, `--allow <class,…>` (`classes`: names it accepts), `--json` (`inspect`, `gallery`, `classes`), `--gallery` (`build`, `validate`: write the gallery and print its path last) and `--no-agent` (`validate`: skip the agent check).

The agent check opens each page in a headless Chrome, Chromium or Edge (`ESKAIS_MOCKUP_BROWSER` names one) with UI SDK's agent bridge, and reports, as `agent` problems, the controls no UI SDK component owns (an agent can't see them), the components and controls without an accessible name, and destructive controls (`data-variant="destructive"`, or a label like Delete, Remove or Discard) outside any `data-agent-confirm`. Without a browser, or without `@ui-sdk/react`, it's a warning. Exit codes: `0` fine, `1` problems to fix, `2` an environment or usage error.

## Present every screen

A mockup isn't reviewed until the person has seen every screen, in every state and theme. Build one page per state and theme, named `out-<state>-<theme>.html` in the mockup's folder, and capture each as a PNG with the same name beside it:

```bash
mockup build team --scheme dark --out .mockups/team/out-empty-dark.html
chrome --headless --hide-scrollbars --window-size=1280,800 \
  --screenshot=.mockups/team/out-empty-dark.png "file://$PWD/.mockups/team/out-empty-dark.html"
mockup gallery
```

The theme is the last segment of the name (`light`, `dark`, `system` or a theme name such as `compact`), the state everything before it; `out.html` is the default state in the system theme. `gallery` prints one line per screenshot, the pages that have no PNG, and then the total:

```text
team  default  light  .mockups/team/out-light.png  .mockups/team/out-light.html
team  empty  dark  .mockups/team/out-empty-dark.png  .mockups/team/out-empty-dark.html
gallery .mockups/gallery.html  2 screenshots: 1 screen, 2 states, 2 themes
```

`gallery.html` groups the screenshots by screen, then state, then theme, with headings, alt text such as `team, empty state, dark theme` and a link from each image to its page. It is one self-contained file with relative paths, lazy-loaded images, no script and no network, so it opens from `file://` and the folder can be zipped and shared. With no screenshots, `gallery` writes nothing, says so and exits `1`.

An agent with the `eskais-mockup` skill ends every mockup task this way: it embeds every PNG in its reply with its `out-*.html` path, links the gallery and checks that the number of images equals the count `gallery` printed.

## Develop

From a checkout of this repository, the source runs by path, from the project: `bun <eskais-ui checkout>/packages/mockup/src/cli.ts <command>`, where `<eskais-ui checkout>` is the path to your checkout.

- `src/` ships to consumers as the registry item, so it imports only `node:*` modules and its own files by relative path, and finds `template.html` beside itself. `src/bun-engine.ts` is what needs Bun.
- `npm/` is the npm package's side: the same commands over Rolldown, the project's `tsc` and Node (`npm/node-engine.ts`). `node build.mjs` compiles it into `dist/`.
- `src/version.ts` and the version in `package.json` are the library's release: `bun run registry:build` writes them from the root `package.json`.
- `node tooling/mockup-package-check.mjs npm|pnpm|yarn|bun` packs the package, installs it into clean projects (Vite, Next.js, package imports, a workspace) without Eskais UI or UI SDK, and runs every command; `--source` runs the source with Bun in the same projects.
- A published GitHub release publishes the package (`.github/workflows/npm.yml`), with provenance.
