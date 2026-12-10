import { CopyIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { CodeBlock } from "@/components/ui/code-block"
import { Collapsible, CollapsibleIcon, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { toast } from "@/components/ui/toast"

import { registryUrl, releaseTag, skillsCliVersion, uiSdkVersion, version } from "../release"
import { Install } from "./install"
import { LandingSection } from "./landing-section"

const setupPrompt = `Set up Eskais UI ${releaseTag} in this React project (React 19+, Tailwind CSS v4): components and theme, lint rules, agent skills and the mockup CLI. Everything runs on Node 22.12 or newer, with npm, pnpm or Bun, and every command works the same in bash and PowerShell.

Use the package manager the project already has. Its lockfile names it (package-lock.json: npm; pnpm-lock.yaml: pnpm; bun.lock or bun.lockb: Bun), or the packageManager field of package.json; ask me only when there is neither. Write each command below with its words:
- <dlx>, run a package without adding it: npx, pnpm dlx, bunx --bun
- <add>, add a dependency: npm install, pnpm add, bun add
- <exec>, run a command of an installed package: npx, pnpm exec, bunx
- -E saves the exact version with all three; -D adds a dev dependency (-d with Bun).

If an install fails because a release is too new, that is a release-age policy, set in the project or in the user's global config. pnpm: minimumReleaseAge (pnpm config get minimumReleaseAge shows the value in force; pnpm 11 and newer hold back releases younger than a day when nothing sets it). Bun: minimumReleaseAge under [install] in bunfig.toml or ~/.bunfig.toml. npm: min-release-age or before in .npmrc or ~/.npmrc. Don't change it and don't pick an older version: stop and tell me the package, its version and the setting. The fix, if I agree, is that manager's exclude list in the project (minimumReleaseAgeExclude in pnpm-workspace.yaml, minimumReleaseAgeExcludes in bunfig.toml). When the held package is one of ours, propose all of them at once, since every @eskais package is published with provenance and the first App SDK block adds @eskais/app-sdk after @eskais/mockup: "@eskais/*" for pnpm, which takes a pattern; @eskais/mockup and @eskais/app-sdk by name for Bun. npm has no exclude list, so there the choice is the policy itself, which is mine.

1. Save exact versions before anything is installed: shadcn adds each item's dependencies at the exact version it was built with, and without this they are saved as ^ ranges. npm: save-exact=true in .npmrc. pnpm: saveExact: true in pnpm-workspace.yaml (create it if needed; pnpm ignores the .npmrc line). Bun: exact = true under [install] in bunfig.toml.
2. shadcn reads only the root tsconfig.json and needs an @/ alias there: if it lives in tsconfig.app.json, copy its paths up; if there is none, add "paths": { "@/*": ["./src/*"] } to both (no baseUrl) and the same alias to the bundler. If there is no components.json:
   <dlx> shadcn@latest init -b base -p nova
3. Add the registry, pinned to the release:
   <dlx> shadcn@latest registry add "@eskais=${registryUrl}"
4. Install UI SDK at the exact version the registry pins:
   <add> -E @ui-sdk/react@${uiSdkVersion} @ui-sdk/core@${uiSdkVersion}
5. Put @layer ui-sdk; on the first line of the global stylesheet, above @import "tailwindcss". Add the theme, the Geist font and the lint rules (--overwrite replaces init's lib/utils.ts):
   <dlx> shadcn@latest add @eskais/theme @eskais/font-geist @eskais/lint-rules --yes --overwrite
   In a Next.js project, the font item replaces the Geist that init loads through next/font/google: remove that import, its Geist and Geist_Mono constants and their variables from the className in the root layout (app/layout.tsx or src/app/layout.tsx), so only one Geist loads and the build needs no network.
   Wire the lint rules, since the installed components and the skills rely on them: lint-rules adds oxlint as a dev dependency and writes eskais-ui.oxlintrc.json. If the project already lints with oxlint, extend ./eskais-ui.oxlintrc.json from its .oxlintrc.json. Otherwise create .oxlintrc.json with { "extends": ["./eskais-ui.oxlintrc.json"], "ignorePatterns": ["eskais-*.js"] } and add a script that runs oxlint: "lint": "oxlint" when package.json has no lint script, or "lint:ui": "oxlint" beside one that runs another linter (keep that one). Run the script once.
6. Add the Eskais skills and UI SDK's own skill to .agents/skills (Claude Code: add -a claude-code to both). eskais-app-sdk comes now, so skills-lock.json pins it with the others; the App SDK blocks bring the same files again later:
   <dlx> skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-ui --skill eskais-app-sdk --skill eskais-perf --skill eskais-mockup -a universal -y
   <dlx> skills@${skillsCliVersion} add ./node_modules/@ui-sdk/core/skills/ui-sdk -a universal -y
7. Add the mockup CLI as an exact dev dependency and check that it reads the project:
   <add> -D -E @eskais/mockup@${version}
   <exec> eskais-mockup inspect
8. In AGENTS.md (create it if needed), note: use the eskais-ui and ui-sdk skills before building or changing a screen, eskais-app-sdk for screens over data (a screen that lists or edits records reads them through an App SDK resource, and inspect shows no warning before it is done), eskais-perf for long lists, effects and motion, eskais-mockup for mockups; add components with shadcn@latest add @eskais/<name> through the project's <dlx>, written out for its package manager.

Then tell me which package manager you used and why, what you installed, what you skipped and why, the output of inspect and of the lint script.`

const buildPrompt = `Build a team settings page with Eskais UI: a profile form with name, email and avatar, notification switches, and a danger zone that deletes the workspace after a confirm dialog. Mock it up first with the eskais-mockup skill and show me every screen in light and dark, then build it from the components and add the agent test.`

const copySetupPrompt = () =>
  navigator.clipboard.writeText(setupPrompt).then(
    () => toast.success("Setup prompt copied"),
    () => toast.error("Couldn't copy the prompt"),
  )

const promptOpening = setupPrompt.split("\n\n").slice(0, 2).join("\n\n")

function SetupPrompt() {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="gap-items">
      {!open && (
        <div className="relative">
          <CodeBlock code={promptOpening} language="plaintext" title="Setup prompt" wrap copyable={false} />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-background"
          />
        </div>
      )}
      <CollapsiblePanel>
        <CodeBlock
          code={setupPrompt}
          language="plaintext"
          title="Setup prompt"
          wrap
          labels={{ copy: "Copy setup prompt" }}
        />
      </CollapsiblePanel>
      <div className="flex flex-wrap gap-items">
        <CollapsibleTrigger className="border">
          {open ? "Show less" : "Show the full prompt"}
          <CollapsibleIcon />
        </CollapsibleTrigger>
        {!open && (
          <Button variant="ghost" onClick={copySetupPrompt}>
            <CopyIcon />
            Copy setup prompt
          </Button>
        )}
      </div>
    </Collapsible>
  )
}

function QuickStart() {
  return (
    <LandingSection
      id="start"
      number={4}
      title="Set up everything with one prompt."
      description="Paste it into your coding agent: it adds the registry, theme, lint rules, agent skills and mockup CLI, pinned to this release."
    >
      <div className="flex flex-col gap-group">
        <SetupPrompt />
        <p className="text-body text-muted-foreground">Then ask your agent to build something:</p>
        <CodeBlock
          code={buildPrompt}
          language="plaintext"
          title="Example prompt"
          wrap
          labels={{ copy: "Copy example prompt" }}
        />
      </div>
      <Install />
    </LandingSection>
  )
}

export { buildPrompt, copySetupPrompt, QuickStart, setupPrompt }
