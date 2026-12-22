# Back office example: agent instructions

This app is a back office on Next.js 16 built with `@eskais/app-sdk` and the Eskais UI `resource-*` and `nav-*` blocks. Treat it as a consumer project: a screen over data starts from a resource, an action or the navigation manifest in `src/admin`, never from a hand-written fetch, table or form.

## Skills

Load these before changing a screen:

| Skill            | For                                                                                |
| ---------------- | ---------------------------------------------------------------------------------- |
| `eskais-app-sdk` | resources, actions, permissions, navigation, forms, files, jobs, sessions, Next.js |
| `eskais-ui`      | which component to use, tokens and spacing, the registry                           |
| `ui-sdk`         | parts, controllers and agent actions under every component                         |

In a project that installs Eskais UI, they live in `.agents/skills/`:

```bash
npx shadcn@4.23.0 add @eskais/eskais-ui-skill @eskais/eskais-app-sdk-skill
cp -r node_modules/@ui-sdk/core/skills/ui-sdk .agents/skills/
```

Any App SDK block installs `eskais-app-sdk` on its own. `node_modules/@eskais/app-sdk/skills/eskais-app-sdk` holds the copy for the installed version. Claude Code reads `.claude/skills`, so link each folder:

```bash
mkdir -p .claude/skills
for skill in eskais-app-sdk eskais-ui ui-sdk; do ln -s "../../.agents/skills/$skill" ".claude/skills/$skill"; done
```

In this repository, the skills' sources are `../../packages/app-sdk/skills/eskais-app-sdk`, `../../skills/eskais-ui` and `../../node_modules/@ui-sdk/core/skills/ui-sdk`.

## Where things go

- `src/admin/resources.tsx`, `nav.ts`, `permissions.ts` (the `Permission` names and each role's grant) and `app.ts` (`defineApp` with the `permissions`) are the definitions; each resource, action and nav item says who may with `can: ({ has, row }) => …`. The server and the browser both load them, so the nav has no router.
- `src/admin/backend.ts` is what the server calls; the browser reaches it only through `src/app/api/<key>/[[...id]]/route.ts` (`resourceHandler`).
- `src/app/(admin)/[[...path]]/page.tsx` (`navPage`) serves every resource screen; a page of your own goes beside it.
- `src/admin/session.ts` reads the signed-in user once per request (`getUser`), and the server decides as them with `app.as(user)` (`getSession`). The layout hands the same user to `src/admin/providers.tsx`, whose `<DataLayer app={app} user={user}>` decides in the browser with the same `can`, with `useNextRouter`. `GET /api/me` answers the same user with their `permissions`.
- Every text a person reads comes from `src/messages/<locale>.json`: App SDK's under `eskais`, the app's under `app`.
- Signatures: `node_modules/@eskais/app-sdk/docs/api.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
