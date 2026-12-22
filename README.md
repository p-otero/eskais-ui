# Eskais UI

Agent-native React components on [Vercel UI SDK](https://ui-sdk.dev), shipped as a shadcn registry: people and their agents operate the same accessible UI.

[![CI](https://github.com/p-otero/eskais-ui/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/p-otero/eskais-ui/actions/workflows/ci.yml?query=branch%3Amain)
[![Release](https://img.shields.io/github/v/release/p-otero/eskais-ui)](https://github.com/p-otero/eskais-ui/releases)
[![License: MIT](https://img.shields.io/github/license/p-otero/eskais-ui)](LICENSE)

**[Live docs and demos](https://ui.eskais.com/)** · [Components](https://ui.eskais.com/docs/components/) · [Installation](https://ui.eskais.com/docs/installation/) · [Changelog](CHANGELOG.md)

![The AgentTaskBoard: filters, stage chips, a summary and status columns, with a proposed task waiting for Approve or Reject](docs/images/agent-task-board.png)

## What it is

- **Built on UI SDK.** Behaviour, focus, keyboard and ARIA come from `@ui-sdk/react`; Eskais UI adds styles, semantic tokens, themes and composed components (a task board, data tables, an editor, app layouts). Every operable control is a UI SDK part, so nothing is invisible to an agent.
- **Agents operate it, people approve.** `createAgent` reads the page by accessible names and acts on it. Destructive actions carry `data-agent-confirm` and wait for a person; tests cover the refused and approved paths.
- **Accessibility checked in CI.** axe and pixel contrast in Chrome, in the default and compact themes, light and dark, and every colour palette; 44px touch targets and no zoom-on-focus on phones. Every push to `main`, the nightly run and each release run all of it; a pull request runs the checks its change reaches.
- **Installs clean.** CI adds every item to a fresh npm app and a fresh pnpm app, and every pinned dependency is at least 7 days old, for package managers that hold back young releases, except UI SDK while it is in beta and Eskais UI's own packages on release day (the [installation guide](https://ui.eskais.com/docs/installation/#ui-sdk-beta) says what to exclude). Registry code imports nothing from Node or Bun, so it runs with npm, pnpm or Bun; CI installs with npm and pnpm, and I check Bun by hand.
- **React Compiler-clean and fast by default.** The showcase builds with `babel-plugin-react-compiler` and runs the browser checks on it; long lists and tables virtualize past 200 rows and stay reachable by keyboard, agents and find in page.
- **One design system.** Spacing, type, elevation, tone and motion are role tokens; density, radius, glass, liquid glass, flat elevation and colour palettes are runtime attributes, not reinstalls, and can differ per region of a page.
- **More than components.** [App SDK](#app-sdk) turns declared resources into screens, and [`@eskais/mockup`](#mockups) sketches a screen from your own components before you build it.

## Quick start

Requires React 19, Tailwind CSS v4, Node 22.12 or newer and a `components.json` (from `shadcn init`). Before the first `add`, have the package manager save exact versions (`save-exact=true` in `.npmrc`; pnpm: `saveExact: true` in `pnpm-workspace.yaml`; Bun: `exact = true` under `[install]` in `bunfig.toml`), so the UI SDK beta stays pinned. Add the registry to `components.json`, pinned to a release:

```json
{
  "registries": {
    "@eskais": "https://raw.githubusercontent.com/p-otero/eskais-ui/refs/tags/v0.5.0/public/r/{name}.json"
  }
}
```

`shadcn registry add "@eskais=<that URL>"` writes the same line. To follow the latest release instead, use `https://ui.eskais.com/r/{name}.json`.

Put `@layer ui-sdk;` first in your global CSS, above `@import "tailwindcss"`, then add the theme, a font and components:

```bash
npx shadcn@4.23.0 add @eskais/theme @eskais/font-geist @eskais/agent-task-board
pnpm dlx shadcn@4.23.0 add @eskais/theme @eskais/font-geist @eskais/agent-task-board
bunx --bun shadcn@4.23.0 add @eskais/theme @eskais/font-geist @eskais/agent-task-board
```

If you added items before saving exact versions, set `@ui-sdk/react` and `@ui-sdk/core` in `package.json` back to the exact version: npm writes a caret range over the pin. The [installation guide](https://ui.eskais.com/docs/installation/) covers aliases, `utils`, fonts, the appearance setup and the lint rules (`@eskais/lint-rules`); [Theming](https://ui.eskais.com/docs/theming/) covers tokens, palettes, compact, glass and liquid; [Agents](https://ui.eskais.com/docs/agents/) covers the agent bridge. The [home page](https://ui.eskais.com/) has a prompt that sets all of it up through your coding agent.

## Status

Version **0.5.0**. Before 1.0 a minor version can break compatibility. UI SDK is in beta and pinned to an exact version (`0.1.0-beta.25`); see the [changelog](CHANGELOG.md) and [releases](https://github.com/p-otero/eskais-ui/releases). The URL above pins a release through `refs/tags/`; change the tag to upgrade.

## Highlights

The [full catalog](https://ui.eskais.com/docs/components/) has 200+ components and blocks, each with a live demo, its API and the actions an agent can take.

- **Agent work:** [agent-task-board](https://ui.eskais.com/docs/components/agent-task-board/), [task-card](https://ui.eskais.com/docs/components/task-card/), [attempt-timeline](https://ui.eskais.com/docs/components/attempt-timeline/), [usage](https://ui.eskais.com/docs/components/usage/), [proposal-actions](https://ui.eskais.com/docs/components/proposal-actions/), [inbox](https://ui.eskais.com/docs/components/inbox/)
- **Agent chat:** [conversation](https://ui.eskais.com/docs/components/conversation/), [conversation-markdown](https://ui.eskais.com/docs/components/conversation-markdown/), [tool-approval](https://ui.eskais.com/docs/components/tool-approval/), [memory-card](https://ui.eskais.com/docs/components/memory-card/), [kill-switch](https://ui.eskais.com/docs/components/kill-switch/), [conversation-list](https://ui.eskais.com/docs/components/conversation-list/), [terminal](https://ui.eskais.com/docs/components/terminal/)
- **Data:** [server-data-table](https://ui.eskais.com/docs/components/server-data-table/), [data-table](https://ui.eskais.com/docs/components/data-table/), [filter-panel](https://ui.eskais.com/docs/components/filter-panel/), [chart](https://ui.eskais.com/docs/components/chart/), and the [server data guide](https://ui.eskais.com/docs/server-data/)
- **Layout blocks:** [shell](https://ui.eskais.com/docs/components/shell/) (a full-height sidebar with its brand and account menu), [master-detail](https://ui.eskais.com/docs/components/master-detail/), [dashboard-grid](https://ui.eskais.com/docs/components/dashboard-grid/), [settings-page](https://ui.eskais.com/docs/components/settings-page/), [document-workspace](https://ui.eskais.com/docs/components/document-workspace/)
- **Accounts:** [auth-page](https://ui.eskais.com/docs/components/auth-page/), [account-menu](https://ui.eskais.com/docs/components/account-menu/), [invitation-panel](https://ui.eskais.com/docs/components/invitation-panel/), [pairing-code](https://ui.eskais.com/docs/components/pairing-code/), [device-approval](https://ui.eskais.com/docs/components/device-approval/), [secret-list](https://ui.eskais.com/docs/components/secret-list/), [secret-fingerprint](https://ui.eskais.com/docs/components/secret-fingerprint/)
- **Editing and forms:** [markdown-editor](https://ui.eskais.com/docs/components/markdown-editor/), [form](https://ui.eskais.com/docs/components/form/), [command](https://ui.eskais.com/docs/components/command/), [dialog](https://ui.eskais.com/docs/components/dialog/) (close and maximize built in), [confirm-dialog](https://ui.eskais.com/docs/components/confirm-dialog/)

## App SDK

Describe a resource once and get its table, form and detail page, wired to your API. [`@eskais/app-sdk`](packages/app-sdk) takes your resources (fields, service, relations, permissions, actions) and navigation, and the `resource-*` and `nav-*` blocks render the lists, forms, records, sidebar, command palette, breadcrumbs, notifications and appearance settings.

```tsx
import { data, defineNav, defineResource, navItem, restService } from "@eskais/app-sdk"
import { z } from "zod"

import { money, relation, text } from "@/components/ui/fields"

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (order) => order.number,
  // Each field says once its type, its words, its column, its filter and its control.
  fields: {
    id: data(z.number()),
    number: text({ label: "Number", readOnly: true }),
    customer: relation(() => customers, { label: "Customer", show: "name", required: true }),
    total: money({ label: "Total", required: true }),
  },
})

export const nav = defineNav({ items: [navItem(customers), navItem(orders)] })
```

`relation`, `related`, `lines` and `group` give the records it names and holds. It runs in any React app, with TanStack Router, the browser's history, a hash or a router of your own, over any backend: `npx app-sdk openapi` writes the OpenAPI contract it implements. With the Next.js adapter (App Router, 15 or 16), `navPage(nav, …)` from `@eskais/app-sdk/next/server` serves every resource from one catch-all route, rendered on the server.

```bash
npx shadcn@4.23.0 add @eskais/resource-page @eskais/nav-shell @eskais/nav-screen   # pnpm dlx, bunx --bun
npm install zod   # pnpm add, bun add
```

The items install `@eskais/app-sdk` and `@tanstack/react-query` at the exact versions they were built with; zod, for your schemas, is yours to choose.

Your backend's shape stays yours: page or offset paging, any sort parameters, your own error bodies and messages, your own transport and session, and one server-sent events stream shared by every live resource and job. The [App SDK guide](https://ui.eskais.com/docs/app-sdk/) covers screens, backends (REST, Spring Boot), sessions, actions, views, import and Next.js. The showcase has a whole back office built with it (`?demo=backoffice`).

## Mockups

[`@eskais/mockup`](packages/mockup) (the `eskais-mockup` command) builds an offline HTML mockup of one screen from your project's own components, before you build it, and checks it. It works in any shadcn project with React, Tailwind CSS v4 and TypeScript, and needs Node 22.12 or newer.

```bash
npm install -D -E @eskais/mockup@<version>   # or: pnpm add -D -E, bun add -d -E
npx eskais-mockup inspect                    # or: pnpm exec, bunx
npx eskais-mockup validate team
```

`<version>` is an Eskais UI release, like the tag in the registry URL without its `v`.

`inspect` lists your components and their props, or the registry items you haven't installed; `validate` builds `.mockups/<name>/screen.tsx` into `out.html` and checks it; `gallery` collects the screenshots of every state and theme into one page; `classes` lists every class in your sources that Tailwind doesn't generate. Install the package before `npx eskais-mockup`: the unscoped `eskais-mockup` on npm is a placeholder of ours that only prints how to install `@eskais/mockup`. See the [mockups guide](https://ui.eskais.com/docs/mockups/).

## Built with agents

This repository is designed to be developed by coding agents. [AGENTS.md](AGENTS.md) holds the design-system rules (spacing and type roles, elevation, tone, icons, touch targets, accessibility) that lint rules and tests enforce. The same conventions ship to consumers:

- **Agent skills:** `eskais-ui`, `eskais-app-sdk`, `eskais-perf` and `eskais-mockup`, installed into `.agents/skills` with Vercel's [skills CLI](https://github.com/vercel-labs/skills) or shadcn. See [agent skills](https://ui.eskais.com/docs/agent-skills/).

  ```bash
  npx skills@1.8.1 add p-otero/eskais-ui@<tag> --full-depth --skill eskais-ui --skill eskais-app-sdk --skill eskais-perf --skill eskais-mockup -a universal -y
  # pnpm dlx skills@1.8.1 …, bunx --bun skills@1.8.1 …; <tag> is the release in the registry URL
  ```

- **Lint rules:** `@eskais/lint-rules` installs an oxlint preset (`eskais-ui.oxlintrc.json`) that flags off-token spacing, theme utilities that don't exist, floating elevation on in-page cards, hand-drawn icons, icon buttons without a name and more.

## Develop

```bash
bun install
bun run dev        # showcase
bun run dev:site   # docs site
bun run verify     # lint, format check, typecheck, tests, registry build
```

See [AGENTS.md](AGENTS.md) for conventions and [docs/research](docs/research) for the decisions behind the design. `node tooling/readme-screenshots.mjs` regenerates the image above after `bun run build:showcase`.

## License

[MIT](LICENSE)
