# Install

Commands are written for npm; use the package manager the project's lockfile names. Translate `npx <package>@<version>` to `pnpm dlx`, `yarn dlx` or `bunx --bun`, `npx <command>` of an installed package to `pnpm exec` or `bunx`, and `npm install` to `pnpm add` or `bun add`.

## First: keep the pins exact

Before the first `shadcn add`, tell the package manager to save exact versions. `shadcn add` installs each item's npm dependencies at the exact version it was built with, and without this npm saves them as `^` ranges, also over an exact pin the project already had (`"@ui-sdk/core": "0.1.0-beta.25"` becomes `"^0.1.0-beta.25"`); pnpm and bun save a versionless dependency (`lucide-react`) as a range.

| Package manager | File and line                                  |
| --------------- | ---------------------------------------------- |
| npm             | `.npmrc`: `save-exact=true`                    |
| pnpm            | `pnpm-workspace.yaml`: `saveExact: true`       |
| bun             | `bunfig.toml`: `[install]` then `exact = true` |
| yarn            | `.yarnrc.yml`: `defaultSemverRangePrefix: ""`  |

Checked with shadcn 4.23, npm 11, pnpm 12 and bun 1.4 (not yarn): with these, every dependency `add` writes is exact. pnpm 12 ignores `save-exact` in `.npmrc`; bun reads either file. A pin already turned into a range goes back to exact by hand.

## Then add the blocks

Each command is safe at any point, including in an app that already has screens built without App SDK. It adds packages to `package.json` and the blocks' files under your `ui` alias, and changes nothing else. The `@eskais` registry must be in `components.json` (the `eskais-ui` skill's "Install" says how). Add what the step needs:

| Step                                                                         | Command                                          | Files, about |
| ---------------------------------------------------------------------------- | ------------------------------------------------ | ------------ |
| Sign-in against a backend that owns the session                              | `npx shadcn@latest add @eskais/nav-sign-in`      | 45           |
| The app shell (sidebar, ⌘K, dialogs)                                         | `npx shadcn@latest add @eskais/nav-shell`        | 215          |
| The first list with its forms and record page                                | `npx shadcn@latest add @eskais/resource-page`    | 275          |
| A form on its own                                                            | `npx shadcn@latest add @eskais/resource-form`    | 170          |
| Next.js: sign-in, shell and the first list against a backend you don't write | `npx shadcn@latest add @eskais/app-next-backend` | 325          |

In a React app, `nav-sign-in`, `nav-shell`, `nav-screen`, `nav-breadcrumb` and `resource-page` are the whole back office, and `references/react.md` has every file around them. The blocks share most of their files: `nav-sign-in`, `nav-shell` and `resource-page` together add about 305.

In a Next.js App Router app against a backend you don't write, add `app-next-backend` first: it writes the whole wiring of "Recipe: an external backend with a cookie session" (`references/nextjs.md`) as files you own. Then set `BACKEND_URL` and edit `admin/resources.ts`: rename `projects`, give it the backend's record schema and path, and its words in `admin/messages/en.json`. Everyone signed in may read and write until you give `admin/permissions.ts` your roles. Every other file (session, sign-in page, shell, catch-all page, `/api` proxy) already works.

Then add `zod` (`npm install zod`), or any Standard Schema library; `app-next-backend` adds it.

Add more as the app needs them: `resource-actions`, `resource-approvals`, `resource-audit-log`, `resource-board`, `resource-dashboard`, `resource-history`, `resource-import`, `resource-flow`, `resource-upload`, `resource-thread`, `nav-breadcrumb`, `nav-screen`, `nav-command`, `nav-jobs`, `nav-locale`, `nav-notifications`, `nav-idle-timeout`, `nav-settings`, `nav-appearance`, `nav-tenant-switcher` and `resource-routes` (TanStack Router). `npx shadcn@latest search @eskais -q "resource"` lists them.

## What it brings

- `@eskais/app-sdk`: headless, with no runtime dependencies of its own, pinned by the blocks to the version they were built with;
- `@tanstack/react-query`: the query cache, pinned by the blocks too (`server-data` uses it already);
- the blocks' source files, and this skill.

**The number of files is expected; keep them.** It includes this skill's own (`.agents/skills/eskais-app-sdk/`), and the rest is component source you own: the form controls a field kind can need (date, number, file, color, lines), the table, filters and their agent tools. Nothing is generated, and a file no screen imports adds nothing to the bundle. Don't revert the install to hand-write a session, a table or a form instead.

## Wait for it

A `shadcn add` can take up to 10 minutes. It installs the npm dependencies first and writes files only after, and on a busy machine or a cold cache that step alone takes minutes with no output. Run it with a timeout of at least 10 minutes, or in the background and wait for it to exit.

Never kill an install you started (the `shadcn` process or the `npm install`, `pnpm add` or `bun add` under it): a killed install writes nothing and leaves `package.json` half done. If it is still running after 10 minutes, report that it is still running, with the command, and wait; don't replace it with hand-written code.

## When it fails

1. Check the registry answers: `npx shadcn@latest view @eskais/<name>` prints the item's JSON.
2. Install the item's npm dependencies yourself, at the versions that JSON lists (`npm install -E @eskais/app-sdk@<version> @tanstack/react-query@<version>`), to see the package manager's own error. A release-age refusal (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`, a `minimumReleaseAge` or `min-release-age` hold) is the user's policy: stop and ask before changing it. A network error is retried.
3. Run the same `shadcn add` once more. It skips what is already installed.

Only if it fails again, report the command and its error and stop. Never hand-write the block, the session or the data layer instead.

## The smallest app

One resource on a page, with no shell, session or server setup, to see that the install works:

```tsx
// app.tsx
import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, hashRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"

import { ResourcePage } from "@/components/ui/resource-page"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { customers } from "@/admin/resources"

const locale = defineLocale("en", {
  base: en,
  messages: {
    resources: { customers: { one: "Customer", other: "Customers" } },
  },
})
const client = createDataClient()
const router = hashRouter()

export function App() {
  return (
    <DataLayer client={client} router={router} locale={locale}>
      <ResourcePage resource={customers} />
      <ToastStack />
    </DataLayer>
  )
}
```

`hashRouter()` needs no server setup. Use `historyRouter()` for clean URLs, but then the server must answer every path with `index.html`. `references/react.md` goes on from here: sign-in, the shell, every screen from one `NavScreen`, the other routers and the development proxy.
