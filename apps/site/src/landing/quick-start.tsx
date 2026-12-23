import { CopyIcon } from "lucide-react"
import { useState, useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { CodeBlock } from "@/components/ui/code-block"
import { Collapsible, CollapsibleIcon, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"

import { useLocationHash } from "../hooks/use-location-hash"
import { registryUrl, releaseTag, shadcn, skillsCliVersion, uiSdkVersion, version } from "../release"
import { Install } from "./install"
import { LandingSection } from "./landing-section"

const setupPrompt = `Set up Eskais UI ${releaseTag} in this React project (React 19+, Tailwind CSS v4): components and theme, lint rules, agent skills and the mockup CLI. Everything runs on Node 22.12 or newer (22.18 once an App SDK block adds @eskais/app-sdk), with npm, pnpm or Bun, and every command works the same in bash and PowerShell.

Use the package manager the project already has. Its lockfile names it (package-lock.json: npm; pnpm-lock.yaml: pnpm; bun.lock or bun.lockb: Bun), or the packageManager field of package.json; ask me only when there is neither. Write each command below with its words:
- <dlx>, run a package without adding it: npx, pnpm dlx, bunx --bun
- <add>, add a dependency: npm install, pnpm add, bun add
- <exec>, run a command of an installed package: npx, pnpm exec, bunx
- -E saves the exact version with all three; -D adds a dev dependency (-d with Bun).

If an install fails because a release is too new, that is a release-age policy, set in the project or in the user's global config. pnpm: minimumReleaseAge (pnpm config get minimumReleaseAge shows the value in force; pnpm 11 and newer hold back releases younger than a day when nothing sets it). Bun: minimumReleaseAge under [install] in bunfig.toml or ~/.bunfig.toml. npm: min-release-age or before in .npmrc or ~/.npmrc. Don't change it and don't pick an older version: stop and tell me the package, its version and the setting. The fix, if I agree, is that manager's exclude list in the project (minimumReleaseAgeExclude in pnpm-workspace.yaml, minimumReleaseAgeExcludes in bunfig.toml). When the held package is one of @eskais or @ui-sdk, propose both scopes at once, since every release of both is published with provenance, the components need the UI SDK version they were built with and the first App SDK block adds @eskais/app-sdk after @eskais/mockup: "@eskais/*" and "@ui-sdk/*" for pnpm, which takes patterns; @eskais/mockup, @eskais/app-sdk, @ui-sdk/core and @ui-sdk/react by name for Bun. npm has no exclude list, so there the choice is the policy itself, which is mine.

Installs take time: shadcn add installs the npm dependencies before it writes any file, and can take up to 10 minutes with no output on a busy machine or a cold cache. Run each install with a timeout of at least 10 minutes, or in the background, and wait for it to exit. Never kill an install you started (shadcn, or the npm, pnpm or bun install under it): a killed install writes nothing. If one is still running after 10 minutes, tell me the command and keep waiting; never write by hand what it was installing.

1. Save exact versions before anything is installed: shadcn adds each item's dependencies at the exact version it was built with, and without this they are saved as ^ ranges. npm: save-exact=true in .npmrc. pnpm: saveExact: true in pnpm-workspace.yaml (create it if needed; pnpm ignores the .npmrc line). Bun: exact = true under [install] in bunfig.toml.
2. shadcn reads only the root tsconfig.json and needs an @/ alias there: if it lives in tsconfig.app.json, copy its paths up; if there is none, add "paths": { "@/*": ["./src/*"] } to both (no baseUrl) and the same alias to the bundler. If there is no components.json:
   <dlx> ${shadcn} init -b base -p nova
3. Add the registry, pinned to the release:
   <dlx> ${shadcn} registry add "@eskais=${registryUrl}"
4. Install UI SDK at the exact version the registry pins:
   <add> -E @ui-sdk/react@${uiSdkVersion} @ui-sdk/core@${uiSdkVersion}
5. Put @layer ui-sdk; on the first line of the global stylesheet, above @import "tailwindcss". Add the theme, the Geist font and the lint rules (--overwrite replaces init's lib/utils.ts):
   <dlx> ${shadcn} add @eskais/theme @eskais/font-geist @eskais/lint-rules --yes --overwrite
   In a Next.js project, the font item replaces the Geist that init loads through next/font/google: remove that import, its Geist and Geist_Mono constants and their variables from the className in the root layout (app/layout.tsx or src/app/layout.tsx), so only one Geist loads and the build needs no network.
   Wire the lint rules, since the installed components and the skills rely on them: lint-rules adds oxlint as a dev dependency and writes eskais-ui.oxlintrc.json. If the project already lints with oxlint, extend ./eskais-ui.oxlintrc.json from its .oxlintrc.json. Otherwise create .oxlintrc.json with { "extends": ["./eskais-ui.oxlintrc.json"], "ignorePatterns": ["eskais-*.js"] } and add a script that runs oxlint: "lint": "oxlint" when package.json has no lint script, or "lint:ui": "oxlint" beside one that runs another linter (keep that one). Run the script once.
6. Add the Eskais skills and UI SDK's own skill to .agents/skills (Claude Code: add -a claude-code to both). eskais-app-sdk comes now, so skills-lock.json pins it with the others; the App SDK blocks bring the same files again later:
   <dlx> skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-ui --skill eskais-app-sdk --skill eskais-perf --skill eskais-mockup -a universal -y
   <dlx> skills@${skillsCliVersion} add ./node_modules/@ui-sdk/core/skills/ui-sdk -a universal -y
7. Add the mockup CLI as an exact dev dependency and check that it reads the project:
   <add> -D -E @eskais/mockup@${version}
   <exec> eskais-mockup inspect
8. In AGENTS.md (create it if needed), note: use the eskais-ui and ui-sdk skills before building or changing a screen, eskais-app-sdk for screens over data (a screen that lists or edits records reads them through an App SDK resource, the lint script and inspect show no error or warning before it is done, and a Next.js app over a backend it doesn't own starts from shadcn add @eskais/app-next-backend), eskais-perf for long lists, effects and motion, eskais-mockup for mockups; add components with ${shadcn} add @eskais/<name> through the project's <dlx>, written out for its package manager.

Then tell me which package manager you used and why, what you installed, what you skipped and why, the output of inspect and of the lint script.`

const buildPrompt = `Build a team settings page with Eskais UI: a profile form with name, email and avatar, notification switches, and a danger zone that deletes the workspace after a confirm dialog. Mock it up first with the eskais-mockup skill and show me every screen in light and dark, then build it from the components and add the agent test.`

const copySetupPrompt = () =>
  navigator.clipboard.writeText(setupPrompt).then(
    () => toast.success("Setup prompt copied"),
    () => toast.error("Couldn't copy the prompt"),
  )

const promptPreview = setupPrompt
  .split("\n")
  .filter((line) => line.trim() !== "")
  .slice(0, 3)
  .join("\n\n")

const promptSteps = setupPrompt.split("\n").filter((line) => /^\d+\. /.test(line)).length

const starts = ["agent", "hand"] as const
type Start = (typeof starts)[number]

const installHash = "#install"

let installRequests = 0
const installListeners = new Set<() => void>()

const subscribeToInstallRequests = (onChange: () => void) => {
  installListeners.add(onChange)
  return () => installListeners.delete(onChange)
}

function openInstall() {
  installRequests += 1
  for (const listener of installListeners) listener()
}

function SetupPrompt() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-group">
      <Button onClick={copySetupPrompt} className="self-start">
        <CopyIcon />
        Copy setup prompt
      </Button>
      <Collapsible open={open} onOpenChange={setOpen} className="gap-items">
        {!open && (
          <div className="relative">
            <CodeBlock code={promptPreview} language="plaintext" title="Setup prompt" wrap copyable={false} />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-background"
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
        <CollapsibleTrigger className="self-start border">
          {open ? "Show less" : `Show the full prompt (${String(promptSteps)} steps)`}
          <CollapsibleIcon />
        </CollapsibleTrigger>
      </Collapsible>
      <p className="text-body text-muted-foreground">Then ask your agent to build something:</p>
      <CodeBlock
        code={buildPrompt}
        language="plaintext"
        title="Example prompt"
        wrap
        labels={{ copy: "Copy example prompt" }}
      />
    </div>
  )
}

function QuickStart() {
  const hash = useLocationHash()
  const [start, setStart] = useState<Start>("agent")
  const requests = useSyncExternalStore(
    subscribeToInstallRequests,
    () => installRequests,
    () => 0,
  )
  const [seen, setSeen] = useState({ hash: "", requests })
  if (hash !== seen.hash || requests !== seen.requests) {
    setSeen({ hash, requests })
    if (requests !== seen.requests || hash === installHash) setStart("hand")
  }
  return (
    <LandingSection
      id="start"
      number={4}
      chapter="Start"
      title="Start with your agent, or by hand."
      description="The setup prompt adds the registry, theme, lint rules, agent skills and mockup CLI, pinned to this release. Or add the registry and the components yourself."
    >
      <Tabs<Start>
        id={installHash.slice(1)}
        value={start}
        onValueChange={(next) => next && setStart(next)}
        className="gap-group"
      >
        <TabsList aria-label="Ways to start" className="self-start">
          <TabsIndicator />
          <TabsTab value="agent">With your agent</TabsTab>
          <TabsTab value="hand">By hand</TabsTab>
        </TabsList>
        <TabsPanel value="agent" keepMounted>
          <SetupPrompt />
        </TabsPanel>
        <TabsPanel value="hand" keepMounted>
          <Install />
        </TabsPanel>
      </Tabs>
    </LandingSection>
  )
}

export { buildPrompt, copySetupPrompt, installHash, openInstall, QuickStart, setupPrompt }
