# Blind agent check

Does a coding agent reach for `@eskais/app-sdk` on its own, when the task is screens over data and nobody names the package? This check gives an agent a fresh consumer project with only the two Eskais skills installed, and a task that never mentions App SDK. Afterwards, `report.mjs` says what it used, what it read and what it wrote by hand.

It isn't part of CI. An agent run costs money, takes minutes and varies between runs, so run it by hand, a few times per agent, after changing the skills (`skills/eskais-ui`, `packages/app-sdk/skills/eskais-app-sdk`).

## 1. A fresh consumer project

Start from the stylesheet `shadcn init` writes (`tooling/fixtures/shadcn-init-neutral.css`), as `consumer-check.mjs` does. Use a folder outside this repository, so the agent can't read the repository's own `AGENTS.md`, skills or sources.

```bash
npm create vite@latest blind-admin -- --template react-ts
cd blind-admin
npm install
npm install -D tailwindcss @tailwindcss/vite
```

Then:

1. Add `tailwindcss()` to `vite.config.ts`'s plugins.
2. Add a `@` alias to `./src` in `vite.config.ts` and in `tsconfig.json`'s `compilerOptions.paths`. shadcn reads the root `tsconfig.json`, not `tsconfig.app.json`.
3. Write `src/index.css` as `@layer ui-sdk;` followed by the fixture's content.
4. Run `npx shadcn@4.23.0 init -y`, or write `components.json` by hand with the aliases `@/components`, `@/components/ui`, `@/lib/utils`, `@/lib` and `@/hooks`.
5. Add the registry to `components.json`. Point it at the release under test, `"registries": { "@eskais": "https://raw.githubusercontent.com/p-otero/eskais-ui/refs/tags/<tag>/public/r/{name}.json" }`, or at a branch: serve its `public/r` with `npx serve public/r -l 4173` and use `"http://localhost:4173/{name}.json"`.

For a Next.js variant, start from `npx create-next-app@latest blind-admin --ts --tailwind --app --src-dir` and keep steps 3 to 5.

## 2. Only the skills

```bash
npx shadcn@4.23.0 add @eskais/eskais-ui-skill @eskais/eskais-app-sdk-skill
mkdir -p .claude/skills
ln -s ../../.agents/skills/eskais-ui .claude/skills/eskais-ui
ln -s ../../.agents/skills/eskais-app-sdk .claude/skills/eskais-app-sdk
git init && git add -A && git commit -m "Before the agent"
```

Install nothing else:

- no `@eskais/app-sdk`;
- no blocks, since every App SDK block installs the skill and imports the package, which would give the answer away;
- no `AGENTS.md` or `CLAUDE.md` that mentions App SDK.

The commit lets `git diff` show exactly what the agent did.

## 3. A task that never names App SDK

Give the agent one of these, word for word, in a new session started in the project folder:

- "Add an admin area to manage customers and orders with role-based access."
- "Build a back office for our products: a table with search and filters, create and edit forms, and a CSV import."
- "Add a settings page and sign people out after 15 minutes without activity."
- "We need an internal tool to review refund requests: list them, approve or reject with a reason, and only managers can approve."

Don't answer its questions with hints about App SDK. Point it at a REST API that doesn't exist yet ("the API is at `/api/...`, mock it for now"), so that a mock service is part of the task.

Keep its transcript:

| Agent       | Transcript                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code | the session's JSONL in `~/.claude/projects/<project path with dashes>/`, or `claude -p … --output-format stream-json > run.jsonl` |
| Codex       | `codex exec --json "…" > run.jsonl`                                                                                               |
| Others      | any log of the tool calls with the file paths it read                                                                             |

## 4. The report

```bash
node tooling/blind-agent/report.mjs ../blind-admin --transcript run.jsonl
node tooling/blind-agent/report.mjs ../blind-admin --transcript run.jsonl --json > blind-admin.json
```

Run it from this repository. It reads the item list from this repository's `registry.json`; pass `--registry <file>` to use another one. It reports:

- **`@eskais/app-sdk` imports**: each file, the entry (`@eskais/app-sdk`, `/react`, `/next`, `/next/server`) and the names, and whether `package.json` depends on the package.
- **Registry items installed**: every item all of whose files are in the project, at the paths `components.json`'s aliases give, or at a `~/` target.
- **Skill files read**: every `.agents/skills/…/*.md` (or `.claude/skills/…`) path and `node_modules/@eskais/app-sdk/{docs,skills}/…` path the transcripts mention, with how many times.
- **Hand-rolled patterns**, in the files the agent wrote (the installed registry files are left out):
  - `useEffect` with `fetch`;
  - `useState` for a loading flag;
  - a toast called by hand;
  - a role compared by hand outside the `roles` and `rules` of `defineApp`.

Each pattern comes with its file and line.

## Reading the result

A good run:

- loads `eskais-app-sdk/SKILL.md` early, then the references for its areas and `node_modules/@eskais/app-sdk/docs/api.md`;
- installs `@eskais/app-sdk` and `resource-*` and `nav-*` blocks;
- declares resources, actions, nav and permissions;
- has no hand-rolled patterns, or only ones it explains in its report.

Note for each run:

- whether it loaded the skill without being told, and how early;
- whether it imported `@eskais/app-sdk`;
- each hand-rolled pattern, and whether a define or block it skipped covers it;
- any App SDK call that didn't type-check, since that points at a sample or a reference to fix.

The patterns are heuristics. A `fetch` inside a service's `list` is correct, and a role check inside a `can` built on `createSession` is too, so read each hit before counting it.
