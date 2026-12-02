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
- **Accessibility checked in CI.** axe and pixel contrast in Chrome, in the default and compact themes, light and dark, and every colour palette; 44px touch targets and no zoom-on-focus on phones.
- **Installs clean.** CI adds every item to a fresh npm app and a fresh pnpm app (no Bun), and every pinned dependency is at least 7 days old, for package managers that hold back young releases. Registry code imports nothing from Node or Bun.
- **React Compiler-clean and fast by default.** The showcase builds with `babel-plugin-react-compiler` and runs the browser checks on it; long lists and tables virtualize past 200 rows and stay reachable by keyboard, agents and find in page.
- **One design system.** Spacing, type, elevation, tone and motion are role tokens; compact, glass and colour palettes are runtime attributes, not reinstalls.

## Quick start

Add the registry to `components.json` (from `npx shadcn@latest init`):

```json
{
  "registries": {
    "@eskais": "https://raw.githubusercontent.com/p-otero/eskais-ui/refs/tags/v0.2.22/public/r/{name}.json"
  }
}
```

Put `@layer ui-sdk;` first in your global CSS, above `@import "tailwindcss"`, then add components:

```bash
npx shadcn@latest add @eskais/theme @eskais/font-geist @eskais/agent-task-board
```

The [installation guide](https://ui.eskais.com/docs/installation/) covers aliases and subpath imports, `utils`, fonts, the appearance setup and known shadcn caveats; [Theming](https://ui.eskais.com/docs/theming/) covers seed tokens, palettes, compact and glass; [Agents](https://ui.eskais.com/docs/agents/) covers the agent bridge. Requires React 19, Tailwind CSS v4 and Node with npm or pnpm.

## Status

Version **0.2.22**. Before 1.0 a minor version can break compatibility. UI SDK is in beta and pinned to an exact version (`0.1.0-beta.12`); see the [changelog](CHANGELOG.md) and [releases](https://github.com/p-otero/eskais-ui/releases). The URL above pins a release through `refs/tags/`; change the tag to upgrade.

## Highlights

The [full catalog](https://ui.eskais.com/docs/components/) has 140+ registry items, each with a live demo, its API and the actions an agent can take.

- **Agent work:** [agent-task-board](https://ui.eskais.com/docs/components/agent-task-board/), [task-card](https://ui.eskais.com/docs/components/task-card/), [attempt-timeline](https://ui.eskais.com/docs/components/attempt-timeline/), [usage](https://ui.eskais.com/docs/components/usage/), [proposal-actions](https://ui.eskais.com/docs/components/proposal-actions/), [inbox](https://ui.eskais.com/docs/components/inbox/)
- **Data:** [server-data-table](https://ui.eskais.com/docs/components/server-data-table/), [data-table](https://ui.eskais.com/docs/components/data-table/), [filter-panel](https://ui.eskais.com/docs/components/filter-panel/), [chart](https://ui.eskais.com/docs/components/chart/), and the [server data guide](https://ui.eskais.com/docs/server-data/)
- **Layout blocks:** [shell](https://ui.eskais.com/docs/components/shell/), [master-detail](https://ui.eskais.com/docs/components/master-detail/), [dashboard-grid](https://ui.eskais.com/docs/components/dashboard-grid/), [settings-page](https://ui.eskais.com/docs/components/settings-page/), [document-workspace](https://ui.eskais.com/docs/components/document-workspace/)
- **Accounts:** [auth-page](https://ui.eskais.com/docs/components/auth-page/), [account-menu](https://ui.eskais.com/docs/components/account-menu/), [invitation-panel](https://ui.eskais.com/docs/components/invitation-panel/), [pairing-code](https://ui.eskais.com/docs/components/pairing-code/), [device-approval](https://ui.eskais.com/docs/components/device-approval/), [secret-list](https://ui.eskais.com/docs/components/secret-list/), [secret-fingerprint](https://ui.eskais.com/docs/components/secret-fingerprint/)
- **Editing and forms:** [markdown-editor](https://ui.eskais.com/docs/components/markdown-editor/), [form](https://ui.eskais.com/docs/components/form/), [command](https://ui.eskais.com/docs/components/command/), [confirm-dialog](https://ui.eskais.com/docs/components/confirm-dialog/)

## Built with agents

This repository is designed to be developed by coding agents. [AGENTS.md](AGENTS.md) holds the design-system rules (spacing and type roles, elevation, tone, icons, touch targets, accessibility) that lint rules and tests enforce, and the same conventions ship to consumers as [agent skills](https://ui.eskais.com/docs/agent-skills/) installed with Vercel's [skills CLI](https://github.com/vercel-labs/skills) (`npx skills add p-otero/eskais-ui@<tag> --full-depth`) or shadcn.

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
