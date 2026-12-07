import { CodeBlock } from "@/components/ui/code-block"
import { SectionHeading } from "@/components/ui/section-heading"

import { registryUrl, releaseTag, skillsCliVersion, uiSdkVersion, version } from "../release"

const setupPrompt = `Set up Eskais UI ${releaseTag} in this React project (React 19+, Tailwind CSS v4): components and theme, lint rules, agent skills and the mockup CLI. Everything runs on Node 22.12 or newer, with npm, pnpm or Bun, and every command works the same in bash and PowerShell.

Use the package manager the project already has. Its lockfile names it (package-lock.json: npm; pnpm-lock.yaml: pnpm; bun.lock or bun.lockb: Bun), or the packageManager field of package.json; ask me only when there is neither. Write each command below with its words:
- <dlx>, run a package without adding it: npx, pnpm dlx, bunx --bun
- <add>, add a dependency: npm install, pnpm add, bun add
- <exec>, run a command of an installed package: npx, pnpm exec, bunx
- -E saves the exact version with all three; -D adds a dev dependency (-d with Bun).

If an install fails because a release is too new, that is a release-age policy, set in the project or in the user's global config. pnpm: minimumReleaseAge (pnpm config get minimumReleaseAge shows the value in force; pnpm 11 and newer hold back releases younger than a day when nothing sets it). Bun: minimumReleaseAge under [install] in bunfig.toml or ~/.bunfig.toml. npm: min-release-age or before in .npmrc or ~/.npmrc. Don't change it and don't pick an older version: stop and tell me the package, its version and the setting. The fix, if I agree, is that manager's exclude list in the project (minimumReleaseAgeExclude in pnpm-workspace.yaml, minimumReleaseAgeExcludes in bunfig.toml): list the package by name (pnpm also takes a pattern such as @eskais/*).

1. Save exact versions before anything is installed: shadcn adds each item's dependencies at the exact version it was built with, and without this they are saved as ^ ranges. npm: save-exact=true in .npmrc. pnpm: saveExact: true in pnpm-workspace.yaml (create it if needed; pnpm ignores the .npmrc line). Bun: exact = true under [install] in bunfig.toml.
2. shadcn reads only the root tsconfig.json and needs an @/ alias there: if it lives in tsconfig.app.json, copy its paths up; if there is none, add "paths": { "@/*": ["./src/*"] } to both (no baseUrl) and the same alias to the bundler. If there is no components.json:
   <dlx> shadcn@latest init -b base -p nova
3. Add the registry, pinned to the release:
   <dlx> shadcn@latest registry add "@eskais=${registryUrl}"
4. Install UI SDK at the exact version the registry pins:
   <add> -E @ui-sdk/react@${uiSdkVersion} @ui-sdk/core@${uiSdkVersion}
5. Put @layer ui-sdk; on the first line of the global stylesheet, above @import "tailwindcss". Add the theme, the Geist font and the lint rules (--overwrite replaces init's lib/utils.ts):
   <dlx> shadcn@latest add @eskais/theme @eskais/font-geist @eskais/lint-rules --yes --overwrite
   If the project lints with oxlint, extend eskais-ui.oxlintrc.json from its .oxlintrc.json.
6. Add the Eskais skills and UI SDK's own skill to .agents/skills (Claude Code: add -a claude-code to both):
   <dlx> skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-ui --skill eskais-perf --skill eskais-mockup -a universal -y
   <dlx> skills@${skillsCliVersion} add ./node_modules/@ui-sdk/core/skills/ui-sdk -a universal -y
7. Add the mockup CLI as an exact dev dependency and check that it reads the project:
   <add> -D -E @eskais/mockup@${version}
   <exec> eskais-mockup inspect
8. In AGENTS.md (create it if needed), note: use the eskais-ui and ui-sdk skills before building or changing a screen, eskais-perf for long lists, effects and motion, eskais-mockup for mockups; add components with shadcn@latest add @eskais/<name> through the project's <dlx>, written out for its package manager.

Then tell me which package manager you used and why, what you installed, what you skipped and why, and the output of inspect.`

const buildPrompt = `Build a team settings page with Eskais UI: a profile form with name, email and avatar, notification switches, and a danger zone that deletes the workspace after a confirm dialog. Mock it up first with the eskais-mockup skill and show me every screen in light and dark, then build it from the components and add the agent test.`

function QuickStart() {
  return (
    <section aria-labelledby="quick-start-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="quick-start-title"
        eyebrow="Quick start"
        title="Set up everything with one prompt."
        description="Paste it into your coding agent: it adds the registry, theme, lint rules, agent skills and mockup CLI, pinned to this release."
      />
      <div className="flex flex-col gap-group">
        <CodeBlock
          code={setupPrompt}
          language="plaintext"
          title="Setup prompt"
          wrap
          maxHeight="24rem"
          labels={{ copy: "Copy setup prompt" }}
        />
        <p className="text-body text-muted-foreground">Then ask your agent to build something:</p>
        <CodeBlock
          code={buildPrompt}
          language="plaintext"
          title="Example prompt"
          wrap
          labels={{ copy: "Copy example prompt" }}
        />
      </div>
    </section>
  )
}

export { buildPrompt, QuickStart, setupPrompt }
