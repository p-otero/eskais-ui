import { CodeBlock } from "@/components/ui/code-block"
import { SectionHeading } from "@/components/ui/section-heading"

import { registryUrl, releaseTag, skillsCliVersion, uiSdkVersion, version } from "../release"

const setupPrompt = `Set up Eskais UI ${releaseTag} in this React project (React 19+, Tailwind CSS v4): components and theme, lint rules, agent skills and the mockup CLI. Use the project's package manager. <dlx> is npx, pnpm dlx or bunx --bun; <add> is npm install, pnpm add or bun add; <exec> is npx, pnpm exec or bunx. Commands work the same in bash and PowerShell. If a release-age policy (minimumReleaseAge) blocks an install, stop and ask me instead of changing it.

1. shadcn reads only the root tsconfig.json and needs an @/ alias there: if it lives in tsconfig.app.json, copy its paths up; if there is none, add "paths": { "@/*": ["./src/*"] } to both (no baseUrl) and the same alias to the bundler. If there is no components.json:
   <dlx> shadcn@latest init -b base -p nova
2. Add the registry, pinned to the release:
   <dlx> shadcn@latest registry add "@eskais=${registryUrl}"
3. Install UI SDK at the exact version the registry pins:
   <add> -E @ui-sdk/react@${uiSdkVersion} @ui-sdk/core@${uiSdkVersion}
4. Put @layer ui-sdk; on the first line of the global stylesheet, above @import "tailwindcss". Add the theme, the Geist font and the lint rules (--overwrite replaces init's lib/utils.ts):
   <dlx> shadcn@latest add @eskais/theme @eskais/font-geist @eskais/lint-rules --yes --overwrite
   If the project lints with oxlint, extend eskais-ui.oxlintrc.json from its .oxlintrc.json.
5. Add the Eskais skills and UI SDK's own skill to .agents/skills (Claude Code: add -a claude-code to both):
   <dlx> skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-ui --skill eskais-perf --skill eskais-mockup -a universal -y
   <dlx> skills@${skillsCliVersion} add ./node_modules/@ui-sdk/core/skills/ui-sdk -a universal -y
6. Add the mockup CLI (Node 22.12+) as an exact dev dependency (with Bun, -d for -D) and check that it reads the project:
   <add> -D -E @eskais/mockup@${version}
   <exec> eskais-mockup inspect
7. In AGENTS.md (create it if needed), note: use the eskais-ui and ui-sdk skills before building or changing a screen, eskais-perf for long lists, effects and motion, eskais-mockup for mockups; add components with <dlx> shadcn@latest add @eskais/<name>. With npm, after every add, set @ui-sdk/react and @ui-sdk/core in package.json back to ${uiSdkVersion}: npm writes a caret range.

Then tell me what you installed, what you skipped and why, and the output of inspect.`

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
